import {
  AlignmentType,
  BorderStyle,
  Document,
  LineRuleType,
  PageBreak,
  PageOrientation,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  Tab,
  TabStopType,
  TextRun,
  UnderlineType,
  VerticalAlign,
  WidthType,
} from 'docx'
import { MEAL_LABELS, MEAL_ORDER, type MealPeriod, type MenuDay, type MenuMeal } from '../types'
import { downloadBlob } from './download'
import { confirmedSubstitute } from './menu'
import { formatWeekNumber, formatWeekRange, isoWeekForDate, parseIsoDate, weekDates, weekdayLong } from './date'

/** 微软雅黑在 Windows / WPS / 手机 Word 上都有，比宋体在小字号下更清楚。 */
const FONT = '微软雅黑'
const RED = 'FF0000'
const BLACK = '000000'
// 横向 A4 可用宽度：16838 - 2 × 454 = 15930 twips。
const TABLE_WIDTH = 15930
const LABEL_WIDTH = 900
// docx 会按 orientation 交换宽高；这里填入 A4 的短边/长边，
// 生成结果才是 16838 × 11906 的横向页面。
const A4_SHORT_EDGE = 11906
const A4_LONG_EDGE = 16838
const PAGE_MARGIN_X = 454
const PAGE_MARGIN_Y = 510
// 与打印版一致：1px 深灰边框、浅灰表头、更浅的餐次列。
const BORDER = { style: BorderStyle.SINGLE, size: 6, color: '666666' }
const HEAD_FILL = 'F1F1F1'
const LABEL_FILL = 'F7F7F7'
const MUTED = '555555'

interface WeekColumn {
  date: string
  weekday: string
  shortDate: string
}

interface WeekMealRow {
  period: MealPeriod
  label: string
}

interface WeekBlock {
  week: string
  dates: string[]
  columns: WeekColumn[]
  meals: WeekMealRow[]
  dayMap: Map<string, MenuDay>
}

export interface DocxExportOptions {
  days: MenuDay[]
  rangeStart: string
  rangeEnd: string
  supplements: string[]
  title: string
  rangeLabel: string
  fileBase: string
  schoolName?: string
  updatedAt?: string
}

function textRun(
  text: string,
  options: {
    size?: number
    bold?: boolean
    color?: string
    underline?: { type: typeof UnderlineType.SINGLE }
  } = {},
): TextRun {
  return new TextRun({
    text,
    font: FONT,
    size: options.size ?? 21,
    bold: options.bold ?? false,
    color: options.color ?? BLACK,
    ...(options.underline ? { underline: options.underline } : {}),
  })
}

function paragraph(
  text: string,
  options: {
    size?: number
    bold?: boolean
    color?: string
    after?: number
  } = {},
): Paragraph {
  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: exactLine(options.size ?? 21, options.after ?? 0),
    children: [textRun(text, options)],
  })
}

function cellMargins(): { top: number; bottom: number; left: number; right: number } {
  // 与打印版 padding: 2.6mm 1.5mm 对齐（147 / 85 twips）
  return { top: 112, bottom: 112, left: 85, right: 85 }
}

/** 补剂表只用于勾选，边距压到最小。 */
function compactCellMargins(): { top: number; bottom: number; left: number; right: number } {
  // 与打印版 padding: 0.7mm 1mm 对齐（40 / 57 twips）
  return { top: 22, bottom: 22, left: 57, right: 57 }
}

/** 固定行距：Word 与 LibreOffice 对「单倍行距」的解释随字体不同，固定行高才能保证两边排版一致。 */
function exactLine(size: number, after = 0, before = 0) {
  return { before, after, line: Math.round(size * 14.4), lineRule: LineRuleType.EXACT }
}


function borderSet(): {
  top: typeof BORDER
  bottom: typeof BORDER
  left: typeof BORDER
  right: typeof BORDER
  insideHorizontal: typeof BORDER
  insideVertical: typeof BORDER
} {
  return {
    top: BORDER,
    bottom: BORDER,
    left: BORDER,
    right: BORDER,
    insideHorizontal: BORDER,
    insideVertical: BORDER,
  }
}

