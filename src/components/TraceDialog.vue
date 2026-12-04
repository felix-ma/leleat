<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { DishTraceTarget, ImagePreview, IngredientIndex, IngredientRecord } from '../types'
import { formatMonthDay } from '../utils/date'
import { loadIngredientIndex } from '../utils/dataLoader'
import { confirmedSubstitute } from '../utils/menu'
import ModalFrame from './ModalFrame.vue'
import RiskBadge from './RiskBadge.vue'

const props = defineProps<{ target: DishTraceTarget | null }>()
const emit = defineEmits<{ close: []; preview: [image: ImagePreview] }>()

function sameItems(left: string[], right: string[]): boolean {
  const values = new Set(left)
  return values.size === new Set(right).size && right.every((item) => values.has(item))
}

const variantNote = computed(() => {
  const { knowledge, dish } = props.target ?? {}
  const variants = knowledge?.variants
  if (!dish || !variants || variants.length < 2) return ''

  const matches = variants.filter((variant) => dish.variantId
    ? variant.variantId === dish.variantId
    : sameItems(variant.ingredients, dish.ingredients) && sameItems(variant.riskAllergens, dish.riskAllergens),
  )
  if (matches.length !== 1) return `同名菜共 ${variants.length} 种配方；未能确定本次对应哪一版，以当天登记为参考。`
  const [current] = matches
  const others = variants.filter((variant) => variant !== current).map((variant) => variant.ingredients.join('、'))
  return `同名菜共 ${variants.length} 种配方；本次为「${current.ingredients.join('、')}」，另有 ${others.join(' / ')}。`
})

const primaryNote = computed(() => {
  const knowledge = props.target?.knowledge
  if (!knowledge?.variants || knowledge.variants.length < 2) return ''
  const primary = knowledge.variants.find((variant) => variant.variantId === knowledge.primaryVariantId) ?? knowledge.variants[0]
  if (!primary) return ''
  const basis = knowledge.primaryBasis === 'manual' ? '人工指定' : knowledge.primaryBasis === 'frequency' ? '出现次数最多' : '最近一次出现'
  return `库内主配方（${basis}）：${primary.ingredients.join('、')}${primary.lastSeen ? `，最近 ${primary.lastSeen}` : ''}`
})

const confirmed = computed(() => (props.target ? confirmedSubstitute(props.target.dish) : ''))
const replacementLabel = computed(() => {
  if (confirmed.value) return '已确认替餐'
  if (props.target?.dish.substituteSource === 'library') return '推荐替餐（待核对） · 动态替餐库'
  if (props.target?.dish.substituteSource === 'legacy') return '推荐替餐（待核对） · 旧替餐表'
  return '替餐待核对'
})

const MAX_INGREDIENT_HITS = 12
const ingredientIndex = shallowRef<IngredientIndex | null>(null)
const ingredientIndexPending = ref(false)
const activeIngredient = ref<string | null>(null)
const ingredientLookup = computed(() => {
  const lookup = new Map<string, IngredientRecord>()
  for (const [canonical, record] of Object.entries(ingredientIndex.value?.ingredients ?? {})) {
    lookup.set(canonical, record)
    for (const form of record.forms ?? []) lookup.set(form, record)
  }
  return lookup
})

function recordFor(ingredient: string): IngredientRecord | undefined {
  return ingredientLookup.value.get(ingredient)
}

const activeRecord = computed(() => (activeIngredient.value ? recordFor(activeIngredient.value) : undefined))
const activeDishCount = computed(() => new Set(activeRecord.value?.hits.map((hit) => hit.dish)).size)
const activeHits = computed(() => [...(activeRecord.value?.hits ?? [])]
  .sort((left, right) => right.date.localeCompare(left.date))
  .slice(0, MAX_INGREDIENT_HITS),
)

function toggleIngredient(ingredient: string): void {
  activeIngredient.value = activeIngredient.value === ingredient ? null : ingredient
}

