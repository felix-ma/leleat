#!/usr/bin/env node
/**
 * Leleat 数据契约校验（npm run validate）。
 *
 * 这里把过去只写在 agent/data-merge.md §9.1 的「硬校验」变成可执行断言：
 * 1) agent/schemas/*.schema.json 的 JSON Schema 校验；
 * 2) Schema 表达不了的跨文件不变式（周日期、index 汇总、catalog 反查、variantId 等）。
 *
 * 零依赖、纯 Node；失败时打印错误并以退出码 1 结束。
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isoWeekForDate } from './lib/date.mjs'
import { normalizeIngredients, variantIdFor } from './lib/variant.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const DATA_DIR = join(ROOT, 'public/assets/data')
const SCHEMA_DIR = join(ROOT, 'agent/schemas')

const MEAL_LABELS = {
  breakfast: '早餐',
  morningSnack: '早点',
  lunch: '午餐',
  afternoonTea: '午点',
  dinner: '晚餐',
}
const EXPECTED_MEAL_COUNT_PER_DAY = 4
const MIN_BREAKFAST_DISHES = 2

const SCHEMA_TARGETS = [
  ['week-index.schema.json', 'index.json'],
  ['dish-catalog.schema.json', 'dish-catalog.json'],
  ['ingredient-index.schema.json', 'ingredient-index.json'],
  ['ingredient-aliases.schema.json', 'ingredient-aliases.json'],
  ['dish-meta.schema.json', 'dish-meta.json'],
  ['substitute-library.schema.json', 'substitute-library.json'],
]

const readJsonFile = (path) => JSON.parse(readFileSync(path, 'utf8'))

function jsonTypeOf(value) {
  if (Array.isArray(value)) return 'array'
  if (value === null) return 'null'
  return typeof value
}

function typeMatches(value, type) {
  if (type === 'integer') return typeof value === 'number' && Number.isInteger(value)
  if (type === 'number') return typeof value === 'number' && Number.isFinite(value)
  return jsonTypeOf(value) === type
}

/**
 * 覆盖本仓库 schema 用到的 JSON Schema 子集：
 * type / enum / const / required / properties / additionalProperties /
 * items / minItems / maxItems / minLength / minimum / maximum / pattern / $ref / format(date-time)。
 */
function validateSchema(value, schema, root, path, errors) {
  if (schema === true || schema === undefined) return
  if (schema.$ref) {
    const match = /^#\/\$defs\/(.+)$/.exec(schema.$ref)
    const target = match ? root.$defs?.[match[1]] : undefined
    if (!target) errors.push(`${path}: 无法解析 $ref ${schema.$ref}`)
    else validateSchema(value, target, root, path, errors)
    return
  }

  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type]
    if (!types.some((type) => typeMatches(value, type))) {
      errors.push(`${path}: 类型应为 ${types.join('|')}，实际 ${jsonTypeOf(value)}`)
      return
    }
  }
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    errors.push(`${path}: 值 ${JSON.stringify(value)} 不在枚举内`)
  }
  if (schema.const !== undefined && value !== schema.const) {
    errors.push(`${path}: 值应为 ${JSON.stringify(schema.const)}`)
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) {
      errors.push(`${path}: 字符串长度 < ${schema.minLength}`)
    }
    if (schema.pattern !== undefined && !new RegExp(schema.pattern).test(value)) {
      errors.push(`${path}: 字符串不匹配 /${schema.pattern}/`)
    }
    if (schema.format === 'date-time' && !/^\d{4}-\d{2}-\d{2}T/.test(value)) {
      errors.push(`${path}: 不是 date-time 格式`)
    }
  }
  if (typeof value === 'number') {
    if (schema.minimum !== undefined && value < schema.minimum) errors.push(`${path}: < ${schema.minimum}`)
    if (schema.maximum !== undefined && value > schema.maximum) errors.push(`${path}: > ${schema.maximum}`)
  }
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      errors.push(`${path}: 数组长度 < ${schema.minItems}`)
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      errors.push(`${path}: 数组长度 > ${schema.maxItems}`)
    }
    if (schema.items !== undefined) {
      value.forEach((item, index) => validateSchema(item, schema.items, root, `${path}[${index}]`, errors))
    }
  }
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) errors.push(`${path}: 缺少必填字段 ${key}`)
    }
    for (const [key, child] of Object.entries(schema.properties ?? {})) {
      if (key in value) validateSchema(value[key], child, root, `${path}.${key}`, errors)
    }
    if (schema.additionalProperties === false) {
      const known = new Set(Object.keys(schema.properties ?? {}))
      for (const key of Object.keys(value)) {
        if (!known.has(key)) errors.push(`${path}: 不允许的字段 ${key}`)
      }
    }
  }
}