function shortDate(isoDate: string): string {
  const date = parseIsoDate(isoDate)
  if (!date) return isoDate
  // 与打印版一致：11/9，不补前导零
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`
}

function buildWeekBlocks(options: DocxExportOptions): WeekBlock[] {
  const rangeStart = parseIsoDate(options.rangeStart) ? options.rangeStart : ''
  const rangeEnd = parseIsoDate(options.rangeEnd) ? options.rangeEnd : ''
  const groups = new Map<string, MenuDay[]>()

  for (const day of options.days) {
    if ((rangeStart && day.date < rangeStart) || (rangeEnd && day.date > rangeEnd)) continue
    const week = isoWeekForDate(day.date)
    if (!week) continue
    const bucket = groups.get(week)
    if (bucket) {
      bucket.push(day)
    } else {
      groups.set(week, [day])
    }
  }

  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([week, weekDays]) => {
      const dates = weekDates(weekDays[0].date)
      const menuDates = dates.slice(0, 5)
      const menuDays = weekDays.filter((day) => menuDates.includes(day.date))
      if (menuDays.length === 0) return null
      const dayMap = new Map(menuDays.map((day) => [day.date, day]))

      // 自定义区间仍用同一张五列模板；所选区间外的食谱不填入。
      const columns: WeekColumn[] = menuDates.map((date) => ({
        date,
        weekday: weekdayLong(date),
        shortDate: shortDate(date),
      }))

      const mealMap = new Map<MealPeriod, string>()
      for (const day of menuDays) {
        for (const meal of day.meals) {
          if (!mealMap.has(meal.mealPeriod)) {
            mealMap.set(meal.mealPeriod, meal.mealLabel || MEAL_LABELS[meal.mealPeriod])
          }
        }
      }

      const meals = [...mealMap.entries()]
        .map(([period, label]) => ({ period, label }))
        .sort((left, right) => MEAL_ORDER[left.period] - MEAL_ORDER[right.period])

      return { week, dates, columns, meals, dayMap }
    })
    .filter((block): block is WeekBlock => block !== null)
}

/** 页首：左侧小字+大标题，右侧两行 meta，下方一条横线。只用段落 + 右对齐制表位，
 *  避免嵌套表格在 Word 里被额外撑高（那会让整份文档溢出到第二页）。 */
function buildPrintHeader(block: WeekBlock, options: DocxExportOptions): Paragraph[] {
  // 与打印版一致：周一到周日的完整区间 + 「第 N 周」。
  const range = formatWeekRange(block.dates[0], block.dates[6])
  const meta = [`${range} · ${formatWeekNumber(block.week)}`]
  if (options.updatedAt) meta.push(`数据更新：${options.updatedAt}`)
  const tabStops = [{ type: TabStopType.RIGHT, position: TABLE_WIDTH }]
  const tab = () => new TextRun({ children: [new Tab()], size: 16 })

  return [
    new Paragraph({
      tabStops,
      spacing: exactLine(16, 0),
      children: [tab(), textRun(meta[0] || '', { size: 16, color: MUTED })],
    }),
    new Paragraph({
      tabStops,
      spacing: exactLine(38, 30),
      children: [textRun(options.title, { size: 38, bold: true }), tab(), textRun(meta[1] || '', { size: 16, color: MUTED })],
    }),
    new Paragraph({
      spacing: exactLine(2, 60),
      border: { bottom: { style: BorderStyle.SINGLE, size: 8, color: '777777', space: 2 } },
      children: [textRun('', { size: 2 })],
    }),
  ]
}

/** 补剂区标题：左侧标题 + 右侧小字，用制表位对齐打印版。 */
function buildSupplementHeading(): Paragraph {
  return new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: TABLE_WIDTH }],
    spacing: exactLine(20, 30, 80),
    children: [
      textRun('每日补剂（周一至周日，逐日勾选）', { size: 20, bold: true }),
      new TextRun({ children: [new Tab()], size: 14 }),
      textRun('一周 5 天食谱 · 7 天补剂', { size: 16, color: '666666' }),
    ],
  })
}

function buildHeaderCell(column: WeekColumn, width: number): TableCell {
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    margins: cellMargins(),
    shading: { fill: HEAD_FILL },
    children: [
      paragraph(column.weekday, { bold: true, size: 21 }),
      paragraph(column.shortDate, { size: 16, color: MUTED }),
    ],
  })
}

function buildDishParagraph(dish: MenuMeal['dishes'][number]): Paragraph {
  const hasRisk = dish.riskAllergens.length > 0
  // 风险/待核对保持红色文字（彩色打印可见），同时加粗+下划线，黑白打印/复印也分得清。
  const runs: TextRun[] = [
    hasRisk
      ? textRun(dish.name, { size: 21, bold: true, color: RED, underline: { type: UnderlineType.SINGLE } })
      : textRun(dish.name, { size: 21, bold: false, color: BLACK }),
  ]

  if (hasRisk || dish.personalSelection) {
    // 打印/Word 直接给出可用的替餐：已确认优先，其次推荐候选；不再输出「待核对」字样。
    const label = confirmedSubstitute(dish) || dish.recommendation[0] || ''
    if (label) {
      runs.push(
        textRun(`（替：${label}）`, {
          size: 21,
          bold: true,
          color: RED,
          underline: { type: UnderlineType.SINGLE },
        }),
      )
    }
  }

  return new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: exactLine(21, 50),
    children: runs,
  })
}

function buildMealCell(meal: MenuMeal | undefined, width: number): TableCell {
  const children =
    meal && meal.dishes.length > 0
      ? meal.dishes.map((dish) => buildDishParagraph(dish))
      : [paragraph('—', { size: 20, color: '777777' })]

  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    verticalAlign: VerticalAlign.CENTER,
    margins: cellMargins(),
    children,
  })
}

function buildMenuTable(block: WeekBlock): Table {
  const dayWidth = Math.floor((TABLE_WIDTH - LABEL_WIDTH) / block.columns.length)

  const header = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: [
      new TableCell({
        width: { size: LABEL_WIDTH, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        margins: cellMargins(),
        shading: { fill: HEAD_FILL },
        children: [paragraph('餐次', { bold: true, size: 21 })],
      }),
      ...block.columns.map((column) => buildHeaderCell(column, dayWidth)),
    ],
  })

  const mealRows = block.meals.map((mealRow) => {
    const cells: TableCell[] = [
      new TableCell({
        width: { size: LABEL_WIDTH, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        margins: cellMargins(),
        shading: { fill: LABEL_FILL },
        children: [paragraph(mealRow.label, { bold: true, size: 21 })],
      }),
    ]

    for (const column of block.columns) {
      const day = block.dayMap.get(column.date)
      const meal = day?.meals.find((candidate) => candidate.mealPeriod === mealRow.period)
      cells.push(buildMealCell(meal, dayWidth))
    }

    return new TableRow({
      cantSplit: true,
      children: cells,
    })
  })

  return new Table({
    width: { size: TABLE_WIDTH, type: WidthType.DXA },
    columnWidths: [LABEL_WIDTH, ...block.columns.map(() => dayWidth)],
    layout: TableLayoutType.FIXED,
    borders: borderSet(),
    rows: [header, ...mealRows],
  })
}

function buildSupplementTable(block: WeekBlock, supplements: string[]): Table {
  const labelWidth = 1600
  const supplementDates = block.dates
  const dayWidth = Math.floor((TABLE_WIDTH - labelWidth) / supplementDates.length)

  const header = new TableRow({
    tableHeader: true,
    cantSplit: true,
    children: [
      new TableCell({
        width: { size: labelWidth, type: WidthType.DXA },
        verticalAlign: VerticalAlign.CENTER,
        margins: compactCellMargins(),
        shading: { fill: HEAD_FILL },
        children: [paragraph('补剂', { bold: true, size: 16 })],
      }),
      ...supplementDates.map(
        (date) =>
          new TableCell({
            width: { size: dayWidth, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            margins: compactCellMargins(),
            shading: { fill: HEAD_FILL },
            children: [
              paragraph(weekdayLong(date), { bold: true, size: 16 }),
              paragraph(shortDate(date), { size: 16, color: MUTED }),
            ],
          }),
      ),
    ],
  })

  const itemRows = supplements.map(
    (supplement) =>
      new TableRow({
        cantSplit: true,
        children: [
          new TableCell({
            width: { size: labelWidth, type: WidthType.DXA },
            verticalAlign: VerticalAlign.CENTER,
            margins: compactCellMargins(),
            children: [paragraph(supplement, { size: 16, bold: true })],
          }),
          ...supplementDates.map(
            () =>
              new TableCell({
                width: { size: dayWidth, type: WidthType.DXA },
                verticalAlign: VerticalAlign.CENTER,
                margins: compactCellMargins(),
                children: [paragraph('□', { size: 18 })],
              }),
          ),
        ],
      }),
  )

  return new Table({
    width: { size: TABLE_WIDTH, type: WidthType.DXA },
    columnWidths: [labelWidth, ...supplementDates.map(() => dayWidth)],
    layout: TableLayoutType.FIXED,
    borders: borderSet(),
    rows: [header, ...itemRows],
  })
}

function buildWeekContent(
  block: WeekBlock,
  options: DocxExportOptions,
): (Paragraph | Table)[] {
  return [
    ...buildPrintHeader(block, options),
    buildMenuTable(block),
    new Paragraph({ spacing: exactLine(2, 0, 10), children: [textRun('', { size: 2 })] }),
    buildSupplementHeading(),
    buildSupplementTable(block, options.supplements),
  ]
}

export function buildWeeklyMenuDocument(options: DocxExportOptions): Document {
  const blocks = buildWeekBlocks(options)
  const children: (Paragraph | Table)[] = []

  if (blocks.length === 0) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: exactLine(28, 140),
        children: [textRun(options.title, { size: 28, bold: true })],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: exactLine(17, 240),
        children: [textRun(options.rangeLabel, { size: 17, color: '666666' })],
      }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: exactLine(21),
        children: [textRun('所选范围没有可导出的食谱。', { size: 21, color: '555555' })],
      }),
    )
  } else {
    blocks.forEach((block, index) => {
      if (index > 0) {
        children.push(new Paragraph({ children: [new PageBreak()] }))
      }
      children.push(...buildWeekContent(block, options))
    })
  }

  return new Document({
    styles: {
      default: {
        document: {
          run: { font: FONT, size: 21 },
          paragraph: { spacing: { line: 315, lineRule: LineRuleType.EXACT } },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: {
              width: A4_SHORT_EDGE,
              height: A4_LONG_EDGE,
              orientation: PageOrientation.LANDSCAPE,
            },
            margin: {
              top: PAGE_MARGIN_Y,
              right: PAGE_MARGIN_X,
              bottom: PAGE_MARGIN_Y,
              left: PAGE_MARGIN_X,
              // 页眉/页脚距离必须小于页边距，否则 Word 会把正文整体下压、
              // 可用高度变少，同一份文件在 LO 里一页、在手机 Word 里两页。
              header: PAGE_MARGIN_Y - 120,
              footer: PAGE_MARGIN_Y - 120,
            },
          },
        },
        children,
      },
    ],
  })
}

export async function exportDocx(options: DocxExportOptions): Promise<void> {
  const fileName = `${options.fileBase}.docx`
  const document = buildWeeklyMenuDocument(options)
  const blob = await Packer.toBlob(document)
  downloadBlob(blob, fileName)
}
