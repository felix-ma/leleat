<script setup lang="ts">
import { computed, onMounted, ref, useId, watch } from 'vue'
import { MEAL_LABELS, MEAL_PERIODS, MEAL_TIMES, type Holiday, type MealPeriod, type MenuDay } from '../types'
import { formatMonthDay, weekdayLong } from '../utils/date'
import { confirmedSubstitute } from '../utils/menu'

const props = withDefaults(
  defineProps<{
    week: string
    dates: string[]
    daysByDate: Map<string, MenuDay>
    selectedDate: string
    today: string
    holidays?: Holiday[]
    scrollLeft?: number
  }>(),
  { scrollLeft: 0 },
)

const emit = defineEmits<{
  select: [date: string, meal?: MealPeriod]
  scroll: [left: number, week: string]
}>()

const titleId = useId()
const helpId = useId()
const scrollRegion = ref<HTMLDivElement | null>(null)
const corner = ref<HTMLTableCellElement | null>(null)
let restoredWeek: string | undefined
let pendingReveal: string | undefined

const columns = computed(() =>
  props.dates.map((date, index) => {
    const day = props.daysByDate.get(date)
    const riskCount = day?.riskDishCount ?? 0
    const holiday = props.holidays?.find((item) => item.date === date)
    return {
      date,
      day,
      isWeekend: index >= 5,
      isToday: date === props.today,
      isSelected: date === props.selectedDate,
      weekday: weekdayLong(date),
      monthDay: formatMonthDay(date),
      riskCount,
      mealCount: day?.meals.length ?? 0,
      auditCount: day?.auditCount ?? 0,
      status: !day ? '未登记' : riskCount > 0 ? `需替餐 ${riskCount} 道` : '未标记风险',
      holiday,
    }
  }),
)

const rows = computed(() =>
  MEAL_PERIODS.map((period) => ({
    period,
    label: MEAL_LABELS[period],
    time: MEAL_TIMES[period],
    cells: columns.value.map((column) => ({
      date: column.date,
      dateLabel: `${column.monthDay} ${column.weekday}`,
      isWeekend: column.isWeekend,
      isSelected: column.isSelected,
      holiday: column.holiday,
      meal: column.day?.meals.find((meal) => meal.mealPeriod === period),
    })),
  }))
    .filter(({ period, cells }) => period !== 'dinner' || cells.some(({ meal }) => meal))
    .map(({ period, label, time, cells }) => ({
      period,
      label,
      time,
      cells: cells.map(({ meal, ...cell }) => ({
        ...cell,
        dishes: (meal?.dishes ?? []).map((dish) => ({
          name: dish.name,
          hasRisk: dish.riskAllergens.length > 0,
          allergens: dish.allergenNames.join('、'),
          confirmed: confirmedSubstitute(dish),
          personal: dish.personalSelection,
          recommendation: dish.recommendation.join('、'),
        })),
      })),
    })),
)

function restoreScroll(): void {
  const region = scrollRegion.value
  if (!region) return
  region.scrollLeft = props.scrollLeft
  restoredWeek = props.week
  if (pendingReveal) {
    const date = pendingReveal
    pendingReveal = undefined
    revealDate(date)
  }
}

function reportScroll(): void {
  if (scrollRegion.value && restoredWeek === props.week) {
    emit('scroll', scrollRegion.value.scrollLeft, props.week)
  }
}

/** 将日期移到冻结餐次列右侧的可见区，不移动页面或接管焦点。 */
function revealDate(date: string): void {
  const region = scrollRegion.value
  if (!region || restoredWeek !== props.week) {
    // 父组件可能先于 onMounted 定位今天；等周表恢复之前的滑动位置后再定位。
    pendingReveal = date
    return
  }

  const heading = Array.from(region.querySelectorAll<HTMLButtonElement>('.week-date[data-date]')).find(
    (button) => button.dataset.date === date,
  )
  if (!heading) return

  const start = region.getBoundingClientRect().left + region.clientLeft
  const visibleStart = start + (corner.value?.getBoundingClientRect().width ?? 0)
  const visibleEnd = start + region.clientWidth
  const { left, right } = heading.getBoundingClientRect()
  if (left < visibleStart) region.scrollLeft += left - visibleStart
  else if (right > visibleEnd) region.scrollLeft += right - visibleEnd
}

function revealFocusedDate(date: string, event: FocusEvent): void {
  // Keyboard focus should clear the sticky column; a touch must not move its target before click.
  if ((event.currentTarget as HTMLButtonElement | null)?.matches(':focus-visible')) revealDate(date)
}

function selectDate(date: string, meal?: MealPeriod): void {
  reportScroll()
  emit('select', date, meal)
}

onMounted(restoreScroll)
watch(() => props.week, restoreScroll, { flush: 'post' })
defineExpose({ revealDate })
</script>