watch(() => props.target, async (target) => {
  activeIngredient.value = null
  if (!target || ingredientIndex.value || ingredientIndexPending.value) return
  ingredientIndexPending.value = true
  try {
    ingredientIndex.value = await loadIngredientIndex()
  } finally {
    ingredientIndexPending.value = false
  }
}, { immediate: true })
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

      <div class="mt-3 grid gap-3 sm:grid-cols-2">
        <section class="trace-section">
          <h3>识别食材</h3>
          <ul v-if="target.dish.ingredients.length" class="mt-2 trace-ingredients">
            <li v-for="ingredient in target.dish.ingredients" :key="ingredient">
              <button
                v-if="recordFor(ingredient)"
                type="button"
                class="trace-ingredient is-action"
                :aria-expanded="activeIngredient === ingredient"
                @click="toggleIngredient(ingredient)"
              >
                {{ ingredient }} <span class="trace-muted">· {{ recordFor(ingredient)?.hits.length }} 次</span>
              </button>
              <span v-else class="trace-ingredient">{{ ingredient }}</span>
            </li>
          </ul>
          <p v-else class="mt-2 trace-muted">未登记食材。</p>
          <div v-if="activeRecord" class="trace-hits mt-2">
            <p><strong>{{ activeIngredient }}</strong>：全库 {{ activeRecord.hits.length }} 条记录，涉及 {{ activeDishCount }} 道不同菜品<span v-if="activeRecord.hits.length > MAX_INGREDIENT_HITS">，显示最近 {{ MAX_INGREDIENT_HITS }} 条</span>。</p>
            <ul class="mt-1">
              <li v-for="(hit, index) in activeHits" :key="index">
                {{ formatMonthDay(hit.date) }} · {{ hit.dish }}<span v-if="hit.form && hit.form !== activeIngredient">（{{ hit.form }}）</span>
              </li>
            </ul>
          </div>
          <p class="trace-muted mt-2">只显示已登记的食材。<span v-if="ingredientIndexPending" role="status">正在读取反查索引…</span><span v-else-if="!ingredientIndex">食材索引暂不可用。</span></p>
        </section>

        <section class="trace-section">
          <h3>菜品库</h3>
          <template v-if="target.knowledge">
            <p class="mt-2 font-semibold">全库共 {{ target.knowledge.occurrences.length }} 次出现</p>
            <p class="trace-muted mt-1">首次：{{ target.knowledge.firstSeen }}<br />最近：{{ target.knowledge.lastSeen }}</p>
            <p v-if="target.knowledge.aliases.length" class="trace-muted mt-1">别名：{{ target.knowledge.aliases.join('、') }}</p>
            <p v-if="variantNote" class="trace-hits mt-2">{{ variantNote }}<span v-if="primaryNote" class="mt-1 block">{{ primaryNote }}</span></p>
          </template>
          <p v-else class="trace-muted mt-2">这道菜尚未收录。</p>
        </section>
      </div>

      <section
        v-if="target.dish.riskAllergens.length"
        class="trace-section trace-replacement mt-3"
        :class="{ 'trace-replacement--confirmed': confirmed, 'trace-replacement--recommended': !confirmed && target.dish.recommendation.length }"
      >
        <h3>{{ replacementLabel }}</h3>
        <p class="mt-1">{{ confirmed || target.dish.recommendation.join('、') || '暂无匹配候选，请核对当日替餐。' }}</p>
        <p v-if="!confirmed && target.dish.recommendation.length" class="mt-1 text-xs">仅供核对，不是已确认的交接安排。</p>
        <p v-if="target.dish.substituteTags.length" class="mt-1 text-xs">{{ target.dish.substituteTags.join(' · ') }}</p>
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

      <p v-if="target.note" class="trace-muted mt-2">{{ target.note }}</p>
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
  gap: 3px;
  border-radius: 9px;
  padding: 3px 7px;
  background: var(--menu-surface);
  border: 1px solid var(--menu-line);
}
button.trace-ingredient.is-action { min-height: 44px; cursor: pointer; }
button.trace-ingredient.is-action:hover,
button.trace-ingredient.is-action[aria-expanded='true'] { border-color: var(--menu-forest); }
.trace-hits { border-radius: 8px; padding: 6px 8px; background: var(--menu-surface); font-size: .82rem; }
.trace-replacement { color: var(--menu-muted, #526256); }
.trace-replacement--recommended { background: #fff3c5; color: #795600; }
.trace-replacement--confirmed { background: #fae9ec; color: #a11c2c; }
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
</style>
