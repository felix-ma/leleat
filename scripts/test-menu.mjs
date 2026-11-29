import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { inflateRawSync } from 'node:zlib'
import { Packer } from 'docx'
import { createServer } from 'vite'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'

// Run with the real Vite base and Vue compiler, without a network listener or browser.
const server = await createServer({
  appType: 'custom',
  server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true, include: [] },
})

async function render(name, props) {
  const { default: component } = await server.ssrLoadModule(`/src/components/${name}.vue`)
  return renderToString(createSSRApp(component, props))
}

function documentXml(bytes) {
  for (let offset = 0; offset + 30 < bytes.length && bytes.readUInt32LE(offset) === 0x04034b50;) {
    const length = bytes.readUInt32LE(offset + 18)
    const nameEnd = offset + 30 + bytes.readUInt16LE(offset + 26)
    const start = nameEnd + bytes.readUInt16LE(offset + 28)
    if (bytes.toString('utf8', offset + 30, nameEnd) === 'word/document.xml') {
      const content = bytes.subarray(start, start + length)
      return (bytes.readUInt16LE(offset + 8) === 8 ? inflateRawSync(content) : content).toString('utf8')
    }
    offset = start + length
  }
  assert.fail('DOCX is missing word/document.xml')
}

const originalFetch = globalThis.fetch
try {
  globalThis.fetch = async (url) => {
    const prefix = `${server.config.base}assets/data/`
    assert.ok(typeof url === 'string' && url.startsWith(prefix))
    const name = url.slice(prefix.length)
    assert.match(name, /^(?:weeks\/)?[a-z0-9-]+(?:-W\d{2})?\.json$/i)
    return new Response(await readFile(new URL(`../public/assets/data/${name}`, import.meta.url)))
  }
  const { loadStaticData, loadWeek } = await server.ssrLoadModule('/src/utils/dataLoader.ts')
  const { buildMenuDays, buildExportRows } = await server.ssrLoadModule('/src/utils/menu.ts')
  const { formatMonthDay, weekDates, weekdayLabel } = await server.ssrLoadModule('/src/utils/date.ts')
  const { buildWeeklyMenuDocument } = await server.ssrLoadModule('/src/utils/exportDocx.ts')
  const data = await loadStaticData()

  await test('CSV uses the same suggestions regardless of the selected ISO weeks', async () => {
    const ids = data.index.weeks.map(({ week }) => week).sort()
    const weeks = await Promise.all(ids.map(loadWeek))
    assert.ok(weeks.length > 1)
    const menu = (entries) => buildMenuDays(entries, data.allergens, data.substitutes, data.substituteLibrary)
    const separate = weeks.flatMap((entries) => buildExportRows(menu(entries)))
    assert.ok(separate.length > 0)
    assert.deepEqual(buildExportRows(menu(weeks.toReversed().flat())), separate)
  })

  const date = '2026-11-25'
  const dates = weekDates(date)
  const week = '2026-W48'
  const days = buildMenuDays([{
    date, week, mealPeriod: 'breakfast', mealLabel: '早餐', dishes: [
      { name: '测试菜甲', ingredients: [], riskAllergens: ['test-egg'], substitute: '确认替餐甲' },
      { name: '测试菜乙', ingredients: [], riskAllergens: ['test-egg'], substitute: null },
    ],
  }], [{ id: 'test-egg', name: '蛋', keywords: [] }], {}, {
    recipes: [{ id: 'candidate', name: '仅候选乙', ingredients: [], replaces: ['test-egg'], tags: [], verified: true }],
  })
  const daysByDate = new Map(days.map((day) => [day.date, day]))

  await test('week table and day selector always include seven dates', async () => {
    const table = await render('WeekView', { week, dates, daysByDate, selectedDate: date, today: dates[6] })
    assert.equal([...table.matchAll(/data-date="\d{4}-\d{2}-\d{2}"/g)].length, 7)
    assert.equal([...table.matchAll(/<th scope="row"/g)].length, 4)
    assert.match(table, /星期日/)
    assert.match(table, /未登记/)
    assert.match(table, /已确认：确认替餐甲/)
    assert.doesNotMatch(table, /仅候选乙/)

    const tabs = await render('WeekStrip', { days: dates.map((day, index) => ({
      date: day, weekday: weekdayLabel(day), monthDay: formatMonthDay(day), dayNumber: day.slice(-2),
      hasMenu: day === date, riskDishCount: day === date ? 2 : 0, isToday: index === 6,
      isSelected: day === date, isWeekend: index >= 5,
    })) })
    const buttons = tabs.match(/<button\b[^>]*>[\s\S]*?<\/button>/g) ?? []
    assert.equal(buttons.length, 7)
    assert.match(buttons[2], /aria-pressed="true"[\s\S]*?day-tab-number[^>]*>25<\/span><span class="day-tab-weekday"[^>]*>周三<\/span>/)
    assert.match(buttons[6], /aria-current="date"[\s\S]*?day-tab-number[^>]*>29<\/span><span class="day-tab-weekday"[^>]*>周日<\/span>/)
  })

  await test('paper and Word show only confirmed substitutions; CSV preserves candidate provenance', async () => {
    const rows = buildExportRows(days)
    assert.deepEqual(rows.map((row) => [row.substituteStatus, row.confirmedSubstitute, row.candidate, row.candidateSource]), [
      ['已确认', '确认替餐甲', '', ''], ['待核对', '', '仅候选乙', '动态替餐库'],
    ])
    const supplements = ['测试补剂']
    const print = await render('PrintSheet', { week, dates, days, supplements, updatedAt: '' })
    assert.match(print, /测试菜甲（替：确认替餐甲）/)
    assert.match(print, /测试菜乙（待核对）/)
    assert.doesNotMatch(print, /仅候选乙/)
    const word = buildWeeklyMenuDocument({ days, rangeStart: date, rangeEnd: date, supplements, title: '测试', rangeLabel: '测试范围', fileBase: 'test' })
    const xml = documentXml(await Packer.toBuffer(word))
    assert.match(xml, /w:orient="landscape"/)
    const columns = [...xml.matchAll(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/g)]
    assert.deepEqual(columns.map((grid) => [...grid[1].matchAll(/<w:gridCol\b/g)].length), [6, 8])
    assert.match(xml, /（替：确认替餐甲）/)
    assert.match(xml, /（待核对）/)
    assert.doesNotMatch(xml, /仅候选乙/)
  })
} finally {
  globalThis.fetch = originalFetch
  await server.close()
}