<template>
  <section class="week-board" :aria-labelledby="titleId">
    <div class="week-bar">
      <h2 :id="titleId">整周食谱</h2>
      <p :id="helpId">
        <span class="week-gesture"><span aria-hidden="true">↔ </span>左右滑动看整周 · </span>点日期或餐次看当天
      </p>
    </div>
    <div
      ref="scrollRegion"
      class="week-scroll"
      role="region"
      tabindex="0"
      :aria-labelledby="titleId"
      :aria-describedby="helpId"
      @scroll.passive="reportScroll"
    >
       <table class="week-table">
        <caption class="sr-only">周一到周日，按餐次对照</caption>
        <colgroup>
          <col class="meal-column" />
          <col v-if="dates.length" :span="dates.length" />
        </colgroup>
        <thead>
          <tr>
            <th ref="corner" scope="col" class="row-label">餐次</th>
            <th
              v-for="column in columns"
              :key="column.date"
              scope="col"
               :class="{ weekend: column.isWeekend, current: column.isSelected, holiday: column.holiday }"
            >
              <button
                type="button"
                class="week-date"
                :class="{ selected: column.isSelected }"
                :data-date="column.date"
                :aria-current="column.isToday ? 'date' : undefined"
                 :aria-label="`${column.weekday}${column.isToday ? ' 今天' : ''}，${column.monthDay}，${column.holiday ? column.holiday.label : column.status}，${column.holiday ? '无食谱' : '查看当天食谱'}`"
                @focus="revealFocusedDate(column.date, $event)"
                @click="selectDate(column.date)"
              >
                <strong>{{ column.weekday }} <small v-if="column.isToday" class="today-label">今天</small></strong>
                <time :datetime="column.date">{{ column.monthDay }}</time>
                <small v-if="column.holiday" class="holiday-label">{{ column.holiday.label }}</small>
                <small v-else :class="{ 'has-risk': column.riskCount > 0 }">{{ column.status }}</small>
              </button>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.period">
            <th scope="row" class="row-label">
              {{ row.label }}
              <span v-if="row.time" class="row-label-time">{{ row.time }}</span>
            </th>
            <td
              v-for="cell in row.cells"
              :key="cell.date"
              class="week-meal-cell"
               :class="{ weekend: cell.isWeekend, current: cell.isSelected, holiday: cell.holiday }"
            >
              <button
                type="button"
                class="week-meal-button"
                :data-date="cell.date"
                @focus="revealFocusedDate(cell.date, $event)"
                @click="selectDate(cell.date, row.period)"
              >
                <span class="sr-only">{{ cell.dateLabel }} {{ row.label }} {{ row.time }}，</span>
                 <span v-if="cell.holiday" class="holiday-cell-label">放假 · 无食谱</span>
                 <span v-else-if="cell.dishes.length" class="week-dishes">
                  <span v-for="(dish, index) in cell.dishes" :key="`${dish.name}-${index}`" class="week-dish">
                    <span :class="{ 'has-risk': dish.hasRisk }">{{ dish.name }}</span>
                    <span v-if="dish.allergens" class="week-allergens">含 {{ dish.allergens }}</span>
                    <span v-else-if="dish.hasRisk" class="week-allergens">过敏风险待核对</span>
                    <span v-if="dish.confirmed || (dish.personal !== null && dish.recommendation)" class="sr-only">{{ dish.confirmed ? '已选替餐：' : '推荐替餐，待核对：' }}</span>
                    <span v-if="dish.hasRisk || dish.personal !== undefined" class="replacement" :class="{ confirmed: dish.confirmed, recommended: !dish.confirmed && dish.personal !== null && dish.recommendation }">
                      {{ dish.confirmed ? `替 ${dish.confirmed}` : dish.personal === null ? '未安排替餐' : dish.recommendation ? `替 ${dish.recommendation}` : '暂无推荐，请核对' }}
                    </span>
                  </span>
                </span>
                <span v-else class="not-listed">未登记</span>
                <span class="sr-only">，查看当天食谱</span>
              </button>
            </td>
          </tr>
        </tbody>
        <tfoot>
          <tr>
            <th scope="row" class="row-label">当天小结</th>
            <td
              v-for="column in columns"
              :key="column.date"
              class="week-day-summary"
              :class="{ weekend: column.isWeekend, current: column.isSelected }"
            >
               <template v-if="column.holiday">
                 <span class="holiday-cell-label">{{ column.holiday.label }}</span>
               </template>
               <template v-else-if="column.day">
                <span>{{ column.mealCount }} 餐</span>
                <span v-if="column.auditCount" class="week-audit-count">搭配提醒 {{ column.auditCount }}</span>
              </template>
              <span v-else>未登记</span>
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  </section>
</template>

<style scoped>
.week-board {
  margin-top: 12px;
  min-width: 0;
  max-width: 100%;
  container: menu-week-board / inline-size;
}

