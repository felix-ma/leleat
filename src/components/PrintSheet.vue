<script setup lang="ts">
import { computed } from 'vue'
import { MEAL_LABELS, MEAL_ORDER, MEAL_TIMES, type Holiday, type MealPeriod, type MenuDay, type MenuDish } from '../types'
import { formatWeekNumber, formatWeekRange, weekdayLong } from '../utils/date'
import { confirmedSubstitute } from '../utils/menu'

const props = defineProps<{
  week: string
  dates: string[]
  days: MenuDay[]
  supplements: string[]
  schoolName?: string
  updatedAt: string
  holidays?: Holiday[]
}>()

const daysByDate = computed(() => new Map(props.days.map((day) => [day.date, day])))
const menuDates = computed(() => props.dates.slice(0, 5))
const supplementDates = computed(() => props.dates.slice(0, 7))

interface MealRow {
  period: MealPeriod
  label: string
}

const mealRows = computed<MealRow[]>(() => {
  const labels = new Map<MealPeriod, string>()
  for (const date of menuDates.value) {
    for (const meal of daysByDate.value.get(date)?.meals ?? []) {
      if (!labels.has(meal.mealPeriod)) {
        labels.set(meal.mealPeriod, meal.mealLabel || MEAL_LABELS[meal.mealPeriod])
      }
    }
  }
  return [...labels.entries()]
    .map(([period, label]) => ({ period, label }))
    .sort((left, right) => MEAL_ORDER[left.period] - MEAL_ORDER[right.period])
})

function dishesFor(date: string, period: MealPeriod): MenuDish[] {
  const day = daysByDate.value.get(date)
  return day?.meals.find((meal) => meal.mealPeriod === period)?.dishes ?? []
}

function printSubstitute(dish: MenuDish): string {
  if (dish.riskAllergens.length === 0 && !dish.personalSelection) return ''
  // 纸质/Word 上直接给出可用的替餐：已确认优先，其次推荐候选；不再显示「待核对」字样。
  const label = confirmedSubstitute(dish) || dish.recommendation[0] || ''
  return label ? `（替：${label}）` : ''
}

function rangeLabel(): string {
  return formatWeekRange(props.dates[0] ?? '', props.dates[6] ?? '')
}

function shortDate(date: string): string {
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`
}

function holidayLabel(date: string): string | undefined {
  return props.holidays?.find((holiday) => holiday.date === date)?.label
}
</script>

<template>
  <section class="print-only print-sheet" aria-label="打印用周食谱和补剂清单">
    <header class="print-header">
      <p class="print-meta">
        {{ rangeLabel() }} · {{ formatWeekNumber(week) }}<template v-if="updatedAt"> · 数据更新：{{ updatedAt }}</template>
      </p>
    </header>

    <template v-if="mealRows.length > 0">
      <table class="print-menu-table">
        <colgroup>
          <col style="width: 8%" />
          <col v-for="date in menuDates" :key="date" style="width: 18.4%" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">餐次</th>
            <th v-for="date in menuDates" :key="date" scope="col">
              {{ weekdayLong(date) }}<br /><span class="print-date">{{ shortDate(date) }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="mealRow in mealRows" :key="mealRow.period">
            <th class="print-meal-label" scope="row">
              <span>{{ mealRow.label }}</span>
              <span class="print-meal-time">{{ MEAL_TIMES[mealRow.period] }}</span>
            </th>
            <td v-for="date in menuDates" :key="date">
              <span v-if="holidayLabel(date)" class="print-holiday">{{ holidayLabel(date) }}</span>
              <template v-else-if="dishesFor(date, mealRow.period).length > 0">
                <p
                  v-for="(dish, index) in dishesFor(date, mealRow.period)"
                  :key="index"
                  class="print-dish"
                  :class="{ 'print-risk': dish.riskAllergens.length > 0 }"
                >
                  <span v-if="dish.riskAllergens.length > 0" class="print-risk-marker" aria-hidden="true">※</span>
                  {{ dish.name + printSubstitute(dish) }}
                </p>
              </template>
              <span v-else class="print-empty-cell">—</span>
            </td>
          </tr>
        </tbody>
      </table>
    </template>

    <p v-else class="print-empty">本周还没有食谱数据。</p>

    <section class="print-supplement">
      <div class="print-section-heading">
        <h2>每日补剂（周一至周日，逐日勾选）</h2>
        <span>一周 5 天食谱 · 7 天补剂</span>
      </div>
      <table class="print-supplement-table">
        <colgroup>
          <col style="width: 16%" />
          <col v-for="date in supplementDates" :key="date" style="width: 12%" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">补剂</th>
            <th v-for="date in supplementDates" :key="date" scope="col">
              {{ weekdayLong(date) }}<br /><span class="print-date">{{ shortDate(date) }}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in supplements" :key="item">
            <th scope="row">{{ item }}</th>
            <td v-for="date in supplementDates" :key="date">□</td>
          </tr>
        </tbody>
      </table>
    </section>
  </section>
</template>
