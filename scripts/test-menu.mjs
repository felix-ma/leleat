import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'
import { Packer } from 'docx'
import { build, createServer, resolveConfig } from 'vite'
import { createRenderer, createSSRApp, nextTick } from 'vue'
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

// Mount the real client bundle against an in-memory host to test click wiring,
// not just server-rendered markup. No browser, HTTP listener, or image loads.
async function mountMenu(fetch, now = () => new Date(), supabaseUrl = '', storage = new Map()) {
  const result = await build({
    logLevel: 'error',
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(supabaseUrl ? 'sb_publishable_test' : ''),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': '""',
    },
    build: {
      write: false, copyPublicDir: false, minify: false,
      rollupOptions: {
        input: fileURLToPath(new URL('../src/App.vue', import.meta.url)),
        external: ['vue', 'docx'],
        preserveEntrySignatures: 'strict',
        output: { format: 'cjs', inlineDynamicImports: true },
      },
    },
  })
  const output = (Array.isArray(result) ? result[0] : result).output.find((item) => item.type === 'chunk' && item.isEntry)
  assert.ok(output)

  const node = (tag = '', text = '') => ({ tag, text, props: {}, children: [], parent: null })
  const root = node('root')
  const body = Object.assign(node('body'), { style: {} })
  const document = { body, title: '', addEventListener() {}, removeEventListener() {} }
  let prints = 0
  const listeners = new Map()
  const window = { addEventListener(type, fn) { listeners.set(type, fn) }, removeEventListener(type) { listeners.delete(type) }, print() { prints++ } }
  const module = { exports: {} }
  class TestDate extends Date {
    constructor(...args) { super(...(args.length ? args : [now().getTime()])) }
  }
  const localStorage = { getItem: (key) => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) }
  new Function('module', 'exports', 'require', 'fetch', 'document', 'window', 'Date', 'localStorage', 'HTMLElement', output.code)(
    module, module.exports, createRequire(import.meta.url), fetch, document, window, TestDate, localStorage, class HTMLElement {},
  )

  function remove(child) {
    const siblings = child.parent?.children
    if (!siblings) return
    siblings.splice(siblings.indexOf(child), 1)
    child.parent = null
  }
  function insert(child, parent, anchor) {
    remove(child)
    const index = anchor ? parent.children.indexOf(anchor) : -1
    parent.children.splice(index < 0 ? parent.children.length : index, 0, child)
    child.parent = parent
  }
  const host = createRenderer({
    createElement: (tag) => Object.assign(node(tag), {
      scrollLeft: 0, clientLeft: 0, clientWidth: 360, open: false,
      querySelectorAll() {
        return this.children.flatMap(function headings(child) {
          return hasClass(child, 'week-date') ? [child] : child.children.flatMap(headings)
        })
      },
      dataset: {},
      getBoundingClientRect() {
        if (hasClass(this, 'week-date')) {
          let region = this.parent
          while (region && !hasClass(region, 'week-scroll')) region = region.parent
          const left = 60 + region.querySelectorAll().indexOf(this) * 140 - region.scrollLeft
          return { left, right: left + 140, width: 140 }
        }
        return { left: 0, right: 60, width: 60 }
      },
      addEventListener() {}, focus() {}, showModal() { this.open = true }, close() { this.open = false },
    }),
    createText: (text) => node('', text), createComment: () => node(),
    setText: (child, text) => { child.text = text },
    setElementText: (child, text) => { child.text = text; child.children.length = 0 },
    patchProp: (child, key, _before, value) => {
      child.props[key] = value
      if (key === 'data-date') child.dataset.date = value
    },
    insert, remove,
    insertStaticContent(html, parent, anchor) {
      const content = node('', html)
      insert(content, parent, anchor)
      return [content, content]
    },
    parentNode: (child) => child.parent,
    nextSibling: (child) => child.parent?.children[child.parent.children.indexOf(child) + 1] ?? null,
    querySelector: (selector) => selector === 'body' ? body : null,
  })
  const component = module.exports.default ?? module.exports
  assert.equal(typeof component.render, 'function')
  const app = host.createApp(component)
  app.mount(root)
  return { app, root, body, document, prints: () => prints, focus: () => listeners.get('focus')?.() }
}

function findNode(root, predicate) {
  if (predicate(root)) return root
  for (const child of root.children) {
    const found = findNode(child, predicate)
    if (found) return found
  }
}