.week-bar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: 4px 12px;
  margin-bottom: 8px;
}

.week-bar h2 {
  font-size: 1.18rem;
  font-weight: 700;
  line-height: 1.3;
}

.week-bar p {
  font-size: 0.88rem;
  color: var(--menu-muted, #526256);
}

.week-gesture {
  color: var(--menu-forest, #285941);
  font-weight: 700;
}

@container menu-week-board (min-width: calc(58rem + 2px)) {
  .week-gesture {
    display: none;
  }
}

.week-scroll {
  --meal-column: 4.75rem;
  width: 100%;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scroll-padding-inline-start: var(--meal-column);
  scroll-behavior: auto;
  border: 1px solid var(--menu-line, #dedfd3);
  border-radius: 18px;
  background: var(--menu-surface, #fffefa);
}

.week-table {
  width: 100%;
  min-width: 58rem;
  table-layout: fixed;
  border-collapse: separate;
  border-spacing: 0;
  overflow-wrap: anywhere;
}

.meal-column {
  width: var(--meal-column);
}

.week-table th,
.week-table td {
  border-bottom: 1px solid var(--menu-line, #dedfd3);
  border-inline-end: 1px solid var(--menu-line, #dedfd3);
  padding: 10px;
  text-align: start;
  vertical-align: top;
}

.week-table tr > :last-child {
  border-inline-end: none;
}

.week-table tfoot tr:last-child > * {
  border-bottom: none;
}

.week-table .week-meal-cell {
  position: relative;
  padding: 0;
}

.week-meal-button {
  display: block;
  width: 100%;
  min-height: 44px;
  padding: 10px;
  text-align: start;
  cursor: pointer;
}

/* A meal shorter than its neighbors still has the entire cell as its target. */
.week-meal-button::after {
  position: absolute;
  inset: 0;
  content: '';
}

.week-meal-button:focus-visible { outline: none; }
.week-meal-button:focus-visible::after {
  outline: 2px solid var(--menu-focus, #285941);
  outline-offset: -3px;
}

@media (hover: hover) {
  .week-meal-button:hover::after { background: #2859410d; }
}

.week-table thead th {
  padding: 0;
  background: #eef0e7;
  vertical-align: middle;
}

.week-table .row-label {
  position: sticky;
  inset-inline-start: 0;
  z-index: 1;
  background: #eef0e7;
  box-shadow: 2px 0 3px #202c2417;
  padding: 10px 7px;
  text-align: center;
  vertical-align: middle;
  font-size: 0.94rem;
  font-weight: 700;
}

.week-table thead .row-label {
  z-index: 2;
}

.week-table .row-label-time {
  display: block;
  margin-top: 2px;
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--menu-muted, #526256);
}

.week-table .weekend {
  background: #f5f3eb;
}

.week-table .current {
  background: #eef5eb;
}

.week-table .holiday {
  background: #f3f0e8;
}

.week-date {
  display: block;
  width: 100%;
  min-height: 78px;
  padding: 8px 10px;
  border: none;
  background: transparent;
  cursor: pointer;
  text-align: start;
  color: var(--menu-ink, #202c24);
}

.week-date:hover {
  background: #2859410d;
}

.week-date:focus-visible {
  outline-offset: -4px;
}

.week-date.selected {
  box-shadow: inset 0 -3px var(--menu-forest, #285941);
}

.week-date strong,
.week-date time {
  display: block;
}

.week-date small,
.week-date time {
  color: var(--menu-muted, #526256);
  font-size: 0.8rem;
}

.week-date small {
  font-weight: 600;
}

.week-date .today-label {
  color: var(--menu-forest, #285941);
  font-weight: 750;
}

.week-date .holiday-label,
.holiday-cell-label {
  color: #795600;
  font-weight: 700;
}

.holiday-cell-label {
  display: block;
  padding: 10px;
}

.week-date .has-risk,
.week-dishes .has-risk {
  color: var(--menu-rose, #852d48);
  font-weight: 700;
}

.week-dishes,
.week-dish {
  display: block;
  font-size: 0.94rem;
}

.week-dish + .week-dish {
  margin-top: 6px;
  padding-top: 6px;
  border-top: 1px solid var(--menu-line, #dedfd3);
}

.week-allergens {
  display: block;
  color: var(--menu-rose, #852d48);
  font-size: 0.8rem;
}

.replacement {
  display: block;
  margin-top: 3px;
  color: var(--menu-muted, #526256);
  font-size: 0.8rem;
  font-weight: 700;
}

.replacement.recommended {
  color: #795600;
}

.replacement.confirmed {
  color: #a11c2c;
}

.not-listed,
.week-day-summary {
  color: var(--menu-muted, #526256);
  font-size: 0.82rem;
}

.week-audit-count {
  display: block;
  margin-top: 3px;
  color: var(--menu-amber, #694416);
  font-weight: 650;
}
</style>
