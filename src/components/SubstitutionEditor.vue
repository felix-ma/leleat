<script setup lang="ts">
import { computed, nextTick, onBeforeMount, onUnmounted, ref, shallowRef, useId, watch } from 'vue'
import type { MenuDish, MenuMeal } from '../types'
import { confirmedSubstitute } from '../utils/menu'
import type { Candidate, Selection } from '../utils/substitutions'
import ModalFrame from './ModalFrame.vue'

type ApplyPayload = { selection: Selection | null; custom?: Candidate; remember?: boolean; restore?: boolean }

const props = defineProps<{
  dish: MenuDish
  meal: MenuMeal
  candidates: Candidate[]
  recommendedIds: string[]
  saving: boolean
  error: string
  hasOverride: boolean
}>()
const emit = defineEmits<{ close: []; apply: [payload: ApplyPayload] }>()

const titleId = useId()
const searchId = useId()
const groupName = useId()
const mode = ref<'search' | 'custom'>('search')
const query = ref('')
const selectedId = ref('')
const name = ref('')
const ingredientsText = ref('')
const method = ref('')
const tagsText = ref('')
const remember = ref(false)
const lastAction = shallowRef<ApplyPayload | null>(null)
const searchInput = ref<HTMLInputElement | null>(null)
const nameInput = ref<HTMLInputElement | null>(null)
let opener: HTMLElement | null = null

onBeforeMount(() => {
  if (document.activeElement instanceof HTMLElement) opener = document.activeElement
})
onUnmounted(() => {
  void nextTick(() => {
    if (opener?.isConnected && document.activeElement === document.body) opener.focus({ preventScroll: true })
  })
})

const normalize = (text: string): string => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]/gu, '')
const list = (text: string): string[] => [...new Set(text.split(/[、，,；;\n]+/).map((value) => value.trim()).filter(Boolean))]
const targets = computed(() => [...new Set(props.dish.riskAllergens)])
const targetLabel = computed(() => props.dish.allergenNames.join('、') || targets.value.join('、'))
const mealRows = computed(() => props.meal.dishes.map((dish) => ({
  dish,
  editing: dish === props.dish || (Boolean(dish.occurrenceId) && dish.occurrenceId === props.dish.occurrenceId),
  replacement: confirmedSubstitute(dish),
})))
const recommendedRank = computed(() => new Map(props.recommendedIds.map((id, index) => [id, index])))
const filtered = computed(() => {
  const needles = query.value.trim().split(/\s+/).map(normalize).filter(Boolean)
  return props.candidates.filter((candidate) => {
    const terms = [candidate.name, ...candidate.ingredients, ...candidate.tags].map(normalize)
    return needles.every((needle) => terms.some((term) => term.includes(needle)))
  }).sort((a, b) => (recommendedRank.value.get(a.id) ?? Infinity) - (recommendedRank.value.get(b.id) ?? Infinity))
})
const selected = computed(() => props.candidates.find((candidate) => candidate.id === selectedId.value))
const customIngredients = computed(() => list(ingredientsText.value))
const activeName = computed(() => mode.value === 'custom' ? name.value.trim() : selected.value?.name ?? '')
const hasChoice = computed(() => Boolean(activeName.value))

watch([mode, selectedId, name, ingredientsText, method, tagsText, remember], () => {
  lastAction.value = null
}, { flush: 'sync' })

async function switchMode(value: 'search' | 'custom'): Promise<void> {
  if (props.saving || mode.value === value) return
  mode.value = value
  await nextTick()
  if (value === 'search') searchInput.value?.focus()
  else nameInput.value?.focus()
}

function submit(payload: ApplyPayload): void {
  if (props.saving) return
  lastAction.value = payload
  emit('apply', payload)
}

function applyChoice(): void {
  if (props.saving || !hasChoice.value) return
  if (mode.value === 'search') {
    if (selected.value) submit({ selection: { candidate: selected.value, confirmed: true }, remember: remember.value })
    return
  }
  const custom: Candidate = {
    id: `custom-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`,
    name: activeName.value,
    ingredients: customIngredients.value,
    method: method.value.trim(),
    tags: list(tagsText.value),
    replaces: [],
  }
  submit({ selection: { candidate: custom, confirmed: true }, custom, remember: remember.value })
}

