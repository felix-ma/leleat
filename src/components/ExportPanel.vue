<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import type { Allergen, DataIndex, MenuDay, SubstituteLibrary, SubstitutesMap, WeekOption } from '../types'
import { loadWeeks } from '../utils/dataLoader'
import { formatWeekNumber, formatWeekRange, parseIsoDate } from '../utils/date'
import { exportCsv } from '../utils/exportCsv'
import type { DocxExportOptions } from '../utils/exportDocx'
import { buildExportRows, buildMenuDays } from '../utils/menu'

import type { EditState } from '../utils/substitutions'

const props = defineProps<{
  selectedWeek: string
  selectedWeekOption: WeekOption | null
  weekReady: boolean
  weekLoading: boolean
  weekError: string
  weekDays: MenuDay[]
  index: DataIndex
  allergens: Allergen[]
  substitutes: SubstitutesMap
  substituteLibrary: SubstituteLibrary
  edits?: EditState | null
  supplements: string[]
  schoolName?: string
  updatedAt?: string
}>()

type RangeMode = 'week' | 'custom'
type RangeState =
  | { kind: 'ready'; days: MenuDay[] }
  | { kind: 'loading' | 'error' | 'empty' | 'invalid'; message: string }

const rangeMode = ref<RangeMode>('week')
const customStart = ref('')
const customEnd = ref('')
const customRetry = ref(0)
const customState = shallowRef<RangeState>({ kind: 'empty', message: '所选区间没有食谱。' })
const isExportingDocx = ref(false)
const status = ref<{ tone: 'success' | 'error'; message: string } | null>(null)
let exportGeneration = 0

const dataBounds = computed(() => props.index.range)

function resetCustomDates(): void {
  const { startDate, endDate } = dataBounds.value
  const option = props.selectedWeekOption
  if (option) {
    // 自定义日期控件的范围是有食谱的首末日，可能不含当前周的周末。
    customStart.value = option.startDate < startDate ? startDate : option.startDate
    customEnd.value = option.endDate > endDate ? endDate : option.endDate
  } else {
    const latest = props.index.weeks.reduce<DataIndex['weeks'][number] | undefined>(
      (selected, entry) => !selected || entry.endDate > selected.endDate ? entry : selected,
      undefined,
    )
    customStart.value = latest?.startDate ?? startDate
    customEnd.value = latest?.endDate ?? endDate
  }
}

watch(
  [() => props.selectedWeekOption, () => props.index],
  () => {
    if (rangeMode.value === 'week') resetCustomDates()
  },
  { immediate: true },
)

function customRangeError(start: string, end: string): string {
  if (!start || !end) return '请选择完整的起止日期。'
  if (!parseIsoDate(start) || !parseIsoDate(end)) return '日期格式无效，请重新选择。'
  if (start > end) return '开始日期不能晚于结束日期。'
  return ''
}

watch(
  [rangeMode, customStart, customEnd, () => props.index, () => props.allergens,
    () => props.substitutes, () => props.substituteLibrary, () => props.edits, customRetry],
  async ([mode, start, end, index, allergens, substitutes, library, edits], _, onCleanup) => {
    // 切换范围、日期、重试或关闭面板即作废本次请求。底层 loader 仍可按周缓存。
    let stale = false
    onCleanup(() => { stale = true })
    if (mode !== 'custom') return

    const error = customRangeError(start, end)
    if (error) {
      customState.value = { kind: 'invalid', message: error }
      return
    }

    const weeks = index.weeks
      .filter((entry) => entry.startDate <= end && entry.endDate >= start)
      .map((entry) => entry.week)
    if (weeks.length === 0) {
      customState.value = { kind: 'empty', message: '所选区间没有食谱。' }
      return
    }

    customState.value = { kind: 'loading', message: '正在加载所选区间的周食谱…' }
    try {
      const entries = await loadWeeks(weeks)
      if (stale) return
      // 同一日期的建议始终按其完整 ISO 周评分，不因导出范围裁剪而改变。
      const days = buildMenuDays(entries, allergens, substitutes, library, edits)
        .filter((day) => day.date >= start && day.date <= end)
      customState.value = days.length > 0
        ? { kind: 'ready', days }
        : { kind: 'empty', message: '所选区间没有食谱。' }
    } catch (caught) {
      if (stale) return
      console.error('[leleat] 自定义区间的周食谱加载失败', caught)
      customState.value = { kind: 'error', message: '所选区间的食谱加载失败，请重试。' }
    }
  },
  { flush: 'sync' },
)

