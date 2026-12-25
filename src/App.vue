<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import DayView from './components/DayView.vue'
import ExportDialog from './components/ExportDialog.vue'
import ImageLightbox from './components/ImageLightbox.vue'
import PrintSheet from './components/PrintSheet.vue'
import SubstitutionEditor from './components/SubstitutionEditor.vue'
import TraceDialog from './components/TraceDialog.vue'
import WeekStrip from './components/WeekStrip.vue'
import WeekView from './components/WeekView.vue'
import {
  MEAL_TIMES,
  type CalendarDayCell,
  type DataBundle,
  type DishKnowledge,
  type DishTraceTarget,
  type ImagePreview,
  type MenuDay,
  type MenuDish,
  type MenuMeal,
  type MealPeriod,
  type RecipeEntry,
} from './types'
import { DataLoadError, loadStaticData, loadWeek } from './utils/dataLoader'
import { resolveAssetUrl } from './utils/assets'
import {
  addDays,
  formatMonthDay,
  formatUpdatedAt,
  formatWeekNumber,
  formatWeekRange,
  isoWeekForDate,
  parseIsoDate,
  todayIsoDate,
  weekDates,
  weekdayLabel,
} from './utils/date'
import { buildMenuDays, candidateFitsMeal, createWeekOptionsFromIndex, datesFromIndex, hadMorningFruit } from './utils/menu'
import { asCandidate, cacheEdits, candidateCanConfirm, preferenceKey, readCachedEdits, requestEdits, type EditState, type Candidate, type SaveEdit, type Selection } from './utils/substitutions'

const RECIPES_FALLBACK_ERROR = '食谱数据加载失败，请稍后重试。'
const SCHOOL_DAY_END_HOUR = 16
type ViewMode = 'day' | 'week'
type WeekLoadState = { week: string } & (
  { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; recipes: RecipeEntry[] }
)

const data = shallowRef<DataBundle | null>(null)
const loading = ref(true)
const error = ref('')
const weekState = shallowRef<WeekLoadState | null>(null)
let weekRequest = 0
const today = ref(todayIsoDate())
const defaultDate = ref(smartDefaultDate(new Date()))
const selectedDate = ref(defaultDate.value)
const viewMode = ref<ViewMode>('week')
const onlyRisk = ref(false)
const landingHint = ref('')
const exportOpen = ref(false)
const traceTarget = shallowRef<DishTraceTarget | null>(null)
const preview = shallowRef<ImagePreview | null>(null)
const contextTitle = ref<HTMLHeadingElement | null>(null)
const weekView = ref<InstanceType<typeof WeekView> | null>(null)
const weekScroll = new Map<string, number>()
let followingDefaultDate = true
const targetMeal = ref<MealPeriod>()
const editEndpoint = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
const publicKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()
const editConfigured = Boolean(editEndpoint && publicKey)
const editPartiallyConfigured = Boolean(editEndpoint || publicKey) && !editConfigured
const edits = shallowRef<EditState | null>(editConfigured ? readCachedEdits(editEndpoint) : null)
const syncVerified = ref(false)
const syncBusy = ref(false)
const syncError = ref('')
const saving = ref(false)
const saveError = ref('')
const editor = shallowRef<{ dish: MenuDish; meal: MenuMeal } | null>(null)
const saveNotice = ref('')
const exportBlocked = computed(() => saving.value || Boolean(editConfigured && (!syncVerified.value || syncBusy.value)))
const editable = computed(() => Boolean(syncVerified.value && edits.value && !syncBusy.value && !saving.value))