function retry(): void {
  if (lastAction.value) submit(lastAction.value)
}

function close(): void {
  if (!props.saving) emit('close')
}
</script>

<template>
  <ModalFrame open :labelledby="titleId" @close="close">
    <div class="substitution-editor">
      <header class="editor-header">
        <div>
          <h2 :id="titleId">{{ meal.mealLabel }} · 选择替餐</h2>
          <p class="muted">只修改这次的替餐，不改幼儿园原菜单。</p>
        </div>
        <button type="button" class="menu-control" :aria-disabled="saving" autofocus @click="close">关闭</button>
      </header>

      <section class="editor-source meal-overview">
        <h3>{{ hasChoice ? '替换后的本餐菜单（未保存）' : '本餐菜单' }}</h3>
        <ul class="meal-dishes" role="list">
          <li v-for="({ dish: item, editing, replacement }, index) in mealRows" :key="item.occurrenceId || index" :class="{ 'editing-dish': editing }">
            <span>{{ item.name }}</span>
            <template v-if="editing && hasChoice"> → <strong>{{ activeName }}</strong></template>
            <template v-else-if="replacement"> → <strong>{{ replacement }}</strong></template>
            <span v-else-if="item.personalSelection === null" class="muted"> · 已清除替餐</span>
            <span v-if="editing" class="editing-label"> · 正在编辑</span>
          </li>
        </ul>
        <p class="muted">原菜食材：{{ dish.ingredients.join('、') || '未登记' }}</p>
        <p class="muted">目标过敏原：{{ targetLabel || '未标记（不代表没有风险）' }}</p>
      </section>

      <form class="editor-form" @submit.prevent="applyChoice">
        <fieldset class="editor-fields" :disabled="saving">
          <div class="editor-modes" role="group" aria-label="挑选方式">
            <button type="button" class="menu-control" :aria-pressed="mode === 'search'" @click="switchMode('search')">查找已有菜</button>
            <button type="button" class="menu-control" :aria-pressed="mode === 'custom'" @click="switchMode('custom')">添加自定义</button>
          </div>

          <template v-if="mode === 'search'">
            <label :for="searchId">搜索菜名、食材或标签</label>
            <input :id="searchId" ref="searchInput" v-model="query" type="search" autocomplete="off" />
            <p v-if="!filtered.length" class="muted" role="status">没有匹配的菜，可以换个关键词或添加自定义菜。</p>
            <fieldset v-else class="candidate-field">
              <legend>候选菜品</legend>
              <div class="candidate-list">
                <label v-for="candidate in filtered" :key="candidate.id" class="candidate-row">
                  <input v-model="selectedId" type="radio" :name="groupName" :value="candidate.id" />
                  <span>
                    <strong>{{ candidate.name }}</strong>
                    <span v-if="recommendedRank.has(candidate.id)" class="recommended-label">优先推荐</span>
                    <small>食材：{{ candidate.ingredients.join('、') || '未登记' }}</small>
                    <small v-if="candidate.tags.length">标签：{{ candidate.tags.join('、') }}</small>
                  </span>
                </label>
              </div>
            </fieldset>
            <div v-if="selected" class="editor-source">
              <p class="muted">食材：{{ selected.ingredients.join('、') || '未登记' }}</p>
              <p class="muted">在家做法：{{ selected.method || '未登记' }}</p>
            </div>
          </template>

          <template v-else>
            <label>菜名<input ref="nameInput" v-model="name" type="text" autocomplete="off" required /></label>
            <details class="editor-details">
              <summary>补充食材、做法或标签（选填）</summary>
              <label>食材<textarea v-model="ingredientsText" rows="2" placeholder="填具体原料（含调味料），用顿号、逗号或换行分隔" /></label>
              <label>在家做法<textarea v-model="method" rows="2" placeholder="写下备料、烹饪和复热方法" /></label>
              <label>标签<input v-model="tagsText" type="text" placeholder="例如：主食、蛋白质、蔬菜" /></label>
            </details>
            <p class="muted">新增菜品对所有访客可见，请勿填写姓名等个人信息。</p>
          </template>

          <label v-if="hasChoice" class="editor-check"><input v-model="remember" type="checkbox" /> 下次遇到这道原菜时优先推荐</label>
          <p class="muted">食材、做法和标签仅供参考，不代表过敏安全；请核对实际配料和制作过程。</p>
        </fieldset>

        <div class="editor-footer">
          <div v-if="error" class="save-error">
            <p role="alert">保存失败：{{ error }}</p>
            <button v-if="lastAction" type="button" class="menu-control" :aria-disabled="saving" @click="retry">重试上次操作</button>
          </div>
          <p v-if="saving" class="muted" role="status">正在保存替餐…</p>
          <div class="editor-actions">
            <button v-if="mode === 'search'" type="button" class="menu-control primary" :aria-disabled="saving || !hasChoice" @click="applyChoice">用这道菜</button>
            <button v-else type="submit" class="menu-control primary" :aria-disabled="saving || !hasChoice">添加并使用</button>
            <button v-if="hasOverride || dish.substitute" type="button" class="menu-control" :aria-disabled="saving" @click="submit({ selection: null })">清除替餐</button>
            <button v-if="hasOverride" type="button" class="menu-control" :aria-disabled="saving" @click="submit({ selection: null, restore: true })">恢复默认</button>
          </div>
        </div>
      </form>
    </div>
  </ModalFrame>
