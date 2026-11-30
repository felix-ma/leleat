<script setup lang="ts">
import { computed, useId } from 'vue'
import { MEAL_TIMES, type MenuDish, type MenuMeal } from '../types'
import { confirmedSubstitute } from '../utils/menu'
import RiskBadge from './RiskBadge.vue'

const props = defineProps<{
  meal: MenuMeal
  editable?: boolean
}>()

const emit = defineEmits<{
  trace: [dish: MenuDish, meal: MenuMeal]
  edit: [dish: MenuDish, meal: MenuMeal]
}>()

const titleId = useId()
const dishRows = computed(() =>
  props.meal.dishes.map((dish) => {
    const confirmed = confirmedSubstitute(dish)
    return {
      dish,
      hasRisk: dish.riskAllergens.length > 0,
      confirmed,
      candidates: confirmed ? '' : dish.recommendation.join('、'),
      candidateSource:
        dish.substituteSource === 'legacy' ? '旧替餐表' :
        dish.substituteSource === 'library' ? '动态替餐库' : '',
    }
  }),
)
</script>

<template>
  <article class="meal-card" :aria-labelledby="titleId">
    <header class="meal-header">
      <div>
        <h3 :id="titleId">{{ meal.mealLabel }}</h3>
        <p class="meal-meta">
          <time :datetime="MEAL_TIMES[meal.mealPeriod]">{{ MEAL_TIMES[meal.mealPeriod] }}</time>
          · {{ meal.dishes.length }} 道
        </p>
      </div>
      <span v-if="meal.hasRisk" class="meal-status risk">需替餐 {{ meal.riskDishCount }} 道</span>
      <span v-else-if="meal.dishes.length" class="meal-status">未标记风险</span>
    </header>

    <div
      v-for="({ dish, hasRisk, confirmed, candidates, candidateSource }, index) in dishRows"
      :key="dish.occurrenceId || `${dish.name}-${index}`"
      class="dish-row"
      :class="{ 'dish-row-editable': editable }"
    >
      <div class="dish-meta">
        <div class="dish-title">
          <h4>{{ dish.name }}</h4>
          <RiskBadge v-if="hasRisk" :allergen-names="dish.allergenNames" :has-risk="hasRisk" compact />
        </div>
        <p class="meal-meta">原菜食材：{{ dish.ingredients.join('、') || '未登记' }}</p>

        <div v-if="dish.personalSelection !== undefined" class="substitute" :class="{ confirmed, recommended: dish.personalSelection && !confirmed }">
          <p class="substitute-title">
            {{ confirmed ? '已确认替餐' : dish.personalSelection ? '替餐待核对' : '已清除本次替餐' }}
            <span class="meal-meta"> · 手动选择</span>
          </p>
          <template v-if="dish.personalSelection">
            <p>{{ dish.personalSelection.candidate.name }}</p>
            <p v-if="!confirmed" class="meal-meta">不用于交接或导出。</p>
            <p class="meal-meta">替餐食材：{{ dish.personalSelection.candidate.ingredients.join('、') || '未登记' }}</p>
            <p v-if="dish.personalSelection.candidate.tags.length" class="meal-meta">{{ dish.personalSelection.candidate.tags.join(' · ') }}</p>
            <p v-if="dish.personalSelection.candidate.method" class="substitute-method meal-meta">
              <strong>{{ confirmed ? '在家做法' : '候选做法（待核对）' }}：</strong>{{ dish.personalSelection.candidate.method }}
            </p>
          </template>
        </div>
        <div v-else-if="hasRisk" class="substitute" :class="{ confirmed, recommended: candidates }">
          <p class="substitute-title">
            {{ confirmed ? '已确认替餐' : candidates ? '推荐替餐（待核对）' : '替餐待确认' }}
            <span v-if="confirmed || candidateSource" class="meal-meta">
              · {{ confirmed ? '菜品专属记录' : candidateSource }}
            </span>
          </p>
          <p v-if="confirmed">{{ confirmed }}</p>
          <template v-else-if="candidates">
            <p>候选：{{ candidates }}</p>
            <p class="meal-meta">仅供核对，不用于交接。</p>
          </template>
          <p v-else>暂无候选，请与幼儿园核对。</p>
          <p v-if="dish.substituteTags.length" class="meal-meta">
            {{ dish.substituteTags.join(' · ') }}
          </p>
          <p v-if="dish.substituteMethod" class="substitute-method meal-meta">
            <strong>{{ confirmed ? '在家做法' : '候选做法（待核对）' }}：</strong>{{ dish.substituteMethod }}
          </p>
        </div>
      </div>

      <div class="dish-actions">
        <button
          v-if="editable"
          type="button"
          class="menu-control dish-edit"
          aria-haspopup="dialog"
          :aria-label="`${confirmed || dish.personalSelection ? '更换替餐' : '选择替餐'}：${dish.name}`"
          :disabled="!dish.occurrenceId"
          @click="emit('edit', dish, meal)"
        >
          {{ !dish.occurrenceId ? '暂不能编辑' : confirmed || dish.personalSelection ? '更换替餐' : '选替餐' }}
        </button>
        <button
          type="button"
          class="menu-control"
          :aria-label="`溯源：${dish.name}的食材与来源`"
          @click="emit('trace', dish, meal)"
        >
          溯源
        </button>
      </div>
    </div>
    <p v-if="!meal.dishes.length" class="meal-meta">该餐次没有登记菜品。</p>

    <div v-if="meal.audit.length" class="meal-audit">
      <p><strong>搭配提示</strong> · 仅供核对</p>
      <ul>
        <li v-for="(item, index) in meal.audit" :key="index">{{ item }}</li>
      </ul>
    </div>
    <p v-if="meal.notes.length" class="meal-meta">{{ meal.notes.join(' · ') }}</p>
  </article>
