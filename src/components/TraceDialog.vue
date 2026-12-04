<script setup lang="ts">
import { computed } from 'vue'
import type { DishTraceTarget, ImagePreview } from '../types'
import { formatMonthDay } from '../utils/date'
import { confirmedSubstitute } from '../utils/menu'
import ModalFrame from './ModalFrame.vue'
import RiskBadge from './RiskBadge.vue'

const props = defineProps<{ target: DishTraceTarget | null }>()
const emit = defineEmits<{ close: []; preview: [image: ImagePreview] }>()

const confirmed = computed(() => (props.target ? confirmedSubstitute(props.target.dish) : ''))
const recommended = computed(() => props.target?.dish.recommendation ?? [])
const replacementLabel = computed(() => {
  if (confirmed.value) return '已确认替餐'
  if (props.target?.dish.substituteSource === 'library') return '推荐替餐（待核对） · 动态替餐库'
  if (props.target?.dish.substituteSource === 'legacy') return '推荐替餐（待核对） · 旧替餐表'
  return '替餐待核对'
})
</script>

<template>
  <ModalFrame :open="Boolean(target)" labelledby="trace-title" size="wide" @close="emit('close')">
    <div v-if="target" class="trace-content">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="menu-kicker">{{ formatMonthDay(target.date) }} · {{ target.mealLabel }} {{ target.mealTime }}</p>
          <h2 id="trace-title" class="break-words text-xl font-bold sm:text-2xl">{{ target.dish.name }}</h2>
          <RiskBadge class="mt-2" :allergen-names="target.dish.allergenNames" :has-risk="target.dish.riskAllergens.length > 0" compact />
        </div>
        <button type="button" class="menu-control shrink-0" autofocus @click="emit('close')">关闭</button>
      </div>

      <section class="trace-section mt-3">
        <h3>识别食材</h3>
        <ul v-if="target.dish.ingredients.length" class="mt-2 trace-ingredients">
          <li v-for="ingredient in target.dish.ingredients" :key="ingredient" class="trace-ingredient">{{ ingredient }}</li>
        </ul>
        <p v-else class="trace-muted mt-2">未登记食材。</p>
      </section>

      <section
        v-if="target.dish.riskAllergens.length"
        class="trace-section trace-replacement mt-3"
        :class="{ 'trace-replacement--confirmed': confirmed, 'trace-replacement--recommended': !confirmed && recommended.length }"
      >
        <h3>{{ replacementLabel }}</h3>
        <p class="mt-1">{{ confirmed || recommended.join('、') || '暂无匹配候选，请核对当日替餐。' }}</p>
        <p v-if="!confirmed && recommended.length" class="mt-1 text-xs">仅供核对，不是已确认的交接安排。</p>
        <p v-if="target.dish.substituteMethod" class="mt-1 text-xs"><strong>做法参考：</strong>{{ target.dish.substituteMethod }}</p>
      </section>

      <section class="trace-section mt-3">
        <h3>当餐食谱截图</h3>
        <p class="trace-muted mt-1">截图是原菜单的唯一来源，不代表实际配料已经核实。</p>
        <div v-if="target.images.length" class="mt-2 trace-figures">
          <button
            v-for="image in target.images"
            :key="image.src"
            type="button"
            class="trace-figure"
            :aria-label="`放大查看：${image.alt}`"
            @click="emit('preview', image)"
          >
            <img :src="image.src" :alt="image.alt" loading="lazy" />
            <span class="trace-figure-caption">{{ image.alt }}（点按放大）</span>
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
.trace-ingredients {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.trace-ingredient {
  display: inline-flex;
  min-height: 28px;
  align-items: center;
  border-radius: 9px;
  padding: 3px 9px;
  background: var(--menu-surface);
  border: 1px solid var(--menu-line);
}
.trace-figures { display: flex; flex-wrap: wrap; gap: 10px; }
.trace-figure {
  display: block;
  max-width: 100%;
  border: 1px solid var(--menu-line);
  border-radius: 12px;
  padding: 0;
  overflow: hidden;
  background: var(--menu-surface);
  cursor: zoom-in;
  text-align: left;
}
.trace-figure img {
  display: block;
  max-width: 100%;
  width: auto;
  max-height: 62vh;
  height: auto;
  object-fit: contain;
}
.trace-figure-caption {
  display: block;
  padding: 6px 9px;
  color: var(--menu-muted);
  font-size: .78rem;
}
.trace-replacement { color: var(--menu-muted, #526256); }
.trace-replacement--recommended { background: #fff3c5; color: #795600; }
.trace-replacement--confirmed { background: #fae9ec; color: #a11c2c; }
</style>
