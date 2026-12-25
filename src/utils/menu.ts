import { asCandidate, candidateCanConfirm, candidateRecipe, dishFingerprint, preferenceKey, type Candidate, type EditState } from './substitutions'
import {
  MEAL_LABELS,
  MEAL_ORDER,
  type Allergen,
  type DishCategory,
  type ExportRow,
  type MenuDay,
  type MenuDish,
  type MealPeriod,
  type MenuMeal,
  type RecipeEntry,
  type SubstituteLibrary,
  type SubstituteRecipe,
  type SubstituteSource,
  type SubstitutesMap,
  type WeekIndexEntry,
  type WeekOption,
} from '../types'
import { resolveAssetUrl } from './assets'
import {
  compareIsoDates,
  formatDayHeading,
  formatWeekRange,
  formatWeekRangeShort,
  isoWeekEnd,
  isoWeekForDate,
  isoWeekStart,
  toIsoDate,
  weekdayLabel,
} from './date'

/**
 * 由 index.json 的周清单生成周选项。
 * 前端不再把全部食谱装进内存，周选项只依赖周清单，不必加载周文件。
 */
export function createWeekOptionsFromIndex(weeks: WeekIndexEntry[]): WeekOption[] {
  return [...weeks]
    .filter((entry) => isoWeekStart(entry.week) !== null)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .map((entry) => {
      const start = isoWeekStart(entry.week)
      const end = isoWeekEnd(entry.week)
      const startDate = start ? toIsoDate(start) : entry.startDate
      const endDate = end ? toIsoDate(end) : entry.endDate

      return {
        week: entry.week,
        startDate,
        endDate,
        label: formatWeekRange(startDate, endDate),
        shortLabel: formatWeekRangeShort(startDate, endDate),
        ...(entry.holidays?.length ? { holidays: entry.holidays } : {}),
      }
    })
}

/** 由周清单展开出全部有食谱的日期（升序），用于默认日期与日期选择器。 */
export function datesFromIndex(weeks: WeekIndexEntry[]): string[] {
  return [...new Set(weeks.flatMap((entry) => entry.dates))].sort()
}

export function getWeekEntries(recipes: RecipeEntry[], week: string): RecipeEntry[] {
  return recipes.filter((entry) => entry.week === week)
}

export function filterEntriesByDateRange(
  recipes: RecipeEntry[],
  startDate: string,
  endDate: string,
): RecipeEntry[] {
  return recipes.filter((entry) => entry.date >= startDate && entry.date <= endDate)
}