</template>

<style scoped>
.meal-card {
  min-width: 0;
  padding: 13px 15px;
  border: 1px solid var(--menu-line, #dedfd3);
  border-radius: 18px;
  background: var(--menu-surface, #fffefa);
  overflow-wrap: anywhere;
}

.meal-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 5px 12px;
  border-bottom: 1px solid var(--menu-line, #dedfd3);
  padding-bottom: 8px;
}

.meal-header h3,
.dish-title h4 {
  font-size: 1.04rem;
  font-weight: 700;
}

.meal-meta {
  color: var(--menu-muted, #526256);
  font-size: 0.86rem;
}

.meal-meta time {
  font-variant-numeric: tabular-nums;
}

.meal-status {
  padding: 3px 8px;
  border-radius: 999px;
  background: #f0f0e9;
  color: var(--menu-muted, #526256);
  font-size: 0.82rem;
  font-weight: 700;
}

.meal-status.risk {
  background: var(--menu-rose-bg, #f8e9ed);
  color: var(--menu-rose, #852d48);
}

.dish-row {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 12px;
  padding-block: 10px;
}

.dish-row + .dish-row {
  border-top: 1px solid var(--menu-line, #dedfd3);
}

.dish-meta {
  min-width: 0;
}

.dish-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
}

.dish-actions {
  display: flex;
  flex: 0 0 auto;
  flex-wrap: wrap;
  gap: 4px;
}

.dish-edit {
  color: var(--menu-forest, #285941);
}

@media (max-width: 520px) {
  .dish-row-editable { flex-direction: column; gap: 6px; }
  .dish-row-editable .dish-actions .menu-control { min-height: 44px; }
}

.substitute,
.meal-audit {
  margin-top: 6px;
  padding: 7px 9px;
  border-radius: 10px;
  background: var(--menu-amber-bg, #f8efd9);
  color: var(--menu-amber, #694416);
  font-size: 0.88rem;
}

.substitute {
  background: #f0f0e9;
  color: var(--menu-muted, #526256);
}

.substitute.recommended {
  background: #fff3c5;
  color: #795600;
}

.substitute.confirmed {
  background: #fae9ec;
  color: #a11c2c;
}

.substitute-title {
  font-weight: 700;
}

.substitute-title .meal-meta {
  font-weight: 500;
}

.substitute-method {
  margin-top: 4px;
}

.meal-audit ul {
  margin-top: 2px;
  padding-inline-start: 1.2em;
  list-style: disc;
}

.meal-card > .meal-meta {
  margin-top: 6px;
}
</style>