function nodeText(node) {
  return node.text + node.children.map(nodeText).join('')
}

function hasClass(node, name) {
  return typeof node.props.class === 'string' && node.props.class.split(' ').includes(name)
}

async function waitFor(predicate) {
  for (let attempt = 0; attempt < 150; attempt++) {
    const value = predicate()
    if (value) return value
    await setTimeout(20)
  }
  assert.fail('Expected the menu to finish updating')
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
  const { buildMenuDays, buildExportRows, confirmedSubstitute } = await server.ssrLoadModule('/src/utils/menu.ts')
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

  await test('saved substitutions are occurrence-specific and shared by print and export', async () => {
    const egg = [{ id: 'test-egg', name: '蛋', keywords: ['蛋黄'] }]
    const dish = { name: '测试蛋料理', ingredients: ['鸡蛋'], riskAllergens: ['test-egg'], substitute: '默认替餐' }
    const entries = [date, dates[3]].map((day) => ({ date: day, week, mealPeriod: 'breakfast', mealLabel: '早餐', dishes: [dish] }))
    const menu = (edits, input = entries) => buildMenuDays(input, egg, {}, { recipes: [] }, edits)
    const id = menu()[0].meals[0].dishes[0].occurrenceId
    const candidate = { id: 'custom-example', name: '黄瓜粥', ingredients: ['黄瓜', '大米'], method: '加水煮', tags: [], replaces: ['test-egg'] }
    const state = (selection) => ({ overrides: { [id]: selection }, custom: [candidate], preferences: {} })
    const project = (edits) => buildExportRows(menu(edits)).map((row) => row.confirmedSubstitute)
    assert.deepEqual(project(state({ candidate, confirmed: true })), ['黄瓜粥', '默认替餐'])
    assert.deepEqual(project(state({ candidate, confirmed: false })), ['黄瓜粥', '默认替餐'])
    const nameOnly = { ...candidate, name: '米汤', ingredients: [], method: '', replaces: [] }
    const saved = state({ candidate: nameOnly, confirmed: true })
    assert.deepEqual(project(saved), ['米汤', '默认替餐'])
    const print = await render('PrintSheet', { week, dates, days: menu(saved), supplements: [], updatedAt: '' })
    assert.match(print, /替：米汤/)
    const word = buildWeeklyMenuDocument({ days: menu(saved), rangeStart: date, rangeEnd: date, supplements: [], title: '测试', rangeLabel: '测试范围', fileBase: 'test' })
    assert.match(JSON.stringify(word), /米汤/)
    assert.deepEqual(project(state(null)), ['', '默认替餐'])
    assert.deepEqual(project({ ...state(null), overrides: {} }), ['默认替餐', '默认替餐'])
    const duplicate = menu(state(null), [{ ...entries[0], dishes: [dish, dish] }])
    assert.ok(duplicate[0].meals[0].dishes.every((item) => item.occurrenceId === undefined))
  })

  await test('recognized recommendedSubstitute is an unconfirmed suggestion and yields to human choices', async () => {
    const egg = [{ id: 'test-egg', name: '蛋', keywords: [] }]
    const library = { recipes: [
      { id: 'cand-cucumber', name: '黄瓜粥', ingredients: ['黄瓜', '大米'], replaces: ['test-egg'], tags: ['蔬菜', '主食'], method: '加水煮' },
      { id: 'cand-pumpkin', name: '蒸南瓜', ingredients: ['南瓜'], replaces: ['test-egg'], tags: ['蔬菜'], method: '上锅蒸' },
    ] }
    const dish = { name: '测试蛋料理', ingredients: ['鸡蛋'], riskAllergens: ['test-egg'], substitute: null, recommendedSubstitute: '黄瓜粥' }
    const entries = [{ date, week, mealPeriod: 'breakfast', mealLabel: '早餐', dishes: [dish] }]
    const result = buildMenuDays(entries, egg, {}, library)[0].meals[0].dishes[0]
    assert.deepEqual(result.recommendation, ['黄瓜粥'])
    assert.equal(result.substituteSource, 'library')
    assert.equal(result.substituteId, 'cand-cucumber')
    assert.equal(confirmedSubstitute(result), '')

    const manual = { id: 'cand-manual', name: '人工选粥', ingredients: ['大米'], tags: [], method: '', replaces: ['test-egg'] }
    const edits = { overrides: { [result.occurrenceId]: { candidate: manual, confirmed: true } }, custom: [], preferences: {} }
    const edited = buildMenuDays(entries, egg, {}, library, edits)[0].meals[0].dishes[0]
    assert.deepEqual(edited.recommendation, ['人工选粥'])

    const confirmedDish = { ...dish, substitute: '确认替餐' }
    const confirmedResult = buildMenuDays([{ ...entries[0], dishes: [confirmedDish] }], egg, {}, library)[0].meals[0].dishes[0]
    assert.deepEqual(confirmedResult.recommendation, ['确认替餐'])
    assert.equal(confirmedResult.substituteSource, 'dish')
  })

  await test('week table and day selector always include seven dates', async () => {
    const table = await render('WeekView', {
      week, dates, daysByDate: new Map([[date, { ...daysByDate.get(date), auditCount: 1 }]]),
      selectedDate: date, today: dates[6],
    })
    const headings = table.match(/<thead\b[^>]*>[\s\S]*?<\/thead>/)?.[0] ?? ''
    const mealRows = table.match(/<tbody\b[^>]*>[\s\S]*?<\/tbody>/)?.[0] ?? ''
    const columnDates = (html) => [...html.matchAll(/data-date="(\d{4}-\d{2}-\d{2})"/g)].map((match) => match[1])
    assert.deepEqual(columnDates(headings), dates)
    assert.deepEqual(columnDates(mealRows), Array.from({ length: 4 }, () => dates).flat())
    assert.equal([...table.matchAll(/<th scope="row"/g)].length, 5)
    assert.match(table, /<tfoot\b[^>]*>[\s\S]*?当天小结[\s\S]*?1 餐[\s\S]*?搭配提醒 1[\s\S]*?<\/tfoot>/)
    assert.match(table, /星期日/)
    assert.match(table, /未登记/)
    const replacements = [...table.matchAll(/<span class="([^"]*\breplacement\b[^"]*)"[^>]*>(.*?)<\/span>/g)]
      .map(([, classes, text]) => [classes.split(' ').sort().join(' '), text.replace(/<!--.*?-->/g, '').replace(/\s+/g, ' ').trim()])
    assert.deepEqual(replacements, [
      ['confirmed replacement', '替 确认替餐甲'],
      ['recommended replacement', '替 仅候选乙'],
    ])
    assert.match(table, /class="week-allergens"[^>]*>含 蛋<\/span>/)
    const card = await render('MealCard', { meal: daysByDate.get(date).meals[0] })
    assert.match(card, /class="(?=[^"]*\bdish-title\b)(?=[^"]*\bhas-risk\b)[^"]*"[^>]*>/)
    assert.match(card, /class="dish-allergens"[^>]*>含 蛋<\/p>/)
    assert.match(card, /class="(?=[^"]*\bsubstitute\b)(?=[^"]*\bconfirmed\b)[^"]*"[^>]*>[\s\S]*?替 确认替餐甲/)
    assert.match(card, /class="(?=[^"]*\bsubstitute\b)(?=[^"]*\brecommended\b)[^"]*"[^>]*>[\s\S]*?替 仅候选乙/)
    assert.doesNotMatch(card, /已确认替餐|风险标记：|候选：/)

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

  await test('mobile week reveals the default column and follows the after-school cutoff', async () => {
    let now = new Date(2026, 11, 2, 15, 59)
    let indexAttempts = 0
    const localFetch = globalThis.fetch
    const { app, root, focus } = await mountMenu(async (url) => {
      if (url.endsWith('/data/index.json') && ++indexAttempts === 1) return new Response(null, { status: 503 })
      return localFetch(url)
    }, () => now)
    const selected = () => findNode(root, (node) => hasClass(node, 'week-date') && hasClass(node, 'selected'))
    const scroll = () => findNode(root, (node) => hasClass(node, 'week-scroll')).scrollLeft
    try {
      await waitFor(selected)
      assert.equal(indexAttempts, 2)
      assert.equal(selected().dataset.date, '2026-12-02')
      assert.equal(scroll(), 120)
      now = new Date(2026, 11, 2, 16)
      focus()
      await nextTick()
      assert.equal(selected().dataset.date, '2026-12-03')
      assert.equal(scroll(), 260)
      const datePicker = findNode(root, (node) => node.props.id === 'menu-date')
      datePicker.props.onChange({ target: { value: '2026-12-01' } })
      focus()
      await nextTick()
      assert.equal(selected().dataset.date, '2026-12-01')
    } finally { app.unmount() }
  })

  await test('Pages deployment refuses missing or privileged Supabase config without disabling ordinary builds', async () => {
    const names = ['npm_lifecycle_event', 'VITE_SUPABASE_URL', 'VITE_SUPABASE_PUBLISHABLE_KEY', 'VITE_SUPABASE_ANON_KEY']
    const original = names.map((name) => process.env[name])
    const config = () => resolveConfig({ logLevel: 'silent' }, 'build', 'production')
    try {
      for (const name of names) process.env[name] = ''
      assert.equal((await config()).base, '/leleat/')
      process.env.npm_lifecycle_event = 'deploy'
      await assert.rejects(config(), /需要有效的 HTTPS VITE_SUPABASE_URL/)
      process.env.VITE_SUPABASE_URL = 'https://unit-test.invalid'
      await assert.rejects(config(), /需要 Supabase publishable key 或旧版 anon key/)
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_secret_simulated'
      await assert.rejects(config(), /需要 Supabase publishable key 或旧版 anon key/)
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_simulated'
      assert.equal((await config()).env.VITE_SUPABASE_PUBLISHABLE_KEY, 'sb_publishable_simulated')
      process.env.VITE_SUPABASE_PUBLISHABLE_KEY = ''
      const jwt = (role) => `mock.${Buffer.from(JSON.stringify({ role })).toString('base64url')}.signature`
      process.env.VITE_SUPABASE_ANON_KEY = jwt('service_role')
      await assert.rejects(config(), /需要 Supabase publishable key 或旧版 anon key/)
      process.env.VITE_SUPABASE_ANON_KEY = jwt('anon')
      assert.equal((await config()).env.VITE_SUPABASE_ANON_KEY, jwt('anon'))
    } finally {
      names.forEach((name, i) => {
        if (original[i] === undefined) delete process.env[name]
        else process.env[name] = original[i]
      })
    }
  })

  await test('shared substitutions render from cache, recover from a failed read, and save through the existing RPC', async () => {
    const base = 'https://unit-test.invalid'
    const key = `leleat:substitutions:v1:${base}`
    const menu = buildMenuDays(await loadWeek('2026-W49'), data.allergens, data.substitutes, data.substituteLibrary)
    const dish = menu.flatMap((day) => day.meals).flatMap((meal) => meal.dishes).find((item) => item.occurrenceId)
    const state = (name) => ({ overrides: { [dish.occurrenceId]: { confirmed: true, candidate: {
      id: 'test', name, ingredients: [], tags: [], method: '', replaces: [],
    } } }, custom: [], preferences: {} })
    const initial = state('缓存测试替餐')
    const updated = state('最新测试替餐')
    const storage = new Map([[key, JSON.stringify(initial)]])
    const localFetch = globalThis.fetch
    const pending = []
    const saves = []
    const { app, root, body } = await mountMenu((url, init) => {
      if (!url.startsWith(base)) return localFetch(url)
      assert.equal(url, `${base}/rest/v1/rpc/leleat_substitutions`)
      const request = JSON.parse(init.body).p_request
      if (request.action === 'save') {
        saves.push(request)
        return Response.json({ state: { ...updated, overrides: { [request.dishId]: request.selection } } })
      }
      assert.equal(request.action, 'load')
      return new Promise((resolve) => pending.push(resolve))
    }, () => new Date(2026, 11, 2, 12), base, storage)
    const button = (label) => findNode(root, (node) => node.tag === 'button' && nodeText(node).trim() === label)
    try {
      await waitFor(() => nodeText(root).includes('替 缓存测试替餐'))
      assert.equal(pending.length, 1)
      assert.equal(button('打印本周').props.disabled, true)
      pending.shift()(new Response(null, { status: 403 }))
      await waitFor(() => button('重试'))
      assert.match(nodeText(root), /替 缓存测试替餐/)
      assert.equal(button('打印本周').props.disabled, true)
      assert.deepEqual(JSON.parse(storage.get(key)), initial)
      button('重试').props.onClick()
      pending.shift()(Response.json({ state: updated }))
      await waitFor(() => nodeText(root).includes('替 最新测试替餐'))
      assert.deepEqual(JSON.parse(storage.get(key)), updated)
      assert.equal(button('打印本周').props.disabled, false)

      const cell = findNode(root, (node) => hasClass(node, 'week-meal-button') && nodeText(node).includes('替 最新测试替餐'))
      cell.props.onClick()
      pending.shift()(Response.json({ state: updated }))
      const edit = await waitFor(() => findNode(root, (node) => hasClass(node, 'dish-edit') && node.props['aria-label'] === `更换替餐：${dish.name}`))
      edit.props.onClick()
      const clear = await waitFor(() => findNode(body, (node) => node.tag === 'button' && nodeText(node).trim() === '清除替餐'))
      clear.props.onClick()
      await waitFor(() => nodeText(root).includes('替餐已保存。'))
      assert.deepEqual(saves, [{ action: 'save', dishId: dish.occurrenceId, selection: null }])
      assert.equal(JSON.parse(storage.get(key)).overrides[dish.occurrenceId], null)
      assert.doesNotMatch(nodeText(root), /替 最新测试替餐/)
      assert.equal(button('导出').props.disabled, false)
    } finally { app.unmount() }
  })

  await test('Supabase retry recovers reads without replaying writes or permission failures', async () => {
    const { requestEdits } = await server.ssrLoadModule('/src/utils/substitutions.ts')
    const savedFetch = globalThis.fetch
    const base = 'https://unit-test.invalid'
    const key = 'sb_publishable_test'
    const state = { overrides: {}, custom: [], preferences: {} }
    let attempts = 0
    try {
      globalThis.fetch = async () => {
        if (++attempts === 1) throw new TypeError('network')
        if (attempts === 2) return new Response(null, { status: 503 })
        return Response.json({ state })
      }
      assert.deepEqual(await requestEdits(base, key), state)
      assert.equal(attempts, 3)
      attempts = 0
      globalThis.fetch = async () => { attempts++; return new Response(null, { status: 503 }) }
      await assert.rejects(requestEdits(base, key, { dishId: 'example', selection: null }))
      assert.equal(attempts, 1)
      attempts = 0
      globalThis.fetch = async () => { attempts++; return new Response(null, { status: 403 }) }
      await assert.rejects(requestEdits(base, key), /未允许匿名访问/)
      assert.equal(attempts, 1)
    } finally { globalThis.fetch = savedFetch }
  })

  await test('weekly cells open the chosen day, menu photos open directly, and day filters survive loading', async () => {
    const dateWithMenu = '2026-11-25'
    const dateWithoutMenu = '2026-11-29'
    const archivedWeek = '2026-W47'
    const expectedDay = buildMenuDays(await loadWeek(week), data.allergens, data.substitutes, data.substituteLibrary)
      .find((entry) => entry.date === dateWithMenu)
    const expectedImage = expectedDay?.meals.flatMap((meal) => meal.images)[0]
    assert.ok(expectedImage)

    let releaseArchive
    const archiveLoading = new Promise((resolve) => { releaseArchive = resolve })
    let archiveHeld = false
    const localFetch = globalThis.fetch
    const { app, root, body, document, prints } = await mountMenu(async (url) => {
      if (archiveHeld && url.endsWith(`/weeks/${archivedWeek}.json`)) await archiveLoading
      return localFetch(url)
    })
    const byClass = (name) => findNode(root, (node) => hasClass(node, name))
    const byText = (label) => findNode(root, (node) => node.tag === 'button' && nodeText(node).trim() === label)
    const weekPicker = () => findNode(root, (node) => node.props.id === 'menu-week')
    const datePicker = () => findNode(root, (node) => node.props.id === 'menu-date')
    const change = (input, value) => input.props.onChange({ target: { value } })
    const dayCell = (date) => findNode(root, (node) => hasClass(node, 'week-meal-button') && node.props['data-date'] === date)
    const dialog = (id) => findNode(body, (node) => node.tag === 'dialog' && node.props['aria-labelledby'] === id)
    const mealFilter = (label) => findNode(byClass('day-filters'), (node) => node.tag === 'button' && nodeText(node).trim() === label)
    try {
      await waitFor(weekPicker)
      if (weekPicker().props.value !== week) change(weekPicker(), week)
      await waitFor(() => dayCell(dateWithMenu))

      assert.equal(byText('打印本周').props.disabled, false)
      byText('打印本周').props.onClick()
      assert.equal(prints(), 1)
      assert.equal(dialog('export-dialog-title').open, false)

      byClass('week-scroll').scrollLeft = 145
      dayCell(dateWithMenu).props.onClick()
      await nextTick()
      assert.ok(byClass('day-menu'))
      assert.equal(datePicker().props.value, dateWithMenu)
      assert.equal(document.title, `${formatMonthDay(dateWithMenu)} · Leleat`)
      assert.equal(byClass('week-scroll'), undefined)

      const menuButton = byClass('day-menu-image')
      assert.match(nodeText(menuButton), /查看菜单/)
      assert.equal(findNode(menuButton, (node) => node.tag === 'img').props.src, expectedImage.src)
      menuButton.props.onClick()
      await nextTick()
      const photo = dialog('menu-image-title')
      assert.equal(photo.open, true)
      assert.equal(findNode(photo, (node) => node.tag === 'img').props.src, expectedImage.src)
      assert.equal(dialog('trace-title').open, false)
      findNode(photo, (node) => node.tag === 'button').props.onClick()
      await nextTick()
      assert.equal(photo.open, false)

      byText('周览').props.onClick()
      await nextTick()
      assert.equal(byClass('week-scroll').scrollLeft, 145)
      dayCell(dateWithoutMenu).props.onClick()
      await nextTick()
      assert.equal(datePicker().props.value, dateWithoutMenu)
      assert.match(nodeText(byClass('day-menu')), /没有登记食谱/)
      assert.equal(byClass('day-menu-image'), undefined)

      change(datePicker(), dateWithMenu)
      await nextTick()
      mealFilter('仅需替餐').props.onClick()
      await nextTick()
      assert.equal(mealFilter('仅需替餐').props['aria-pressed'], true)
      archiveHeld = true
      change(weekPicker(), archivedWeek)
      await nextTick()
      assert.match(nodeText(byClass('menu-week-state')), /正在读取/)
      const printWhileLoading = byText('打印本周')
      assert.equal(printWhileLoading.props.disabled, true)
      printWhileLoading.props.onClick()
      assert.equal(prints(), 1)
      releaseArchive()
      await waitFor(() => byClass('day-filters'))
      assert.equal(mealFilter('仅需替餐').props['aria-pressed'], true)
      mealFilter('全部').props.onClick()
      await nextTick()
      assert.equal(mealFilter('全部').props['aria-pressed'], true)
    } finally {
      releaseArchive()
      app.unmount()
    }
  })

  await test('paper and Word print usable substitutes (candidate when unconfirmed); CSV preserves candidate provenance', async () => {
    const rows = buildExportRows(days)
    assert.deepEqual(rows.map((row) => [row.substituteStatus, row.confirmedSubstitute, row.candidate, row.candidateSource]), [
      ['已确认', '确认替餐甲', '', ''], ['待核对', '', '仅候选乙', '动态替餐库'],
    ])
    const supplements = ['测试补剂']
    const print = await render('PrintSheet', { week, dates, days, supplements, updatedAt: '2026年12月18日 20:23' })
    assert.match(print, /测试菜甲（替：确认替餐甲）/)
    // 打印页不再印大标题，右上角信息并成一行
    const printHeader = print.match(/<header[^>]*>[\s\S]*?<\/header>/)?.[0] ?? ''
    assert.doesNotMatch(printHeader, /<h1/)
    assert.equal((printHeader.match(/数据更新：/g) ?? []).length, 1)
    assert.match(printHeader, /2026年12月18日 20:23/)
    // 餐次只显示时间，不再出现「送餐」二字
    assert.match(print, /08:30/)
    assert.doesNotMatch(print, /送餐/)
    // 未确认的风险菜也打印推荐替餐，且不显示「待核对」
    assert.match(print, /测试菜乙（替：仅候选乙）/)
    assert.doesNotMatch(print, /待核对/)
    const word = buildWeeklyMenuDocument({ days, rangeStart: date, rangeEnd: date, supplements, title: '测试', rangeLabel: '测试范围', fileBase: 'test', updatedAt: '2026年12月18日 20:23' })
    const xml = documentXml(await Packer.toBuffer(word))
    assert.match(xml, /w:orient="landscape"/)
    assert.match(xml, /数据更新：2026年12月18日 20:23/)
    const columns = [...xml.matchAll(/<w:tblGrid>([\s\S]*?)<\/w:tblGrid>/g)]
    assert.deepEqual(columns.map((grid) => [...grid[1].matchAll(/<w:gridCol\b/g)].length), [6, 8])
    assert.match(xml, /（替：确认替餐甲）/)
    assert.match(xml, /（替：仅候选乙）/)
    assert.doesNotMatch(xml, /待核对/)
  })
} finally {
  globalThis.fetch = originalFetch
  await server.close()
}
