<script setup lang="ts">
import { computed, nextTick, onBeforeMount, onUnmounted, ref, shallowRef, useId, watch } from 'vue'
import type { Allergen, MenuDish } from '../types'
import { candidateCanConfirm } from '../utils/substitutions'
import type { Candidate, Selection } from '../utils/substitutions'
import ModalFrame from './ModalFrame.vue'

type ApplyPayload = { selection: Selection | null; custom?: Candidate; remember?: boolean; restore?: boolean }

const props = defineProps<{
  dish: MenuDish
  candidates: Candidate[]
  recommendedIds: string[]
  saving: boolean
  error: string
  hasOverride: boolean
  allergens?: Allergen[]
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
const reviewed = ref(false)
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
const activeIngredients = computed(() => mode.value === 'custom' ? customIngredients.value : selected.value?.ingredients ?? [])
const activeName = computed(() => mode.value === 'custom' ? name.value.trim() : selected.value?.name ?? '')
const activeMethod = computed(() => mode.value === 'custom' ? method.value.trim() : selected.value?.method ?? '')
const namedIngredients = computed(() => activeIngredients.value.length > 0 &&
  activeIngredients.value.every((item) => /\p{L}/u.test(item) &&
    !/(未知|不明|未登记|未填写|未标明|未注明|未确认|待确认|待核|不详|unknown|^无$|^暂无$|^其他$|^适量$|^若干$)/iu.test(normalize(item))))
const reviewCandidate = computed<Candidate | undefined>(() => mode.value === 'search' ? selected.value : {
  id: '', name: activeName.value, ingredients: activeIngredients.value, method: activeMethod.value,
  tags: list(tagsText.value), replaces: targets.value,
})
const pendingReason = computed(() => {
  if (!namedIngredients.value) return '食材未登记完整或不明确。'
  if (targets.value.some((id) => !props.allergens?.some((allergen) => allergen.id === id))) return '部分目标过敏原缺少核对资料。'
  if (mode.value === 'search' && !targets.value.every((id) => selected.value?.replaces.includes(id))) return '该菜的记录未覆盖本次全部目标过敏原。'
  if (!reviewCandidate.value || !candidateCanConfirm(reviewCandidate.value, props.dish, props.allergens ?? [])) return '菜名或食材可能与本次目标过敏原冲突。'
  if (mode.value === 'custom' && !activeMethod.value) return '请填写做法再确认。'
  return ''
})
const confirmed = computed(() => Boolean(activeName.value && !pendingReason.value && reviewed.value))
const hasChoice = computed(() => Boolean(activeName.value))

watch([mode, selectedId, name, ingredientsText, method, tagsText], () => {
  reviewed.value = false
  lastAction.value = null
}, { flush: 'sync' })
watch([reviewed, remember], () => { lastAction.value = null }, { flush: 'sync' })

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
    if (selected.value) submit({ selection: { candidate: selected.value, confirmed: confirmed.value }, remember: confirmed.value && remember.value })
    return
  }
  const custom: Candidate = {
    id: `custom-${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`}`,
    name: activeName.value,
    ingredients: customIngredients.value,
    method: activeMethod.value,
    tags: list(tagsText.value),
    replaces: confirmed.value ? [...targets.value] : [],
  }
  submit({ selection: { candidate: custom, confirmed: confirmed.value }, custom, remember: confirmed.value && remember.value })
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
          <h2 :id="titleId">选择替餐</h2>
          <p class="muted">只修改这次的替餐，不改幼儿园原菜单。</p>
        </div>
        <button type="button" class="menu-control" :aria-disabled="saving" autofocus @click="close">关闭</button>
      </header>

      <div class="editor-source">
        <p><strong>原菜：</strong>{{ dish.name }}</p>
        <p class="muted">原菜食材：{{ dish.ingredients.join('、') || '未登记' }}</p>
        <p class="muted">当前替餐：{{ dish.personalSelection === null ? '已清除' : dish.personalSelection?.candidate.name || dish.substitute || '未选择' }}</p>
        <p class="muted">目标过敏原：{{ targetLabel || '未标记（不代表没有风险）' }}</p>
      </div>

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
                    <span v-if="recommendedRank.has(candidate.id)" class="recommended-label">推荐 · 待核对</span>
                    <small>食材：{{ candidate.ingredients.join('、') || '未登记' }}</small>
                    <small v-if="candidate.tags.length">标签：{{ candidate.tags.join('、') }}</small>
                  </span>
                </label>
              </div>
            </fieldset>
            <div v-if="selected" class="editor-source">
              <p><strong>已选：</strong>{{ selected.name }}</p>
              <p class="muted">食材：{{ selected.ingredients.join('、') || '未登记' }}</p>
              <p class="muted">在家做法：{{ selected.method || '未登记' }}</p>
            </div>
          </template>

          <template v-else>
            <label>菜名<input ref="nameInput" v-model="name" type="text" autocomplete="off" required /></label>
            <label>食材<textarea v-model="ingredientsText" rows="2" placeholder="填具体原料（含调味料），用顿号、逗号或换行分隔" /></label>
            <label>在家做法<textarea v-model="method" rows="2" placeholder="写下备料、烹饪和复热方法" /></label>
            <label>标签<input v-model="tagsText" type="text" placeholder="例如：主食、蛋白质、蔬菜" /></label>
            <p class="muted">新增菜品对所有访客可见，请勿填写姓名等个人信息。</p>
          </template>

          <div v-if="hasChoice" class="editor-review">
            <label v-if="!pendingReason" class="editor-check">
              <input v-model="reviewed" type="checkbox" />
              <span>我已核对全部食材和制作过程<span v-if="targetLabel">，确认可避开本次目标过敏原：<strong>{{ targetLabel }}</strong></span>。</span>
            </label>
            <p v-if="!confirmed" class="pending">{{ pendingReason || '尚未确认全部目标过敏原。' }}保存为待核对，不用于交接或导出。</p>
            <p v-else class="muted">将保存为已确认替餐。</p>
            <label v-if="confirmed" class="editor-check"><input v-model="remember" type="checkbox" /> 下次遇到这道原菜时优先推荐</label>
          </div>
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
.editor-source, .editor-review, .save-error {
  padding: 9px 11px;
  border-radius: 10px;
  background: var(--menu-paper, #f8f6ef);
}
.editor-header + .editor-source { margin-block: 12px; }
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
.pending { color: var(--menu-amber, #694416); font-size: .88rem; }
.editor-check + .pending { margin-top: 6px; }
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