const selectedWeek = computed(() => isoWeekForDate(selectedDate.value) ?? '')
const weekDatesList = computed(() => weekDates(selectedDate.value))
const weekRangeLabel = computed(() =>
  formatWeekRange(weekDatesList.value[0] ?? '', weekDatesList.value[6] ?? ''),
)
const weekOptions = computed(() =>
  data.value ? createWeekOptionsFromIndex(data.value.index.weeks).reverse() : [],
)
const selectedWeekOption = computed(
  () => weekOptions.value.find((option) => option.week === selectedWeek.value) ?? null,
)
const selectedWeekHolidays = computed(() => selectedWeekOption.value?.holidays ?? [])
const mostRecentWeek = computed(() => weekOptions.value[0])
const currentWeekState = computed(() =>
  weekState.value?.week === selectedWeek.value ? weekState.value : null,
)
const weekLoading = computed(() =>
  Boolean(selectedWeekOption.value && (!currentWeekState.value || currentWeekState.value.status === 'loading')),
)
const weekError = computed(() =>
  currentWeekState.value?.status === 'error' ? currentWeekState.value.message : '',
)
const weekDays = computed<MenuDay[]>(() => {
  const state = currentWeekState.value
  if (!data.value || state?.status !== 'ready') return []
  return buildMenuDays(state.recipes, data.value.allergens, data.value.substitutes, data.value.substituteLibrary, edits.value)
})
const weekReady = computed(() => weekDays.value.length > 0)
const weekDaysByDate = computed(() => new Map(weekDays.value.map((item) => [item.date, item])))
const day = computed(() => weekDaysByDate.value.get(selectedDate.value) ?? null)
const dayImages = computed(() => {
  const images = day.value?.meals.flatMap((meal) => meal.images) ?? []
  return [...new Map(images.map((image) => [image.src, image])).values()]
})
/** 按菜名与别名建立菜品库索引，便于溯源弹框按登记菜名命中知识。 */
const knowledgeByName = computed(() => {
  const map = new Map<string, DishKnowledge>()
  for (const knowledge of Object.values(data.value?.dishCatalog.dishes ?? {})) {
    map.set(knowledge.name, knowledge)
    for (const alias of knowledge.aliases) map.set(alias, knowledge)
  }
  return map
})

const calendarCells = computed<CalendarDayCell[]>(() =>
  weekDatesList.value.map((date, index) => {
    const menuDay = weekDaysByDate.value.get(date)
    const holiday = selectedWeekHolidays.value.find((item) => item.date === date)
    return {
      date,
      weekday: weekdayLabel(date),
      monthDay: formatMonthDay(date),
      dayNumber: String(parseIsoDate(date)?.getUTCDate() ?? ''),
      hasMenu: Boolean(menuDay),
      riskDishCount: menuDay?.riskDishCount ?? 0,
      isToday: date === today.value,
      isSelected: date === selectedDate.value,
      isWeekend: index >= 5,
      ...(holiday ? { holidayLabel: holiday.label } : {}),
    }
  }),
)
const weekRiskCount = computed(() => weekDays.value.reduce((total, item) => total + item.riskDishCount, 0))
const weekMealCount = computed(() => weekDays.value.reduce((total, item) => total + item.meals.length, 0))
const visibleRiskCount = computed(() => viewMode.value === 'day' ? day.value?.riskDishCount ?? 0 : weekRiskCount.value)
const showSummary = computed(() => viewMode.value === 'day' ? Boolean(day.value) : weekReady.value)
const pageTitle = computed(() => viewMode.value === 'week'
  ? weekRangeLabel.value
  : `${formatMonthDay(selectedDate.value)} ${weekdayLabel(selectedDate.value)}`,
)
const overlayOpen = computed(() => Boolean(traceTarget.value || preview.value || exportOpen.value || editor.value))
const buildCommit = typeof __BUILD_COMMIT__ === 'string' ? __BUILD_COMMIT__ : 'dev'
const updatedAtLabel = computed(() => formatUpdatedAt(data.value?.updatedAt) || '未标注')
const knowledgeCount = computed(() => Object.keys(data.value?.dishCatalog.dishes ?? {}).length)
const substituteCount = computed(() => data.value?.substituteLibrary.recipes.length ?? 0)
const editorCandidates = computed(() => {
  const target = editor.value
  if (!target || !data.value) return []
  const found = new Map([...data.value.substituteLibrary.recipes.map(asCandidate), ...(edits.value?.custom ?? [])].map((item) => [item.id, item]))
  const current = target.dish.personalSelection?.candidate
  if (current) found.set(current.id, current)
  return [...found.values()].filter((item) => candidateFitsMeal(item, target.meal.mealPeriod, hadMorningFruit(day.value)))
})
const recommendedIds = computed(() => {
  const target = editor.value
  if (!target || !data.value) return []
  const preferred = edits.value?.preferences[preferenceKey(target.dish, target.meal.mealPeriod)]
  return editorCandidates.value.filter((item) => item.id === preferred || (target.dish.riskAllergens.length > 0 && candidateCanConfirm(item, target.dish, data.value!.allergens)))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 5).map((item) => item.id)
  function rank(item: Candidate): number {
    if (item.id === preferred) return 0
    if (item.id === target?.dish.substituteId || target?.dish.recommendation.includes(item.name)) return 1
    return 2
  }
})