</template>

<style scoped>
.substitution-editor { min-width: 0; overflow-wrap: anywhere; }
.editor-header, .editor-actions, .editor-modes {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  flex-wrap: wrap;
}
.editor-header { justify-content: space-between; }
.editor-header h2 { font-weight: 700; font-size: 1.24rem; }
.muted { color: var(--menu-muted, #526256); font-size: .88rem; }
.editor-source, .save-error {
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--menu-paper, #f8f6ef);
}
.editor-header + .editor-source { margin-block: 12px; }
.meal-overview h3 { font-weight: 700; }
.meal-dishes { margin-block: 4px 8px; }
.meal-dishes li { padding: 2px 6px; }
.editing-dish { border-radius: 6px; background: var(--menu-sage, #e7eee3); }
.editing-label { color: var(--menu-forest, #285941); font-size: .8rem; }
.editor-details summary { cursor: pointer; }
.editor-details label { margin-top: 8px; }
.editor-form, .editor-fields { display: grid; gap: 8px; min-width: 0; }
.editor-fields label:not(.candidate-row, .editor-check) { display: grid; gap: 4px; }
.editor-fields input:not([type='checkbox'], [type='radio']), .editor-fields textarea {
  display: block;
  width: 100%;
  min-height: 44px;
  padding: 7px 9px;
  border: 1px solid var(--menu-line, #dedfd3);
  border-radius: 8px;
  color: inherit;
  background: var(--menu-surface, #fffefa);
}
.editor-fields textarea { resize: vertical; }
.candidate-field { min-width: 0; }
.candidate-field legend { margin-bottom: 4px; }
.candidate-list {
  max-height: 11rem;
  overflow: auto;
  border: 1px solid var(--menu-line, #dedfd3);
  border-radius: 8px;
}
.candidate-row, .editor-check { display: flex; align-items: flex-start; gap: 8px; }
.candidate-row { padding: 7px 9px; min-height: 44px; cursor: pointer; }
.candidate-row + .candidate-row { border-top: 1px solid var(--menu-line, #dedfd3); }
.candidate-row:has(:checked) { background: var(--menu-sage, #e7eee3); }
.candidate-row small { display: block; color: var(--menu-muted, #526256); }
.candidate-row input, .editor-check input { flex: none; margin-top: .3em; accent-color: var(--menu-forest, #285941); }
.recommended-label { margin-inline-start: 6px; font-size: .78rem; color: var(--menu-amber, #694416); }
.editor-footer { display: grid; gap: 8px; }
.save-error { background: var(--menu-rose-bg, #f8e9ed); color: var(--menu-rose, #852d48); }
.save-error button { margin-top: 5px; }
.menu-control { min-height: 44px; }
.menu-control.primary, .editor-modes [aria-pressed='true'] {
  border-color: var(--menu-forest, #285941);
  background: var(--menu-forest, #285941);
  color: #fff;
}
.menu-control[aria-disabled='true'] { opacity: .6; cursor: not-allowed; }
</style>