const rangeState = computed<RangeState>(() => {
  if (rangeMode.value === 'custom') return customState.value
  if (props.weekLoading) return { kind: 'loading', message: '正在加载本周食谱…' }
  if (props.weekError) return { kind: 'error', message: props.weekError }
  if (!props.weekReady || props.weekDays.length === 0) {
    return { kind: 'empty', message: '本周没有可导出的食谱，可改选自定义区间。' }
  }
  return { kind: 'ready', days: props.weekDays }
})

const rows = computed(() => {
  const state = rangeState.value
  return state.kind === 'ready' ? buildExportRows(state.days) : []
})

const effectiveStart = computed(() =>
  rangeMode.value === 'week' ? props.selectedWeekOption?.startDate ?? '' : customStart.value,
)

const effectiveEnd = computed(() =>
  rangeMode.value === 'week' ? props.selectedWeekOption?.endDate ?? '' : customEnd.value,
)

const fileBase = computed(() => rangeMode.value === 'week'
  ? `leleat-${props.selectedWeek}`
  : `leleat-${customStart.value}_${customEnd.value}`,
)

const exportDisabled = computed(() => rangeState.value.kind !== 'ready' || isExportingDocx.value)

watch([rangeState, fileBase], () => {
  // 已开始的文件仍按原快照生成，但不能覆盖当前范围的进度或结果。
  exportGeneration += 1
  isExportingDocx.value = false
  status.value = null
}, { flush: 'sync' })

onBeforeUnmount(() => { exportGeneration += 1 })

function selectMode(mode: RangeMode): void {
  if (mode === rangeMode.value) return
  if (mode === 'custom' && (!customStart.value || !customEnd.value)) resetCustomDates()
  rangeMode.value = mode
}

async function handleDocx(): Promise<void> {
  const state = rangeState.value
  if (state.kind !== 'ready' || isExportingDocx.value) return

  const generation = ++exportGeneration
  const base = fileBase.value
  const start = effectiveStart.value
  const end = effectiveEnd.value
  isExportingDocx.value = true
  status.value = null

  try {
    // 菜单是纯数据，先脱离 Vue 响应式引用并复制；动态导入后不再读取当前日期或菜单。
    const snapshot: DocxExportOptions = {
      days: JSON.parse(JSON.stringify(state.days)) as MenuDay[],
      rangeStart: start,
      rangeEnd: end,
      supplements: [...props.supplements],
      title: rangeMode.value === 'week' ? '乐乐 · 本周食谱与替餐' : '乐乐 · 食谱与替餐',
      rangeLabel: formatWeekRange(start, end),
      fileBase: base,
      schoolName: props.schoolName,
      updatedAt: props.updatedAt,
    }
    const { exportDocx } = await import('../utils/exportDocx')
    await exportDocx(snapshot)
    if (generation === exportGeneration) status.value = { tone: 'success', message: `已生成 ${base}.docx` }
  } catch (caught) {
    if (generation !== exportGeneration) return
    console.error('[leleat] 生成 DOCX 失败', caught)
    status.value = { tone: 'error', message: 'DOCX 生成失败，请重试或改用 CSV。' }
  } finally {
    if (generation === exportGeneration) isExportingDocx.value = false
  }
}

function handleCsv(): void {
  if (exportDisabled.value) return
  const base = fileBase.value
  const snapshot = rows.value
  try {
    exportCsv(snapshot, base)
    status.value = { tone: 'success', message: `已生成 ${base}.csv` }
  } catch (caught) {
    console.error('[leleat] 生成 CSV 失败', caught)
    status.value = { tone: 'error', message: 'CSV 生成失败，请稍后重试。' }
  }
}
</script>