async function syncEdits(): Promise<void> {
  if (!editConfigured || syncBusy.value || saving.value) return
  syncError.value = ''
  syncBusy.value = true
  try {
    const updated = await requestEdits(editEndpoint, publicKey)
    edits.value = updated
    cacheEdits(editEndpoint, updated)
    syncVerified.value = true
  }
  catch (error) {
    syncVerified.value = false
    syncError.value = error instanceof Error ? error.message : '替餐方案加载失败，请重试。'
  }
  finally { syncBusy.value = false }
}

function openEditor(dish: MenuDish, meal: MenuMeal): void {
  if (!editable.value || !dish.occurrenceId) return
  saveError.value = ''
  editor.value = { dish, meal }
}

async function applyEdit(payload: { selection: Selection | null; custom?: Candidate; remember?: boolean; restore?: boolean }): Promise<void> {
  const target = editor.value
  if (!target?.dish.occurrenceId || !edits.value || !data.value || saving.value || syncBusy.value) return
  const { dish, meal } = target
  const dishId = target.dish.occurrenceId
  const key = preferenceKey(dish, meal.mealPeriod)
  const previous = edits.value.overrides[dishId]
  const previousPreference = edits.value.preferences[key] ?? null
  const candidate = payload.selection?.candidate
  const selection = candidate ? { candidate, confirmed: true } : null
  const nextPreference = payload.remember && selection?.confirmed ? selection.candidate.id
    : (!selection && previous?.candidate.id === previousPreference ? null : undefined)
  const edit: SaveEdit = { dishId, selection, custom: payload.custom, restore: payload.restore,
    preference: nextPreference !== undefined ? { key, candidateId: nextPreference } : undefined }
  saving.value = true
  saveError.value = ''
  try {
    const state = await requestEdits(editEndpoint, publicKey, edit)
    edits.value = state
    cacheEdits(editEndpoint, state)
    syncVerified.value = true
    saveNotice.value = '替餐已保存。'
    editor.value = null
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : '保存失败，请重试。'
  } finally { saving.value = false }
}

/** 周五放学后算下周，周末算下周一，其余 16 点后算次日。 */
function smartDefaultDate(now: Date): string {
  const iso = todayIsoDate(now)
  const weekday = now.getDay()
  if (weekday === 6) return addDays(iso, 2) ?? iso
  if (weekday === 0) return addDays(iso, 1) ?? iso
  if (now.getHours() < SCHOOL_DAY_END_HOUR) return iso
  return addDays(iso, weekday === 5 ? 3 : 1) ?? iso
}