function uniqueStrings(values: string[]): string[] {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

function allergenNameFor(id: string, allergenMap: Map<string, Allergen>): string {
  return allergenMap.get(id)?.name ?? id
}

export function getAllergenNames(ids: string[], allergens: Allergen[]): string[] {
  const allergenMap = new Map(allergens.map((allergen) => [allergen.id, allergen]))
  return uniqueStrings(ids.map((id) => allergenNameFor(id, allergenMap)))
}

const DRINK_HINTS = ['牛奶', '酸牛奶', '豆奶', '豆浆', '米奶', '椰奶', '燕麦奶', '果汁', '奶昔', '豆乳']
const FRUIT_HINTS = [
  '苹果', '香蕉', '梨', '橘子', '蜜橘', '橙', '圣女果', '哈密瓜', '蜜瓜', '火龙果',
  '葡萄', '西瓜', '桃', '李', '柚', '莓', '猕猴桃', '龙眼', '荔枝', '枇杷', '提子',
]
const STAPLE_HINTS = [
  '粥', '面', '粉', '馒头', '包', '糕', '饭', '饼', '卷', '饺', '烧麦', '云吞',
  '馄饨', '玉米', '红薯', '紫薯', '山药', '意面', '汤圆',
]
const SNACK_HINTS = ['山楂', '葡萄干', '饼干', '薯片', '坚果', '果干']
const PROTEIN_HINTS = [
  '瘦肉', '猪肉', '五花肉', '肉末', '肉沫', '牛肉', '鸡肉', '鸡胸', '鲜鸡', '鸭肉', '老鸭',
  '鱼', '虾', '蛋', '豆腐', '豆干', '豆皮', '腐竹', '排骨', '猪肝', '火腿', '肠', '鹌鹑',
  '黄豆', '花生',
]
const VEGETABLE_HINTS = [
  '青菜', '时菜', '包菜', '白菜', '菠菜', '生菜', '西兰花', '萝卜', '冬瓜', '丝瓜', '南瓜',
  '黄瓜', '菇', '木耳', '番茄', '西兰花', '菜花', '西红柿', '豆角', '茄子', '莲藕', '芹菜', '韭菜', '芽菜',
  '玉米粒',
]
/** 汤水类：一餐里两样都是稀的，看护人不好配。 */
const LIQUID_HINTS = ['粥', '汤', '羹', '糊', '米线']
/** 蛋白质来源分组：避免一餐里出现两份同类蛋白（如汤里有瘦肉、替餐又是瘦肉粥）。 */
const PROTEIN_GROUPS: { label: string; hints: string[] }[] = [
  { label: '猪肉', hints: ['瘦肉', '猪肉', '五花肉', '肉末', '肉沫', '排骨', '猪肝', '火腿', '肠'] },
  { label: '鸡肉', hints: ['鸡肉', '鸡胸', '鲜鸡', '鸡丝'] },
  { label: '牛肉', hints: ['牛肉', '牛腩'] },
  { label: '鱼虾', hints: ['鱼', '虾'] },
  { label: '蛋', hints: ['蛋'] },
  { label: '豆制品', hints: ['豆腐', '豆干', '豆皮', '腐竹', '黄豆', '豆浆'] },
  { label: '鸭肉', hints: ['鸭肉', '老鸭'] },
]

function isLiquidDish(name: string): boolean {
  return LIQUID_HINTS.some((hint) => name.includes(hint))
}

function proteinGroupsOf(text: string): string[] {
  return PROTEIN_GROUPS.filter((group) => group.hints.some((hint) => text.includes(hint))).map(
    (group) => group.label,
  )
}

function daysBetween(left: string, right: string): number {
  const leftTime = Date.parse(`${left}T00:00:00Z`)
  const rightTime = Date.parse(`${right}T00:00:00Z`)
  if (Number.isNaN(leftTime) || Number.isNaN(rightTime)) return 99
  return Math.round(Math.abs(rightTime - leftTime) / 86400000)
}

/**
 * 推断菜品品类，用于给替餐加「同品类」约束：
 * 早餐的鸡蛋不能换成一道菜，主食也不能换成菜。
 */
export function inferDishCategory(
  dish: { name: string; ingredients: string[] },
  mealPeriod: MealPeriod,
): DishCategory {
  const name = dish.name
  if (DRINK_HINTS.some((hint) => name.includes(hint))) return '饮品'
  if (name.trim().endsWith('汤')) return '汤'
  if (
    FRUIT_HINTS.some((hint) => name.includes(hint)) &&
    !STAPLE_HINTS.some((hint) => name.includes(hint))
  ) {
    return '水果'
  }
  if (STAPLE_HINTS.some((hint) => name.includes(hint))) return '主食'
  const eggOnly = dish.ingredients.length > 0 && dish.ingredients.every((item) => item.includes('蛋'))
  if ((name.includes('蛋') || eggOnly) && mealPeriod !== 'lunch' && mealPeriod !== 'dinner') {
    return '蛋白'
  }
  if (SNACK_HINTS.some((hint) => name.includes(hint))) return '点心'
  return '菜'
}

/** 这道替餐本身是不是正餐主食（按品类和菜名双保险判断）。
 *  库里显式标为「点心」的算小食（如发糕、蒸饺），午点可以用；只标「主食」的才按正餐主食排除。 */
function isStapleRecipe(recipe: SubstituteRecipe): boolean {
  if (recipe.categories?.includes('点心')) return false
  if (recipe.categories?.includes('主食')) return true
  return inferDishCategory({ name: recipe.name, ingredients: recipe.ingredients }, 'afternoonTea') === '主食'
}

/** 水果类替餐：用于「早点吃过水果，午点不再给水果」的判断。 */
function isFruitRecipe(recipe: SubstituteRecipe): boolean {
  if (recipe.categories?.includes('水果')) return true
  if ((recipe.tags ?? []).includes('水果')) return true
  return inferDishCategory({ name: recipe.name, ingredients: recipe.ingredients }, 'afternoonTea') === '水果'
}

/** 小食类（点心/水果），午点替餐优先这两类。 */
function isSnackRecipe(recipe: SubstituteRecipe): boolean {
  if (isFruitRecipe(recipe)) return true
  if (recipe.categories?.includes('点心')) return true
  return inferDishCategory({ name: recipe.name, ingredients: recipe.ingredients }, 'afternoonTea') === '点心'
}

/** 早点的水果菜名：用来判断当天午点还能不能给水果。 */
function hasFruitDish(dishes: { name: string; substitute?: string | null }[]): boolean {
  return dishes.some((dish) => {
    const text = `${dish.name} ${dish.substitute ?? ''}`
    return (
      FRUIT_HINTS.some((hint) => text.includes(hint)) ||
      ['果盘', '水果', '拼盘'].some((hint) => text.includes(hint))
    )
  })
}

/** 预先算出「这一天早点已经吃过水果」，午点替餐据此排除水果。 */
export function candidateFitsMeal(candidate: Candidate, period: MenuMeal['mealPeriod'], hadFruit: boolean): boolean {
  const recipe = candidateRecipe(candidate)
  return inMealPeriod(recipe, period) && (period !== 'afternoonTea' ||
    (!isStapleRecipe(recipe) && !(hadFruit && isFruitRecipe(recipe))))
}

export function hadMorningFruit(day: MenuDay | null): boolean {
  return hasFruitDish(day?.meals.find((meal) => meal.mealPeriod === 'morningSnack')?.dishes ?? [])
}

function collectFruitSnackDays(entries: RecipeEntry[]): Set<string> {
  const days = new Set<string>()
  for (const entry of entries) {
    if (entry.mealPeriod !== 'morningSnack') continue
    if (hasFruitDish(entry.dishes)) days.add(entry.date)
  }
  return days
}

interface RecommendationContext {
  /** 整周共用的用量计数：同一个替餐这一周用过几次。 */
  usedCounts: Map<string, number>
  /** 同一餐里已有的菜名，避免替餐和本餐其它菜重复。 */
  mealDishNames: Set<string>
  mealPeriod: MealPeriod
  category: DishCategory
  /** 当天早点是否已经给过水果：是的话午点替餐不再给水果。 */
  dayHasFruitSnack: boolean
  /** 本餐其它菜（不含当前这道）的搭配画像，用来避免「两个都是稀的」。 */
  profile: MealProfile
  /** 每个餐次上一次用的替餐，用来避免连两天上同一道。 */
  recentByPeriod: Map<string, { date: string; name: string }>
  date: string
}

/** 一餐里其余菜的结构画像：汤水数量、主食数量、已出现的蛋白来源。 */
export interface MealProfile {
  liquidCount: number
  stapleCount: number
  proteinGroups: Set<string>
}

function buildMealProfile(
  dishes: { name: string; ingredients: string[] }[],
  mealPeriod: MealPeriod,
): MealProfile {
  let liquidCount = 0
  let stapleCount = 0
  const proteinGroups = new Set<string>()
  for (const dish of dishes) {
    if (isLiquidDish(dish.name)) liquidCount += 1
    if (inferDishCategory(dish, mealPeriod) === '主食') stapleCount += 1
    for (const group of proteinGroupsOf(dish.name + dish.ingredients.join(''))) {
      proteinGroups.add(group)
    }
  }
  return { liquidCount, stapleCount, proteinGroups }
}

function scoreCandidate(
  recipe: SubstituteRecipe,
  dishName: string,
  context: RecommendationContext,
): number {
  const exactMatch = recipe.usedFor?.includes(dishName) ? 500 : 0
  const verified = recipe.verified ? 100 : 0
  const categoryBoost = recipe.categories?.includes(context.category) ? 200 : 0
  const usedPenalty = (context.usedCounts.get(recipe.id) ?? 0) * 1000
  const duplicatePenalty = context.mealDishNames.has(recipe.name) ? 20000 : 0
  // 同类收尾（面→面、粥→粥）降低一点分数，换点花样。
  const similarPenalty =
    dishName.length > 0 && recipe.name.slice(-1) === dishName.slice(-1) ? 60 : 0
  // 连两天上同一道替餐：强烈降权，但不排除（没有别的可选时仍然可用）。
  const recent = context.recentByPeriod.get(context.mealPeriod)
  const repeatPenalty =
    recent?.name === recipe.name ? (daysBetween(recent.date, context.date) <= 1 ? 3000 : 600) : 0
  // 本餐已经有汤水了，再上一道汤/粥就变成两样稀的。
  const liquidPenalty = isLiquidDish(recipe.name) && context.profile.liquidCount >= 1 ? 600 : 0
  // 本餐已经有同类蛋白（例如汤里的瘦肉），替餐别再撞同一个来源。
  const proteinPenalty = proteinGroupsOf(recipe.name + recipe.ingredients.join('')).some((group) =>
    context.profile.proteinGroups.has(group),
  )
    ? 300
    : 0
  return (
    exactMatch +
    verified +
    categoryBoost +
    (recipe.priority ?? 0) -
    usedPenalty -
    duplicatePenalty -
    similarPenalty -
    repeatPenalty -
    liquidPenalty -
    proteinPenalty
  )
}

function inMealPeriod(recipe: SubstituteRecipe, mealPeriod: MealPeriod): boolean {
  return !recipe.mealPeriods?.length || recipe.mealPeriods.includes(mealPeriod)
}

function inCategory(recipe: SubstituteRecipe, category: DishCategory): boolean {
  return !recipe.categories?.length || recipe.categories.includes(category)
}

/**
 * 原菜的关键营养结构：有肉/蛋/豆就要求蛋白质，有蔬菜就要求蔬菜，有主食就要求主食。
 * 只做「有无」判断，不编造克重或热量数值。
 */
function inferNutritionNeeds(dish: { name: string; ingredients: string[] }): string[] {
  const text = dish.name + dish.ingredients.join('')
  const needs: string[] = []
  if (PROTEIN_HINTS.some((hint) => text.includes(hint))) needs.push('蛋白质')
  if (VEGETABLE_HINTS.some((hint) => text.includes(hint))) needs.push('蔬菜')
  if (STAPLE_HINTS.some((hint) => text.includes(hint))) needs.push('主食')
  if (FRUIT_HINTS.some((hint) => dish.name.includes(hint))) needs.push('水果')
  return needs
}

function coversNutrition(recipe: SubstituteRecipe, needs: string[]): boolean {
  if (needs.length === 0) return true
  const tags = new Set((recipe.tags ?? []).map((tag) => (tag === '蛋白' ? '蛋白质' : tag)))
  return needs.every((need) => tags.has(need))
}

function getRecommendation(
  dish: RecipeEntry['dishes'][number],
  allergens: Allergen[],
  substitutes: SubstitutesMap,
  library: SubstituteRecipe[],
  context: RecommendationContext,
  edits?: EditState,
): {
  recommendation: string[]
  source: SubstituteSource
  substituteId?: string
  tags: string[]
  method?: string
} {
  const custom = typeof dish.substitute === 'string' ? dish.substitute.trim() : ''
  // 先按名字在库里找同名条目，拿到它的品类/标签（「发糕」这类要按库里的「点心」判断）。
  const known = custom ? library.find((recipe) => recipe.name === custom) : undefined
  // 午点不许替成正餐主食（炒饭/炒面/红薯/玉米），但发糕这类点心算小食，可以给。
  const customIsStapleAtSnack =
    context.mealPeriod === 'afternoonTea' &&
    Boolean(custom) &&
    isStapleRecipe(
      known ?? { id: '', name: custom, replaces: [], ingredients: [], tags: [] },
    )
  if (custom && !customIsStapleAtSnack) {
    context.recentByPeriod.set(context.mealPeriod, { date: context.date, name: custom })
    // 菜品专属替餐也能复用替餐库里的做法与标签（例如「米奶」）。
    return {
      recommendation: [custom],
      source: 'dish',
      tags: known?.tags ?? [],
      ...(known?.method ? { method: known.method } : {}),
    }
  }

  if (dish.riskAllergens.length === 0) {
    return { recommendation: [], source: 'none', tags: [] }
  }

  // 识别后由大模型计算并固化的推荐替餐：仍属「推荐替餐（待核对）」，不算已确认；
  // 优先级在 dish.substitute 之后、旧动态打分之前（人工 selection 在 buildMenuDays 更外层截住）。
  const recommended = typeof dish.recommendedSubstitute === 'string' ? dish.recommendedSubstitute.trim() : ''
  const recommendedKnown = recommended ? library.find((recipe) => recipe.name === recommended) : undefined
  if (recommendedKnown) {
    const recommendedIsStapleAtSnack =
      context.mealPeriod === 'afternoonTea' && isStapleRecipe(recommendedKnown)
    if (!recommendedIsStapleAtSnack) {
      context.usedCounts.set(recommendedKnown.id, (context.usedCounts.get(recommendedKnown.id) ?? 0) + 1)
      context.recentByPeriod.set(context.mealPeriod, { date: context.date, name: recommendedKnown.name })
      return {
        recommendation: [recommendedKnown.name],
        source: 'library',
        substituteId: recommendedKnown.id,
        tags: recommendedKnown.tags,
        ...(recommendedKnown.method ? { method: recommendedKnown.method } : {}),
      }
    }
  }

  const allSatisfied = library.filter((recipe) =>
    dish.riskAllergens.every((id) => recipe.replaces.includes(id)) &&
    (!edits || candidateCanConfirm(asCandidate(recipe), dish, allergens)),
  )

  // 午点只上水果或小食：替餐不许再替补成主食（发糕、炒饭、红薯这类）。
  // 当天早点已经吃过水果时，午点连水果也不再上，只留小食。
  let eligibleAllergen = allSatisfied
  if (context.mealPeriod === 'afternoonTea') {
    const nonStaple = allSatisfied.filter((recipe) => !isStapleRecipe(recipe))
    const snacks = nonStaple.filter((recipe) => isSnackRecipe(recipe))
    const fruitAllowed = snacks.filter((recipe) => !(
      context.dayHasFruitSnack && isFruitRecipe(recipe)
    ))
    // 优先小食；库里还没有小食条目时退一步只保证不替主食。
    eligibleAllergen = fruitAllowed.length > 0 ? fruitAllowed : snacks.length > 0 ? snacks : nonStaple
  }

  // 从严格到宽松依次尝试：先保证营养结构、品类、餐次都对得上，实在没有才逐级放宽。
  const needs = inferNutritionNeeds(dish)
  const nutritionOk = (recipe: SubstituteRecipe) => coversNutrition(recipe, needs)
  const inPeriod = (recipe: SubstituteRecipe) => inMealPeriod(recipe, context.mealPeriod)
  const inCat = (recipe: SubstituteRecipe) => inCategory(recipe, context.category)

  // 点心餐不做正餐营养审核：只在「本餐可用的小食」里按分数挑，避免硬套主食营养组把候选逼回发糕。
  const isSnackMeal = context.mealPeriod === 'morningSnack' || context.mealPeriod === 'afternoonTea'
  const tiers = isSnackMeal
    ? [
        eligibleAllergen.filter((recipe) => inPeriod(recipe)),
        eligibleAllergen,
      ]
    : [
        eligibleAllergen.filter((recipe) => inPeriod(recipe) && inCat(recipe) && nutritionOk(recipe)),
        eligibleAllergen.filter((recipe) => inPeriod(recipe) && nutritionOk(recipe)),
        eligibleAllergen.filter((recipe) => inCat(recipe) && nutritionOk(recipe)),
        eligibleAllergen.filter((recipe) => inPeriod(recipe) && inCat(recipe)),
        eligibleAllergen.filter((recipe) => inPeriod(recipe)),
        eligibleAllergen.filter((recipe) => inCat(recipe)),
        eligibleAllergen,
      ]

  const candidates = (tiers.find((tier) => tier.length > 0) ?? [])
    .map((recipe) => ({ recipe, score: scoreCandidate(recipe, dish.name, context) }))
    .sort((left, right) => right.score - left.score)

  if (candidates.length > 0) {
    const preferredId = edits?.preferences[preferenceKey(dish, context.mealPeriod)]
    const chosen = (candidates.find(({ recipe }) => recipe.id === preferredId) ?? candidates[0]).recipe
    context.usedCounts.set(chosen.id, (context.usedCounts.get(chosen.id) ?? 0) + 1)
    context.recentByPeriod.set(context.mealPeriod, { date: context.date, name: chosen.name })
    return {
      recommendation: [chosen.name],
      source: 'library',
      substituteId: chosen.id,
      tags: chosen.tags,
      ...(chosen.method ? { method: chosen.method } : {}),
    }
  }

  const allergenMap = new Map(allergens.map((allergen) => [allergen.id, allergen]))
  const recommendation: string[] = []

  for (const id of dish.riskAllergens) {
    const name = allergenNameFor(id, allergenMap)
    // 旧版替餐表作为回退，兼容尚未迁移到替餐库的数据。
    const options = substitutes[name] ?? substitutes[id] ?? []
    recommendation.push(...options)
  }

  const deduped = uniqueStrings(recommendation)
  return {
    recommendation: deduped,
    source: deduped.length > 0 ? 'legacy' : 'none',
    tags: [],
  }
}

function enrichDish(
  dish: RecipeEntry['dishes'][number],
  allergens: Allergen[],
  substitutes: SubstitutesMap,
  library: SubstituteRecipe[],
  context: RecommendationContext,
  edits?: EditState,
): MenuDish {
  const { recommendation, source, substituteId, tags, method } = getRecommendation(
    dish,
    allergens,
    substitutes,
    library,
    context,
    edits,
  )

  return {
    ...dish,
    allergenNames: getAllergenNames(dish.riskAllergens, allergens),
    recommendation,
    substituteSource: source,
    substituteTags: tags,
    ...(substituteId ? { substituteId } : {}),
    ...(method ? { substituteMethod: method } : {}),
  }
}

/**
 * 替餐落地后的整餐审核：把「原菜 + 替餐」当成一张真实菜单检查搭配。
 * 只报结构问题（缺主食、两样稀的、蛋白重复），不给营养数值。
 * 点心餐（早点/午点）本身只给水果或小食，不做正餐标准审核。
 */
export function auditMeal(
  dishes: MenuDish[],
  mealPeriod: MealPeriod,
  library: SubstituteRecipe[] = [],
): string[] {
  if (mealPeriod === 'morningSnack' || mealPeriod === 'afternoonTea') return []

  const issues: string[] = []
  const usable = (dish: MenuDish) => dish.substituteSource !== 'personal' && dish.recommendation.length > 0
  const finalNames = dishes.map((dish) => usable(dish) ? dish.recommendation[0] : dish.name)
  const substituted = dishes.map(usable)
  const libraryById = new Map(library.map((recipe) => [recipe.id, recipe]))
  const texts = dishes.map((dish, index) => {
    // 已替换的菜按替餐本身的食材算，避免拿原菜的食材制造假重复。
    const recipe = usable(dish) ? (dish.personalSelection?.candidate ?? (dish.substituteId ? libraryById.get(dish.substituteId) : undefined)) : undefined
    return finalNames[index] + (recipe ? recipe.ingredients.join('') : dish.ingredients.join(''))
  })

  const staples = finalNames.filter(
    (name) => inferDishCategory({ name, ingredients: [] }, mealPeriod) === '主食',
  )
  const liquids = finalNames.filter((name) => isLiquidDish(name))

  if (staples.length === 0) {
    issues.push('这一餐没有主食')
  }
  if (liquids.length >= 2) {
    issues.push(`两样都是汤水（${liquids.join('、')}），缺干点`)
  }
  if (staples.length >= 2 && liquids.length === 0 && mealPeriod === 'breakfast') {
    issues.push('两样都是干主食，可配一份粥/汤')
  }

  // 只有在替餐参与时才算「替餐带来的重复」，原菜单本身的重复不归替餐管。
  const groups = texts.flatMap((text, index) =>
    proteinGroupsOf(text).map((group) => ({ group, index })),
  )
  const duplicated = [
    ...new Set(
      groups
        .filter(
          (item) =>
            groups.filter((other) => other.group === item.group).length >= 2 &&
            groups.some(
              (other) =>
                other.group === item.group && other.index !== item.index && substituted[other.index],
            ),
        )
        .map((item) => item.group),
    ),
  ]
  if (duplicated.length > 0) {
    issues.push(`替餐和本餐其它菜蛋白质来源重复（${duplicated.join('、')}）`)
  }

  if (mealPeriod === 'lunch' || mealPeriod === 'dinner') {
    const hasVegetable = texts.some((text) => VEGETABLE_HINTS.some((hint) => text.includes(hint)))
    if (!hasVegetable) issues.push('这一餐没有蔬菜')
    if (!texts.some((text) => proteinGroupsOf(text).length > 0)) {
      issues.push('这一餐没有蛋白质')
    }
  }

  return issues
}

/** 只有标记风险且通过专属分支的替餐，才是可供交接的确认项。 */
export function confirmedSubstitute(dish: MenuDish): string {
  if (dish.substituteSource !== 'dish' || (!dish.personalSelection && dish.riskAllergens.length === 0)) return ''
  return dish.substitute?.trim() ?? ''
}

export function buildMenuDays(
  entries: RecipeEntry[],
  allergens: Allergen[],
  substitutes: SubstitutesMap,
  substituteLibrary: SubstituteLibrary = { recipes: [] },
  edits?: EditState | null,
): MenuDay[] {
  const library = [...substituteLibrary.recipes, ...(edits?.custom ?? []).map(candidateRecipe)]
  const mealBuckets = new Map<string, RecipeEntry[]>()
  // 用量及餐次的上次建议只在同一 ISO 周内参与计分。
  const usedCounts = new Map<string, number>()
  const recentByPeriod = new Map<string, { date: string; name: string }>()
  let activeWeek: string | undefined
  // 当天早点已给水果的日子，午点替餐不再给水果。
  const fruitSnackDays = collectFruitSnackDays(entries)

  for (const entry of entries) {
    const key = `${entry.date}__${entry.mealPeriod}`
    const bucket = mealBuckets.get(key)
    if (bucket) {
      bucket.push(entry)
    } else {
      mealBuckets.set(key, [entry])
    }
  }

  const orderedBuckets = [...mealBuckets.entries()].sort(([left], [right]) => {
    const dateCompare = compareIsoDates(left.slice(0, 10), right.slice(0, 10))
    if (dateCompare !== 0) return dateCompare
    return MEAL_ORDER[left.split('__')[1] as MealPeriod] - MEAL_ORDER[right.split('__')[1] as MealPeriod]
  })

  const meals: MenuMeal[] = orderedBuckets.map(([key, bucket]) => {
    const first = bucket[0]
    const week = isoWeekForDate(first.date) ?? first.week
    if (week !== activeWeek) {
      activeWeek = week
      usedCounts.clear()
      recentByPeriod.clear()
    }

    const mealDishNames = new Set(bucket.flatMap((entry) => entry.dishes.map((dish) => dish.name)))
    const bucketDishes = bucket.flatMap((entry) => entry.dishes)
    const fingerprints = bucketDishes.map(dishFingerprint)
    const dishes = bucket.flatMap((entry) => entry.dishes.map((dish) => {
      const fingerprint = dishFingerprint(dish)
      const id = fingerprints.indexOf(fingerprint) === fingerprints.lastIndexOf(fingerprint)
        ? `${entry.date}:${entry.mealPeriod}:${fingerprint}` : undefined
      const selection = id && edits && Object.hasOwn(edits.overrides, id) ? edits.overrides[id] : undefined
      const context = {
        usedCounts,
        mealDishNames,
        mealPeriod: entry.mealPeriod,
        category: inferDishCategory(dish, entry.mealPeriod),
        dayHasFruitSnack: fruitSnackDays.has(entry.date),
        profile: buildMealProfile(bucketDishes.filter((item) => item.name !== dish.name), entry.mealPeriod),
        recentByPeriod,
        date: entry.date,
      }
      const source = { occurrenceId: id, sourceImage: entry.sourceImage ? resolveAssetUrl(entry.sourceImage) : undefined }
      if (selection === undefined) return { ...enrichDish(dish, allergens, substitutes, library, context, edits ?? undefined), ...source }
      const candidate = selection?.candidate
      // A saved manual choice is the effective substitute, even for older pending records.
      const confirmed = Boolean(candidate)
      if (confirmed && candidate) {
        usedCounts.set(candidate.id, (usedCounts.get(candidate.id) ?? 0) + 1)
        recentByPeriod.set(entry.mealPeriod, { date: entry.date, name: candidate.name })
      }
      return {
        ...dish, ...source, personalSelection: selection && { ...selection, confirmed },
        allergenNames: getAllergenNames(dish.riskAllergens, allergens),
        substitute: confirmed ? candidate!.name : null,
        recommendation: candidate ? [candidate.name] : [],
        substituteSource: confirmed ? 'dish' as const : 'personal' as const,
        substituteId: candidate?.id, substituteTags: candidate?.tags ?? [], substituteMethod: candidate?.method,
      }
    }))
    if (edits && first.mealPeriod === 'morningSnack') {
      if (hasFruitDish(dishes)) fruitSnackDays.add(first.date)
      else fruitSnackDays.delete(first.date)
    }
    const riskDishCount = dishes.filter((dish) => dish.riskAllergens.length > 0).length
    const images = uniqueStrings(
      bucket
        .map((entry) => entry.sourceImage ?? '')
        .filter(Boolean)
        .map((src) => resolveAssetUrl(src)),
    ).map((src) => ({
      src,
      alt: `${formatDayHeading(first.date)} ${first.mealLabel || MEAL_LABELS[first.mealPeriod]}食谱原图`,
    }))
    const notes = uniqueStrings(bucket.map((entry) => entry.note ?? '').filter(Boolean))

    return {
      key,
      date: first.date,
      mealPeriod: first.mealPeriod,
      mealLabel: first.mealLabel || MEAL_LABELS[first.mealPeriod],
      dishes,
      images,
      notes,
      audit: auditMeal(dishes, first.mealPeriod, library),
      hasRisk: riskDishCount > 0,
      riskDishCount,
    }
  })

  const dayBuckets = new Map<string, MenuMeal[]>()
  for (const meal of meals) {
    const bucket = dayBuckets.get(meal.date)
    if (bucket) {
      bucket.push(meal)
    } else {
      dayBuckets.set(meal.date, [meal])
    }
  }

  return [...dayBuckets.entries()]
    .sort(([left], [right]) => compareIsoDates(left, right))
    .map(([date, dayMeals]) => {
      const sortedMeals = [...dayMeals].sort(
        (left, right) => MEAL_ORDER[left.mealPeriod] - MEAL_ORDER[right.mealPeriod],
      )
      const riskDishCount = sortedMeals.reduce((total, meal) => total + meal.riskDishCount, 0)

      return {
        date,
        dateLabel: formatDayHeading(date),
        weekdayLabel: weekdayLabel(date),
        meals: sortedMeals,
        auditCount: sortedMeals.reduce((total, meal) => total + meal.audit.length, 0),
        hasRisk: riskDishCount > 0,
        riskDishCount,
      }
    })
}

/** 直接投影已计算的菜单；不要对导出区间里的条目重新挑选替餐。 */
export function buildExportRows(days: MenuDay[]): ExportRow[] {
  return days.flatMap((day) =>
    day.meals.flatMap((meal) =>
      meal.dishes.flatMap((dish): ExportRow[] => {
        if (dish.riskAllergens.length === 0 && !dish.personalSelection) return []

        const confirmed = confirmedSubstitute(dish)
        const candidateSource = dish.substituteSource === 'library'
          ? '动态替餐库'
          : dish.substituteSource === 'legacy' ? '旧版替餐表' : dish.substituteSource === 'personal' && dish.personalSelection ? '手动选择' : ''

        return [{
          date: day.date,
          mealLabel: meal.mealLabel,
          dishName: dish.name,
          riskNames: dish.allergenNames.join('、'),
          substituteStatus: confirmed ? '已确认' : '待核对',
          confirmedSubstitute: confirmed,
          candidate: candidateSource ? dish.recommendation.join('、') : '',
          candidateSource,
        }]
      }),
    ),
  )
}
