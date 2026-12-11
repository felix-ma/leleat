<script setup lang="ts">
import { computed, nextTick } from 'vue'
import type {
  Allergen,
  DataIndex,
  MenuDay,
  SubstituteLibrary,
  SubstitutesMap,
  WeekOption,
} from '../types'
import ExportPanel from './ExportPanel.vue'
import ModalFrame from './ModalFrame.vue'

import type { EditState } from '../utils/substitutions'

const props = defineProps<{
  open: boolean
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

const emit = defineEmits<{
  close: []
}>()

const canPrint = computed(() =>
  props.weekReady && !props.weekLoading && !props.weekError && props.weekDays.length > 0,
)

const printHint = computed(() => {
  if (props.weekLoading) return '正在加载本周食谱…'
  if (props.weekError) return '本周食谱加载失败，暂不能打印。'
  if (!canPrint.value) return '本周没有可打印的食谱，可在下方选择历史日期导出。'
  return 'A4 横向，包含周一至周五食谱和周一至周日补剂勾选。'
})

async function printCurrentWeek(): Promise<void> {
  if (!props.open || !canPrint.value) return
  emit('close')
  // 先移除原生弹窗的顶层和遮罩，再打印最新确认可用的周表。
  await nextTick()
  if (!props.open && canPrint.value) window.print()
}
</script>

<template>
  <ModalFrame :open="open" labelledby="export-dialog-title" size="wide" @close="emit('close')">
    <div class="mb-4 flex items-start justify-between gap-4 px-1">
      <div>
        <p class="eyebrow">Export &amp; Print</p>
        <h2 id="export-dialog-title" class="mt-1 font-display text-2xl font-semibold text-ink">
          导出 / 打印
        </h2>
        <p class="mt-1 text-xs leading-5 text-ink-muted">
          打印和 Word 使用已保存的替餐；尚未确认替餐的风险菜按推荐替餐打印。保存替餐不代表已核实过敏原。
        </p>
      </div>
      <button
        type="button"
        class="icon-btn shrink-0"
        aria-label="关闭导出面板"
        autofocus
        @click="emit('close')"
      >
        <svg class="h-5 w-5" viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
        </svg>
      </button>
    </div>

    <div class="mb-4 flex flex-col gap-2 rounded-2xl border border-leaf-100 bg-leaf-50/70 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p class="text-sm font-semibold text-leaf-800">在线打印本周</p>
        <p id="export-print-hint" class="mt-0.5 text-xs text-leaf-700/75" role="status">{{ printHint }}</p>
      </div>
      <button
        type="button"
        class="btn btn-secondary shrink-0 bg-white/70 disabled:cursor-not-allowed disabled:opacity-50"
        :disabled="!canPrint"
        aria-describedby="export-print-hint"
        @click="printCurrentWeek"
      >
        打印本周
      </button>
    </div>

    <ExportPanel
      :selected-week="selectedWeek"
      :selected-week-option="selectedWeekOption"
      :week-ready="weekReady"
      :week-loading="weekLoading"
      :week-error="weekError"
      :week-days="weekDays"
      :index="index"
      :allergens="allergens"
      :substitutes="substitutes"
      :substitute-library="substituteLibrary"
      :edits="edits"
      :supplements="supplements"
      :school-name="schoolName"
      :updated-at="updatedAt"
    />
  </ModalFrame>
</template>