/** 优先目标日或该周最近登记日；整周未登记时显示下一份周表或最新一份周表。 */
function resolveDefaultDate(dates: string[], target: string): string {
  if (dates.length === 0 || dates.includes(target)) return target
  const targetWeek = isoWeekForDate(target)
  const sameWeek = dates.filter((date) => isoWeekForDate(date) === targetWeek)
  if (sameWeek.length > 0) return sameWeek.find((date) => date >= target) ?? sameWeek[sameWeek.length - 1]
  const firstLater = dates.find((date) => date > target)
  if (firstLater) return firstLater
  const lastWeek = isoWeekForDate(dates[dates.length - 1])
  return dates.find((date) => isoWeekForDate(date) === lastWeek) ?? dates[dates.length - 1]
}

async function loadPageData(): Promise<void> {
  loading.value = true
  error.value = ''
  data.value = null
  try {
    const bundle = await loadStaticData()
    data.value = bundle
    followingDefaultDate = true
    refreshToday()
    setViewMode('week', false)
  } catch (caught) {
    console.error('[leleat] 数据加载失败', caught)
    error.value = caught instanceof DataLoadError ? caught.message : RECIPES_FALLBACK_ERROR
  } finally {
    loading.value = false
  }
}

/** 周键立即隔离内容，请求代次再隔离 A→B→A 等异步完成顺序。 */
async function loadSelectedWeek(): Promise<void> {
  const week = selectedWeek.value
  const request = ++weekRequest
  if (!selectedWeekOption.value) {
    weekState.value = null
    return
  }
  weekState.value = { week, status: 'loading' }
  try {
    const recipes = await loadWeek(week)
    if (request === weekRequest && selectedWeek.value === week) {
      weekState.value = { week, status: 'ready', recipes }
    }
  } catch (caught) {
    if (request !== weekRequest || selectedWeek.value !== week) return
    console.error('[leleat] 周食谱加载失败', caught)
    const message = caught instanceof DataLoadError ? caught.message : RECIPES_FALLBACK_ERROR
    weekState.value = { week, status: 'error', message }
  }
}

watch([data, selectedWeek], () => { void loadSelectedWeek() })
watch([weekView, selectedDate], ([table, date]) => {
  table?.revealDate(date)
}, { flush: 'post' })

function setViewMode(mode: ViewMode, refresh = true): void {
  if (refresh) {
    refreshToday()
    void syncEdits()
  }
  if (mode === viewMode.value) return
  if (mode === 'week') onlyRisk.value = false
  viewMode.value = mode
}

function selectStripDate(date: string): void {
  followingDefaultDate = false
  selectedDate.value = date
  targetMeal.value = undefined
  landingHint.value = ''
}

async function openWeekDay(date: string, period?: MealPeriod): Promise<void> {
  selectStripDate(date)
  targetMeal.value = period
  setViewMode('day')
  await nextTick()
  if (!period || !day.value?.meals.some((meal) => meal.mealPeriod === period)) contextTitle.value?.focus()
}

function rememberWeekScroll(left: number, week: string): void {
  weekScroll.set(week, left)
}

function stepDate(direction: -1 | 1): void {
  const next = addDays(selectedDate.value, viewMode.value === 'day' ? direction : direction * 7)
  if (next) selectStripDate(next)
}

function selectWeek(week: string): void {
  if (week === selectedWeek.value) return
  const entry = data.value?.index.weeks.find((item) => item.week === week)
  if (entry) selectStripDate(entry.dates[0] ?? entry.startDate)
}

function onDateChange(event: Event): void {
  const input = event.target as HTMLInputElement
  if (parseIsoDate(input.value)) selectStripDate(input.value)
  else input.value = selectedDate.value
}

function refreshToday(): void {
  const now = new Date()
  today.value = todayIsoDate(now)
  const target = smartDefaultDate(now)
  defaultDate.value = target
  if (!followingDefaultDate || !data.value) return
  const dates = datesFromIndex(data.value.index.weeks)
  const next = resolveDefaultDate(dates, target)
  landingHint.value = dates.length === 0 ? '' : next !== target
    ? `${formatMonthDay(target)}的食谱尚未登记，先显示 ${formatMonthDay(next)}。`
    : next !== today.value ? `已到周末或放学后，当前选中 ${formatMonthDay(next)}。` : ''
  selectedDate.value = next
}

