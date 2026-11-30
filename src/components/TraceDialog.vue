<script setup lang="ts">
import type { DishTraceTarget, ImagePreview } from '../types'
import { formatMonthDay } from '../utils/date'
import ModalFrame from './ModalFrame.vue'

defineProps<{ target: DishTraceTarget | null }>()
const emit = defineEmits<{ close: []; preview: [image: ImagePreview] }>()
</script>

<template>
  <ModalFrame :open="Boolean(target)" labelledby="trace-title" size="wide" @close="emit('close')">
    <div v-if="target" class="trace-content">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="menu-kicker">{{ formatMonthDay(target.date) }} · {{ target.mealLabel }} {{ target.mealTime }}</p>
          <h2 id="trace-title" class="break-words text-xl font-bold sm:text-2xl">{{ target.dish.name }}</h2>
        </div>
        <button type="button" class="menu-control shrink-0" autofocus @click="emit('close')">关闭</button>
      </div>

      <section class="trace-section mt-3">
        <h3>当餐食谱截图</h3>
        <p class="trace-muted mt-1">截图是原菜单的唯一来源，不代表实际配料已经核实。</p>
        <div v-if="target.images.length" class="mt-2 flex flex-wrap gap-2">
          <button v-for="image in target.images" :key="image.src" type="button" class="menu-control" @click="emit('preview', image)">
            {{ image.alt }}
          </button>
        </div>
        <p v-else class="trace-muted mt-2">暂无可查看的食谱图。</p>
      </section>

    </div>
  </ModalFrame>
</template>

<style scoped>
.trace-content { overflow-wrap: anywhere; }
.trace-section {
  min-width: 0;
  border: 1px solid var(--menu-line);
  border-radius: 14px;
  padding: 12px;
  background: var(--menu-paper);
  font-size: .9rem;
}
.trace-section h3 { font-size: .95rem; font-weight: 750; }
.trace-muted { color: var(--menu-muted); font-size: .82rem; }
</style>