<template>
  <section class="card min-w-0 p-3.5 sm:p-5" aria-labelledby="export-title">
    <div class="flex items-start gap-3">
      <span
        class="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-leaf-600 text-white"
        aria-hidden="true"
      >
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 3v11m0 0 4-4m-4 4-4-4M5 16.5v2A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5v-2"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
      <div>
        <h3 id="export-title" class="font-display text-xl font-semibold text-ink">导出周食谱</h3>
        <p class="mt-1 text-xs leading-5 text-ink-muted">选择本周或历史区间。CSV 将待核对候选单列。</p>
      </div>
    </div>

    <div class="mt-4" role="group" aria-label="导出范围">
      <div class="grid grid-cols-2 gap-1 rounded-2xl bg-ink/[0.045] p-1">
        <button
          type="button"
          class="rounded-xl px-2 py-2 text-sm font-semibold transition"
          :class="rangeMode === 'week' ? 'bg-white text-leaf-700 shadow-sm' : 'text-ink-muted hover:text-ink'"
          :aria-pressed="rangeMode === 'week'"
          @click="selectMode('week')"
        >
          当前周
        </button>
        <button
          type="button"
          class="rounded-xl px-2 py-2 text-sm font-semibold transition"
          :class="rangeMode === 'custom' ? 'bg-white text-leaf-700 shadow-sm' : 'text-ink-muted hover:text-ink'"
          :aria-pressed="rangeMode === 'custom'"
          @click="selectMode('custom')"
        >
          自定义区间
        </button>
      </div>
    </div>

    <div v-if="rangeMode === 'week'" class="mt-3 rounded-2xl border border-ink/[0.06] bg-white/55 p-3.5">
      <p class="text-sm font-semibold leading-5 text-ink">{{ selectedWeekOption?.label ?? selectedWeek }}</p>
      <p class="mt-1 text-xs text-ink-faint">{{ selectedWeek }} · {{ formatWeekNumber(selectedWeek) }}</p>
    </div>

    <div v-else class="mt-3 grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-2">
      <label class="block min-w-0">
        <span class="mb-1.5 block text-xs font-semibold text-ink-muted">开始日期</span>
        <input
          v-model="customStart"
          type="date"
          class="block h-11 w-full min-w-0 rounded-xl border border-ink/10 bg-white/80 px-2.5 text-sm text-ink"
          :min="dataBounds.startDate || undefined"
          :max="dataBounds.endDate || undefined"
        />
      </label>
      <label class="block min-w-0">
        <span class="mb-1.5 block text-xs font-semibold text-ink-muted">结束日期</span>
        <input
          v-model="customEnd"
          type="date"
          class="block h-11 w-full min-w-0 rounded-xl border border-ink/10 bg-white/80 px-2.5 text-sm text-ink"
          :min="dataBounds.startDate || undefined"
          :max="dataBounds.endDate || undefined"
        />
      </label>
    </div>

    <div class="mt-3 rounded-2xl bg-honey-50/75 px-3.5 py-3">
      <div v-if="rangeState.kind === 'ready'" class="flex items-baseline justify-between gap-3" role="status">
        <span class="text-xs font-semibold text-honey-700">需核对的风险菜品</span>
        <span class="text-lg font-bold tabular-nums text-ink">{{ rows.length }} 道</span>
      </div>
      <p
        v-else
        class="text-xs leading-5"
        :class="rangeState.kind === 'error' || rangeState.kind === 'invalid' ? 'text-berry-700' : 'text-ink-muted'"
        :role="rangeState.kind === 'error' ? 'alert' : 'status'"
      >
        {{ rangeState.message }}
      </p>
      <button
        v-if="rangeMode === 'custom' && rangeState.kind === 'error'"
        type="button"
        class="btn btn-secondary mt-2"
        @click="customRetry += 1"
      >
        重试加载区间
      </button>
    </div>

    <div class="mt-3.5 grid gap-2.5 sm:grid-cols-2">
      <button
        type="button"
        class="btn btn-primary w-full disabled:cursor-not-allowed disabled:opacity-50"
        :disabled="exportDisabled"
        @click="handleDocx"
      >
        {{ isExportingDocx ? '正在生成…' : '下载 DOCX 周表' }}
      </button>
      <button
        type="button"
        class="btn btn-secondary w-full disabled:cursor-not-allowed disabled:opacity-50"
        :disabled="exportDisabled"
        @click="handleCsv"
      >
        下载 CSV 替餐明细
      </button>
    </div>

    <p v-if="rangeState.kind === 'ready'" class="mt-3 text-[0.7rem] leading-5 text-ink-faint">
      文件名：<code class="break-all font-mono text-ink-muted">{{ fileBase }}.docx</code>
    </p>
    <p
      v-if="status"
      class="mt-3 rounded-xl px-3 py-2 text-xs font-medium leading-5"
      :class="status.tone === 'success' ? 'bg-leaf-50 text-leaf-700' : 'bg-berry-50 text-berry-700'"
      role="status"
    >
      {{ status.message }}
    </p>
    <p class="mt-3 border-t border-ink/[0.06] pt-3 text-[0.7rem] leading-5 text-ink-faint">
      DOCX 为 A4 横向周表，含五个工作日和七日补剂勾选；CSV 可用 Excel 查看。
    </p>
  </section>
</template>