function goDefaultDate(): void {
  followingDefaultDate = true
  targetMeal.value = undefined
  refreshToday()
  void nextTick(() => weekView.value?.revealDate(selectedDate.value))
}

function openTrace(dish: MenuDish, meal: MenuMeal): void {
  const knowledge = knowledgeByName.value.get(dish.name)
  const mealImages = dish.sourceImage ? meal.images.filter((image) => image.src === dish.sourceImage) : []
  // 溯源图默认展示当餐截图；若该餐次未挂图（如早餐/早点/午点），回退到当天食谱图，再回退到该菜历史食谱图。
  const images = mealImages.length
    ? mealImages
    : dayImages.value.length
      ? dayImages.value
      : (knowledge?.sourceImages ?? []).map((src) => ({
          src: resolveAssetUrl(src),
          alt: `${dish.name}的历史食谱图`,
        }))
  traceTarget.value = {
    date: meal.date,
    mealLabel: meal.mealLabel,
    mealTime: MEAL_TIMES[meal.mealPeriod],
    dish,
    images,
    knowledge,
    note: meal.notes.join(' · ') || undefined,
  }
}

function openPreview(image: ImagePreview): void {
  preview.value = image
}

function printWeek(): void {
  if (weekReady.value && !overlayOpen.value && !exportBlocked.value) window.print()
}

watch(selectedDate, (date) => {
  if (typeof document !== 'undefined') document.title = `${formatMonthDay(date)} · Leleat`
}, { immediate: true })

let bodyOverflow: string | null = null
watch(overlayOpen, (open) => {
  if (open && bodyOverflow === null) {
    bodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
  } else if (!open && bodyOverflow !== null) {
    document.body.style.overflow = bodyOverflow
    bodyOverflow = null
  }
})

let dateRefreshTimer: ReturnType<typeof setInterval> | undefined
onMounted(() => {
  dateRefreshTimer = setInterval(refreshToday, 60_000)
  window.addEventListener('focus', refreshToday)
  document.addEventListener('visibilitychange', refreshToday)
  void syncEdits()
  void loadPageData()
})

onBeforeUnmount(() => {
  ++weekRequest
  clearInterval(dateRefreshTimer)
  window.removeEventListener('focus', refreshToday)
  document.removeEventListener('visibilitychange', refreshToday)
  if (bodyOverflow !== null) document.body.style.overflow = bodyOverflow
})
</script>

