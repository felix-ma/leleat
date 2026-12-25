<script setup lang="ts">
import type { CalendarDayCell } from '../types'

defineProps<{
  days: CalendarDayCell[]
}>()

const emit = defineEmits<{
  select: [date: string]
}>()
</script>

<template>
  <div class="days-tabs" role="group" aria-label="选择日期" tabindex="0">
    <button
      v-for="day in days"
      :key="day.date"
      type="button"
      class="menu-control day-tab"
      :class="{ weekend: day.isWeekend }"
       :data-menu-status="day.holidayLabel ? 'holiday' : !day.hasMenu ? 'unlisted' : day.riskDishCount > 0 ? 'risk' : 'listed'"
       :aria-label="`${day.monthDay} ${day.weekday}${day.isToday ? '，今天' : ''}，${day.holidayLabel ?? (!day.hasMenu ? '未登记' : day.riskDishCount > 0 ? `需替餐 ${day.riskDishCount} 道` : '未标记风险')}`"
      :aria-pressed="day.isSelected"
      :aria-current="day.isToday ? 'date' : undefined"
      @click="emit('select', day.date)"
    >
       <span class="day-tab-number">{{ day.dayNumber }}</span>
       <span class="day-tab-weekday">{{ day.weekday }}</span>
       <span v-if="day.holidayLabel" class="day-tab-holiday">{{ day.holidayLabel }}</span>
    </button>
  </div>
  <p class="day-tabs-key" aria-hidden="true">
    <span><i class="day-marker day-marker--risk" />需替餐</span>
    <span><i class="day-marker day-marker--listed" />已登记 · 未标记风险</span>
  </p>
</template>

<style scoped>
.days-tabs {
  display: grid;
  grid-template-columns: repeat(7, minmax(2.125rem, 1fr));
  gap: clamp(3px, 1vw, 6px);
  margin-top: 13px;
  max-width: 100%;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
}

.day-tab {
  position: relative;
  display: grid;
  place-content: center;
  justify-items: center;
  gap: 2px;
  min-width: 0;
  min-height: 48px;
  border: 1px solid var(--menu-line, #dedfd3);
  border-radius: 12px;
  padding: 5px 2px;
  background: var(--menu-surface, #fffefa);
  color: var(--menu-ink, #202c24);
  text-align: center;
  line-height: 1.15;
}

.day-tab.weekend {
  background: var(--menu-paper, #f8f6ef);
}

.day-tab:hover {
  border-color: var(--menu-forest, #285941);
}

.day-tab:focus-visible {
  outline-offset: -3px;
}

.day-tab-number,
.day-tab-weekday {
  white-space: nowrap;
  overflow-wrap: normal;
}

.day-tab-holiday {
  color: #795600;
  font-size: .65rem;
  font-weight: 700;
}

.day-tab-number {
  font-size: 0.98rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.day-tab-weekday {
  color: var(--menu-muted, #526256);
  font-size: 0.78rem;
  font-weight: 550;
}

.day-tab[aria-current='date']::after {
  content: '';
  position: absolute;
  inset-block-start: 5px;
  inset-inline-end: 5px;
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: currentColor;
}

.day-tab[aria-pressed='true'] {
  border-color: var(--menu-forest, #285941);
  background: var(--menu-forest, #285941);
  color: #fff;
}

.day-tab[aria-pressed='true'] .day-tab-weekday {
  color: inherit;
}

.day-tab[data-menu-status='risk']::before,
.day-tab[data-menu-status='listed']::before,
.day-tab[data-menu-status='holiday']::before {
  position: absolute;
  inset-block-end: 4px;
  inset-inline-end: 5px;
  content: '';
}

.day-tab[data-menu-status='risk']::before,
.day-marker--risk {
  width: 5px;
  height: 5px;
  background: var(--menu-rose, #852d48);
  transform: rotate(45deg);
}

.day-tab[data-menu-status='listed']::before,
.day-marker--listed {
  width: 6px;
  height: 6px;
  border: 1px solid var(--menu-forest, #285941);
  border-radius: 50%;
}

.day-tab[data-menu-status='holiday']::before {
  width: 6px;
  height: 6px;
  border: 1px solid #795600;
  transform: rotate(45deg);
}

.day-tab[aria-pressed='true'][data-menu-status='risk']::before { background: #ffe1ea; }
.day-tab[aria-pressed='true'][data-menu-status='listed']::before { border-color: currentColor; }

.day-tabs-key {
  display: flex;
  flex-wrap: wrap;
  gap: 1px 12px;
  margin-top: 4px;
  color: var(--menu-muted, #526256);
  font-size: .75rem;
}

.day-tabs-key > span { display: inline-flex; align-items: center; gap: 5px; }
.day-marker { display: inline-block; }
</style>
