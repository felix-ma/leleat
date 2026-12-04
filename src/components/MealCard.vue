<script setup lang="ts">
import { computed, ref, useId } from 'vue'
import { MEAL_TIMES, type MenuDish, type MenuMeal } from '../types'
import { confirmedSubstitute } from '../utils/menu'
import { shareMealAudit } from '../utils/shareMeal'

const props = defineProps<{
  meal: MenuMeal
  editable?: boolean
}>()

const emit = defineEmits<{
  trace: [dish: MenuDish, meal: MenuMeal]
  edit: [dish: MenuDish, meal: MenuMeal]
}>()

const titleId = useId()
const shareStatus = ref('')
let shareStatusTimer: ReturnType<typeof setTimeout> | undefined

async function shareMeal(): Promise<void> {
  const outcome = await shareMealAudit(props.meal)
  if (outcome === 'cancelled') return
  shareStatus.value = outcome === 'shared'
    ? '已打开分享'
    : outcome === 'copied'
      ? '已复制这一餐的审计信息'
      : '分享失败，请手动长按复制'
  if (shareStatusTimer) clearTimeout(shareStatusTimer)
  shareStatusTimer = setTimeout(() => { shareStatus.value = '' }, 2600)
}

const dishRows = computed(() =>
  props.meal.dishes.map((dish) => {
    const confirmed = confirmedSubstitute(dish)
    return {
      dish,
      hasRisk: dish.riskAllergens.length > 0,
      confirmed,
      candidates: confirmed || dish.personalSelection === null ? '' : dish.recommendation.join('、'),
      ingredients: dish.personalSelection?.candidate.ingredients ?? [],
      tags: dish.personalSelection?.candidate.tags ?? dish.substituteTags,
      method: dish.personalSelection?.candidate.method ?? dish.substituteMethod,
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
      <div class="meal-header-actions">
        <span v-if="meal.hasRisk" class="meal-status risk">需替餐 {{ meal.riskDishCount }} 道</span>
        <span v-else-if="meal.dishes.length" class="meal-status">未标记风险</span>
        <button
          type="button"
          class="menu-control meal-share"
          :aria-label="`分享这一餐的审计信息：${meal.mealLabel}`"
          @click="shareMeal"
        >
          分享
        </button>
      </div>
    </header>
    <p v-if="shareStatus" class="meal-meta meal-share-status" role="status">{{ shareStatus }}</p>

    <div
      v-for="({ dish, hasRisk, confirmed, candidates, ingredients, tags, method }, index) in dishRows"
      :key="dish.occurrenceId || `${dish.name}-${index}`"
      class="dish-row"
      :class="{ 'dish-row-editable': editable }"
    >
      <div class="dish-meta">
        <h4 class="dish-title" :class="{ 'has-risk': hasRisk }">{{ dish.name }}</h4>
        <p v-if="dish.allergenNames.length" class="dish-allergens">含 {{ dish.allergenNames.join('、') }}</p>
        <p v-else-if="hasRisk" class="dish-allergens">过敏风险待核对</p>

        <div v-if="hasRisk || dish.personalSelection !== undefined" class="substitute" :class="{ confirmed, recommended: candidates }">
          <template v-if="confirmed || candidates">
            <p class="substitute-title">
              <span class="sr-only">{{ confirmed ? '已选替餐：' : '推荐替餐，待核对：' }}</span>替 {{ confirmed || candidates }}
            </p>
            <p v-if="ingredients.length" class="meal-meta">替餐食材：{{ ingredients.join('、') }}</p>
            <p v-if="tags.length" class="meal-meta">{{ tags.join(' · ') }}</p>
            <p v-if="method" class="substitute-method meal-meta"><strong>在家做法：</strong>{{ method }}</p>
          </template>
          <p v-else>{{ dish.personalSelection === null ? '未安排替餐' : '暂无推荐，请核对' }}</p>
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
.dish-title {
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

.meal-header-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.meal-share {
  min-height: 32px;
  padding: 3px 10px;
  font-size: 0.82rem;
}

.meal-share-status {
  margin-top: 4px;
  color: var(--menu-forest, #2f6b4f);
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

.dish-title.has-risk,
.dish-allergens {
  color: var(--menu-rose, #852d48);
}

.dish-allergens {
  font-size: 0.86rem;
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