<template>
  <div class="screen-only menu-site">
    <header class="menu-site-header">
      <div class="menu-wrap menu-brandbar">
        <div class="menu-brand">
          <span class="menu-logo" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 19c-1-5 1-9 7-12 1 6-2 10-7 10M10 16c-5 0-6-3-6-7 4 0 7 2 7 5m1 5v2" />
            </svg>
          </span>
          <div><p class="menu-brand-name">乐乐食谱</p><p class="menu-brand-note">幼儿园食谱 · 过敏替餐</p></div>
        </div>
        <div class="menu-brand-actions" role="group" aria-label="打印与导出">
          <button type="button" class="menu-control" :disabled="!weekReady || exportBlocked" @click="printWeek">打印本周</button>
          <button type="button" class="menu-control" :disabled="!data || exportBlocked" @click="exportOpen = true">导出</button>
        </div>
      </div>
    </header>

    <main id="main" class="menu-wrap menu-main">
      <p v-if="syncBusy" role="status" class="menu-info">{{ edits ? '已显示本地替餐，正在同步最新方案…' : '正在加载已保存的替餐方案…' }}</p>
      <div v-else-if="!syncBusy && syncError" role="alert" class="menu-info">
        {{ edits ? '暂用上次同步的替餐。同步成功后可编辑、打印或导出。' : syncError }} <button type="button" class="menu-control" @click="syncEdits">重试</button>
      </div>
      <p v-if="editPartiallyConfigured" role="status" class="menu-info">替餐服务配置不完整，目前仅可浏览静态食谱。</p>
      <div v-if="saveNotice" class="menu-info">
        <span role="status">{{ saveNotice }}</span>
      </div>
      <div v-if="loading" class="menu-state" aria-busy="true" role="status">正在读取食谱索引…</div>
      <section v-else-if="error" class="menu-state" role="alert">
        <h1>食谱未能加载</h1>
        <p>{{ error }}</p>
        <button type="button" class="menu-control menu-primary" @click="loadPageData">重新加载</button>
      </section>

      <template v-else>
        <div class="menu-controls">
          <div class="menu-segment" role="group" aria-label="食谱视图">
            <button type="button" :aria-pressed="viewMode === 'week'" @click="setViewMode('week')">周览</button>
            <button type="button" :aria-pressed="viewMode === 'day'" @click="setViewMode('day')">日览</button>
          </div>
          <nav class="menu-navigation" aria-label="日期导航">
            <div class="menu-week-picker">
              <button type="button" class="menu-control menu-arrow" :aria-label="viewMode === 'day' ? '上一天' : '上一周'" @click="stepDate(-1)">
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 5-5 5 5 5" /></svg>
              </button>
              <label for="menu-week" class="sr-only">选择已登记的周</label>
              <select id="menu-week" class="menu-control menu-select" :value="selectedWeek" @change="selectWeek(($event.target as HTMLSelectElement).value)">
                <option v-if="!selectedWeekOption" :value="selectedWeek">{{ formatWeekNumber(selectedWeek) }} · 未登记</option>
                <option v-for="option in weekOptions" :key="option.week" :value="option.week">{{ option.label }}</option>
              </select>
              <button type="button" class="menu-control menu-arrow" :aria-label="viewMode === 'day' ? '下一天' : '下一周'" @click="stepDate(1)">
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 5 5 5-5 5" /></svg>
              </button>
            </div>
            <button type="button" class="menu-control" @click="goDefaultDate">{{ defaultDate === today ? '回今天' : defaultDate === addDays(today, 1) ? '看明日' : '看下个上学日' }}</button>
          </nav>
        </div>

        <section class="menu-context" aria-labelledby="menu-title">
          <div class="menu-context-name">
            <p class="menu-kicker">{{ viewMode === 'week' ? '周览' : '日览' }} · {{ formatWeekNumber(selectedWeek) }}<span v-if="viewMode === 'day' && selectedDate === today"> · 今天</span></p>
            <h1 id="menu-title" ref="contextTitle" tabindex="-1">{{ pageTitle }}</h1>
          </div>
          <div class="menu-context-actions">
            <p v-if="showSummary" class="menu-summary" role="status">
              <span class="menu-pill">{{ viewMode === 'week' ? `${weekDays.length} 天 · ${weekMealCount} 餐` : `${day?.meals.length ?? 0} 餐` }}</span>
              <span class="menu-pill" :class="visibleRiskCount ? 'menu-pill-risk' : ''">{{ visibleRiskCount ? `${visibleRiskCount} 项需替餐` : '未标记风险' }}</span>
            </p>
            <label v-if="viewMode === 'day'" class="menu-date-jump">
              <span class="sr-only">选择日期</span>
              <input id="menu-date" type="date" class="menu-control" :value="selectedDate" @change="onDateChange" />
            </label>
            <details v-else class="menu-date-jump">
              <summary>跳到日期</summary>
              <label for="menu-date" class="sr-only">选择日期</label>
              <input id="menu-date" type="date" class="menu-control" :value="selectedDate" @change="onDateChange" />
            </details>
          </div>
        </section>

         <p v-if="landingHint" class="menu-info">{{ landingHint }}</p>
         <p v-if="selectedWeekHolidays.length" class="menu-info menu-holiday-notice" role="status">
           {{ selectedWeekHolidays.map((holiday) => `${formatMonthDay(holiday.date)} ${holiday.label}`).join(' · ') }}
         </p>
        <WeekStrip v-if="viewMode === 'day' && !weekLoading && !weekError" :days="calendarCells" @select="selectStripDate" />

        <div v-if="weekLoading" class="menu-state menu-week-state" aria-busy="true" role="status">
          正在读取{{ formatWeekNumber(selectedWeek) }}食谱…
        </div>
        <section v-else-if="weekError" class="menu-state menu-week-state" role="alert">
          <h2>这周食谱未能加载</h2>
          <p>{{ weekError }}</p>
          <button type="button" class="menu-control menu-primary" @click="loadSelectedWeek">重试这周</button>
        </section>
        <section v-else-if="!weekReady" class="menu-state menu-week-state">
          <h2>这周暂无登记的食谱</h2>
          <p>未登记不代表停餐，也不代表没有过敏风险。</p>
          <button v-if="mostRecentWeek && mostRecentWeek.week !== selectedWeek" type="button" class="menu-control" @click="selectWeek(mostRecentWeek.week)">查看最近一周</button>
        </section>
        <WeekView
          v-else-if="viewMode === 'week'"
          :key="selectedWeek"
          ref="weekView"
          :week="selectedWeek"
          :dates="weekDatesList"
          :days-by-date="weekDaysByDate"
          :selected-date="selectedDate"
           :today="today"
           :holidays="selectedWeekHolidays"
          :scroll-left="weekScroll.get(selectedWeek) ?? 0"
          @scroll="rememberWeekScroll"
          @select="openWeekDay"
        />
        <DayView v-else v-model:only-risk="onlyRisk" :day="day" :images="dayImages" :editable="editable" :target-meal="targetMeal" @edit="openEditor" @trace="openTrace" @preview="openPreview" />
      </template>
    </main>

    <footer class="menu-site-footer">
      <div class="menu-wrap menu-footer-content">
        <p>食谱记录不等于安全保证；用餐前请核对当日配料、替餐和制作过程。</p>
        <p class="menu-build"><span v-if="data">菜品库 {{ knowledgeCount }} 道 · 替餐库 {{ substituteCount }} 道 · 数据更新 {{ updatedAtLabel }} · </span>构建 {{ buildCommit }}</p>
      </div>
    </footer>
  </div>

  <PrintSheet
    v-if="data && weekReady && !exportBlocked"
    :week="selectedWeek"
    :dates="weekDatesList"
    :days="weekDays"
    :supplements="data.settings.supplements"
           :school-name="data.settings.schoolName"
           :updated-at="updatedAtLabel"
           :holidays="selectedWeekHolidays"
         />
  <p v-else class="print-only print-sheet">当前周没有可打印的食谱，请在页面中确认数据已加载。</p>

  <SubstitutionEditor
    v-if="editor && data"
    :dish="editor.dish"
    :meal="editor.meal"
    :candidates="editorCandidates"
    :recommended-ids="recommendedIds"
    :saving="saving"
    :error="saveError"
    :has-override="editor.dish.personalSelection !== undefined"
    @apply="applyEdit"
    @close="!saving && (editor = null)"
  />
  <TraceDialog :target="traceTarget" @close="traceTarget = null" @preview="openPreview" />
  <ImageLightbox :image="preview" @close="preview = null" />
  <ExportDialog
    v-if="data"
    :open="exportOpen"
    :selected-week="selectedWeek"
    :selected-week-option="selectedWeekOption"
    :week-days="weekDays"
    :week-ready="weekReady"
    :week-loading="weekLoading"
    :week-error="weekError"
    :index="data.index"
    :allergens="data.allergens"
    :substitutes="data.substitutes"
    :substitute-library="data.substituteLibrary"
    :edits="edits"
    :supplements="data.settings.supplements"
    :school-name="data.settings.schoolName"
    :updated-at="updatedAtLabel"
    @close="exportOpen = false"
  />
</template>