const addDays = (isoDate, days) => {
  const date = new Date(`${isoDate}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

/** 与 build-dish-catalog.mjs 一致的菜名别名归并。 */
function makeCanonicalDishName(dishMeta) {
  const aliases = new Map()
  for (const [canonical, manual] of Object.entries(dishMeta.dishes ?? {})) {
    for (const alias of manual.aliases ?? []) aliases.set(String(alias).trim(), canonical)
  }
  return (name) => aliases.get(String(name).trim()) ?? String(name).trim()
}

export function validateData({ root = ROOT } = {}) {
  const dataDir = join(root, 'public/assets/data')
  const schemaDir = join(root, 'agent/schemas')
  const errors = []

  // ---------- 1. JSON Schema ----------
  for (const [schemaFile, dataFile] of SCHEMA_TARGETS) {
    const schema = readJsonFile(join(schemaDir, schemaFile))
    const data = readJsonFile(join(dataDir, dataFile))
    validateSchema(data, schema, schema, dataFile, errors)
  }

  const weekFileNames = readdirSync(join(dataDir, 'weeks')).filter((name) => name.endsWith('.json')).sort()
  const weeks = new Map()
  for (const fileName of weekFileNames) {
    const data = readJsonFile(join(dataDir, 'weeks', fileName))
    const schema = readJsonFile(join(schemaDir, 'week-file.schema.json'))
    validateSchema(data, schema, schema, `weeks/${fileName}`, errors)
    weeks.set(fileName, data)
  }

  const index = readJsonFile(join(dataDir, 'index.json'))
  const allergens = readJsonFile(join(dataDir, 'allergens.json'))
  const allergenIds = new Set(allergens.map((item) => item.id))
  const dishMeta = readJsonFile(join(dataDir, 'dish-meta.json'))
  const canonicalDishName = makeCanonicalDishName(dishMeta)

  // ---------- 2. 周文件内部不变式 ----------
  for (const [fileName, week] of weeks) {
    const base = `weeks/${fileName}`
    const nameWeek = fileName.replace(/\.json$/, '')
    const holidays = Array.isArray(week.holidays) ? week.holidays : []
    const holidayDates = new Set(holidays.map((holiday) => holiday.date))
    if (holidayDates.size !== holidays.length) errors.push(`${base}: holidays 存在重复日期`)
    for (const holiday of holidays) {
      if (!holiday || typeof holiday.date !== 'string' || typeof holiday.label !== 'string' || !holiday.label.trim()) {
        errors.push(`${base}: holidays 条目格式无效`)
      }
    }
    if (week.week !== nameWeek) errors.push(`${base}: week ${week.week} 与文件名不一致`)

    // startDate 必须是一个周一，日期表恰好周一至周五；endDate = 周日。
    const startDow = new Date(`${week.startDate}T00:00:00Z`).getUTCDay()
    if (startDow !== 1) errors.push(`${base}: startDate 不是周一（${week.startDate}）`)
    if (week.endDate !== addDays(week.startDate, 6)) {
      errors.push(`${base}: endDate 应为 startDate+6（${addDays(week.startDate, 6)}）`)
    }

    const dates = [...new Set(week.recipes.map((entry) => entry.date))].sort()
    const workweekDates = Array.from({ length: 5 }, (_, i) => addDays(week.startDate, i))
    const expectedDates = workweekDates.filter((date) => !holidayDates.has(date))
    if (JSON.stringify(dates) !== JSON.stringify(expectedDates)) {
      errors.push(`${base}: 日期不是扣除 holidays 后的工作日（实际 ${dates.join(',')}）`)
    }
    for (const holidayDate of holidayDates) {
      if (!workweekDates.includes(holidayDate)) errors.push(`${base}: holiday ${holidayDate} 不在周一至周五范围内`)
      if (dates.includes(holidayDate)) errors.push(`${base}: holiday ${holidayDate} 不应有食谱条目`)
    }
    for (const date of dates) {
      if (isoWeekForDate(date) !== week.week) errors.push(`${base}: ${date} 的 isoWeek 不等于 ${week.week}`)
      if ([0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay())) errors.push(`${base}: ${date} 不是工作日`)
    }

    const seen = new Set()
    for (const entry of week.recipes) {
      const key = `${entry.date}|${entry.mealPeriod}`
      if (seen.has(key)) errors.push(`${base}: 重复的 date+mealPeriod ${key}`)
      seen.add(key)

      if (MEAL_LABELS[entry.mealPeriod] !== entry.mealLabel) {
        errors.push(`${base}: ${key} mealLabel ${entry.mealLabel} 与 mealPeriod 不匹配`)
      }
      if (entry.week !== week.week) errors.push(`${base}: ${key} 的 week 字段不一致`)
      if (entry.sourceImage !== undefined) {
        if (!existsSync(join(root, 'public', entry.sourceImage))) {
          errors.push(`${base}: sourceImage 不存在 ${entry.sourceImage}`)
        }
        if (!/^assets\/images\/\d{8}-[\w.-]+\.(jpg|jpeg|png|webp)$/.test(entry.sourceImage)) {
          errors.push(`${base}: sourceImage 命名不符合 YYYYMMDD-*：${entry.sourceImage}`)
        }
      }

      for (const dish of entry.dishes ?? []) {
        if (typeof dish.name !== 'string' || dish.name.trim() === '') errors.push(`${base}: 菜品名为空`)
        if (!Array.isArray(dish.ingredients) || dish.ingredients.length < 1) {
          errors.push(`${base}: ${dish.name} 食材数组为空`)
        }
        for (const allergen of dish.riskAllergens ?? []) {
          if (!allergenIds.has(allergen)) errors.push(`${base}: ${dish.name} 的 riskAllergen ${allergen} 不存在`)
        }
        if (dish.variantId !== undefined) {
          const expected = variantIdFor(canonicalDishName(dish.name), dish.ingredients)
          if (dish.variantId !== expected) {
            errors.push(`${base}: ${dish.name} 的 variantId ${dish.variantId} 应为 ${expected}`)
          }
        }
      }
    }

    for (const date of dates) {
      const dayEntries = week.recipes.filter((entry) => entry.date === date)
      if (dayEntries.length !== EXPECTED_MEAL_COUNT_PER_DAY) {
        errors.push(`${base}: ${date} 有 ${dayEntries.length} 个餐次，应为 ${EXPECTED_MEAL_COUNT_PER_DAY}`)
      }
      const periods = new Set(dayEntries.map((entry) => entry.mealPeriod))
      if (periods.size !== dayEntries.length) errors.push(`${base}: ${date} 餐次重复`)
      const breakfast = dayEntries.find((entry) => entry.mealPeriod === 'breakfast')
      if (breakfast && (breakfast.dishes ?? []).length < MIN_BREAKFAST_DISHES) {
        errors.push(`${base}: ${date} 早餐应有至少 ${MIN_BREAKFAST_DISHES} 种餐食（实际 ${breakfast.dishes?.length ?? 0} 种）`)
      }
    }
  }

  // ---------- 3. index.json 与周文件一致性 ----------
  const indexFiles = index.weeks.map((entry) => String(entry.file).replace(/^weeks\//, '')).sort()
  if (JSON.stringify(indexFiles) !== JSON.stringify(weekFileNames)) {
    errors.push(`index.json 的 weeks[] 与 weeks/ 目录不是一一对应（${indexFiles.length} vs ${weekFileNames.length}）`)
  }
  const allDates = []
  let totalMeals = 0
  let totalDishes = 0
  for (const entry of index.weeks) {
    const week = weeks.get(String(entry.file).replace(/^weeks\//, ''))
    if (!week) continue
    const dates = [...new Set(week.recipes.map((recipe) => recipe.date))].sort()
    const holidays = Array.isArray(week.holidays) ? week.holidays : []
    const dishes = week.recipes.reduce((sum, recipe) => sum + (recipe.dishes ?? []).length, 0)
    if (entry.week !== week.week) errors.push(`index.json: ${entry.week} 与周文件不一致`)
    if (entry.startDate !== week.startDate || entry.endDate !== week.endDate) {
      errors.push(`index.json: ${entry.week} 的 startDate/endDate 与周文件不一致`)
    }
    if (JSON.stringify(entry.dates) !== JSON.stringify(dates)) errors.push(`index.json: ${entry.week} 的 dates 不一致`)
    if (entry.meals !== week.recipes.length) errors.push(`index.json: ${entry.week} 的 meals 不一致`)
    if (entry.dishes !== dishes) errors.push(`index.json: ${entry.week} 的 dishes ${entry.dishes} != ${dishes}`)
    if (JSON.stringify(entry.holidays ?? []) !== JSON.stringify(holidays)) errors.push(`index.json: ${entry.week} 的 holidays 不一致`)
    allDates.push(...dates)
    totalMeals += week.recipes.length
    totalDishes += dishes
  }
  const sortedDates = [...new Set(allDates)].sort()
  if (sortedDates.length === 0 ||
      index.range?.startDate !== sortedDates[0] ||
      index.range?.endDate !== sortedDates[sortedDates.length - 1]) {
    errors.push(`index.json: range 与周文件日期范围不一致`)
  }
  if (index.total?.weeks !== index.weeks.length) errors.push(`index.json: total.weeks 不一致`)
  if (index.total?.dates !== sortedDates.length) errors.push(`index.json: total.dates 不一致`)
  if (index.total?.meals !== totalMeals) errors.push(`index.json: total.meals 不一致`)
  if (index.total?.dishes !== totalDishes) errors.push(`index.json: total.dishes 不一致`)

  // ---------- 4. dish-catalog.json 反查 ----------
  const catalog = readJsonFile(join(dataDir, 'dish-catalog.json'))
  const catalogDishes = catalog.dishes ?? {}
  const variantIds = new Set()
  for (const [name, dish] of Object.entries(catalogDishes)) {
    if (dish.name !== name) errors.push(`dish-catalog: key ${name} 与 name ${dish.name} 不一致`)
    const variantIdSet = new Set()
    for (const variant of dish.variants ?? []) {
      variantIdSet.add(variant.variantId)
      variantIds.add(variant.variantId)
      if (variant.variantId !== variantIdFor(name, variant.ingredients)) {
        errors.push(`dish-catalog: ${name} 的 variantId ${variant.variantId} 与内容寻址不符`)
      }
    }
    if (dish.primaryVariantId && !variantIdSet.has(dish.primaryVariantId)) {
      errors.push(`dish-catalog: ${name} primaryVariantId 不在 variants[]`)
    }
    const primary = (dish.variants ?? []).find((variant) => variant.variantId === dish.primaryVariantId)
    if (primary) {
      if (JSON.stringify(primary.ingredients) !== JSON.stringify(dish.ingredients)) {
        errors.push(`dish-catalog: ${name} 顶层 ingredients 与主配方不一致`)
      }
      if (JSON.stringify(primary.riskAllergens) !== JSON.stringify(dish.riskAllergens)) {
        errors.push(`dish-catalog: ${name} 顶层 riskAllergens 与主配方不一致`)
      }
    }
    if (dish.primaryBasis === 'frequency' && (dish.variants ?? []).length > 1 && dish.needsReview !== true) {
      errors.push(`dish-catalog: ${name} frequency 多配方缺 needsReview:true`)
    }
    for (const occurrence of dish.occurrences ?? []) {
      if (!variantIdSet.has(occurrence.variantId)) {
        errors.push(`dish-catalog: ${name} occurrence 的 variantId ${occurrence.variantId} 不在 variants[]`)
      }
    }
  }

  // 周文件里的每次出现必须能在 catalog 里找到对应 occurrence。
  const catalogOccurrenceKeys = new Set()
  for (const [name, dish] of Object.entries(catalogDishes)) {
    for (const occurrence of dish.occurrences ?? []) {
      catalogOccurrenceKeys.add(`${name}|${occurrence.date}|${occurrence.mealPeriod}|${occurrence.variantId}`)
    }
  }
  const weekOccurrenceKeys = new Set()
  for (const week of weeks.values()) {
    for (const entry of week.recipes) {
      for (const dish of entry.dishes ?? []) {
        weekOccurrenceKeys.add(
          `${canonicalDishName(dish.name)}|${entry.date}|${entry.mealPeriod}|${dish.variantId}`,
        )
      }
    }
  }
  for (const key of weekOccurrenceKeys) {
    if (!catalogOccurrenceKeys.has(key)) errors.push(`dish-catalog: 缺少周食谱 occurrence ${key}`)
  }
  for (const key of catalogOccurrenceKeys) {
    if (!weekOccurrenceKeys.has(key)) errors.push(`dish-catalog: occurrence 在周食谱里找不到 ${key}`)
  }

  // ---------- 5. ingredient-index.json ----------
  const ingredientIndex = readJsonFile(join(dataDir, 'ingredient-index.json'))
  const ingredientNames = Object.keys(ingredientIndex.ingredients ?? {})
  const allHits = Object.values(ingredientIndex.ingredients ?? {}).flatMap((item) => item.hits ?? [])
  if (ingredientIndex.total?.ingredients !== ingredientNames.length) errors.push('ingredient-index: total.ingredients 不一致')
  if (ingredientIndex.total?.hits !== allHits.length) errors.push('ingredient-index: total.hits 不一致')
  if (ingredientIndex.total?.dishes !== Object.keys(catalogDishes).length) errors.push('ingredient-index: total.dishes 不一致')
  if (ingredientIndex.total?.variants !== variantIds.size) errors.push('ingredient-index: total.variants 不一致')
  for (const hit of allHits) {
    if (!variantIds.has(hit.variantId)) errors.push(`ingredient-index: hit variantId ${hit.variantId} 不在 catalog`)
  }

  // ---------- 6. 其余硬校验 ----------
  const library = readJsonFile(join(dataDir, 'substitute-library.json'))
  for (const recipe of library.recipes ?? []) {
    for (const allergen of recipe.replaces ?? []) {
      if (!allergenIds.has(allergen)) errors.push(`substitute-library: ${recipe.id} replaces 的 ${allergen} 不存在`)
    }
  }
  const settings = readJsonFile(join(dataDir, 'settings.json'))
  if (!Array.isArray(settings.supplements) || settings.supplements.length === 0 ||
      settings.supplements.some((item) => typeof item !== 'string' || item.trim() === '')) {
    errors.push('settings.json: supplements 必须是非空字符串数组')
  }

  // ---------- 7. 仓库守卫（原文「不动前端布局 / 不动 base」）----------
  const viteConfig = readFileSync(join(root, 'vite.config.ts'), 'utf8')
  if (!viteConfig.includes("base: '/leleat/'")) errors.push("vite.config.ts 的 base 不是 '/leleat/'")

  const gitignore = readFileSync(join(root, '.gitignore'), 'utf8')
  for (const pattern of ['.agent-out/', '.venv/', '.mnemon/', '.env']) {
    if (!gitignore.includes(pattern)) errors.push(`.gitignore 缺少必忽略项 ${pattern}`)
  }
  try {
    const tracked = execFileSync('git', ['ls-files'], { cwd: root }).toString().split('\n')
    const forbidden = tracked.filter((path) =>
      /^(\.agent-out|\.venv|\.mnemon)\//.test(path) || /(^|\/)\.env(\.|$)/.test(path),
    )
    if (forbidden.length > 0) errors.push(`不应提交的路径被 git 跟踪: ${forbidden.slice(0, 3).join(', ')}`)
  } catch {
    // 不在 git 仓库里的拷贝（如测试夹具）跳过这条。
  }

  return { errors, stats: { weeks: weekFileNames.length, dishes: Object.keys(catalogDishes).length } }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { errors } = validateData()
  if (errors.length > 0) {
    console.error(`[leleat] validate: ${errors.length} 个错误`)
    for (const error of errors.slice(0, 50)) console.error('  -', error)
    process.exitCode = 1
  } else {
    console.log('[leleat] validate: OK（JSON Schema + 跨文件硬校验）')
  }
}
