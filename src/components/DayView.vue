<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from 'vue'
import type { ImagePreview, MenuDay, MenuDish, MenuImage, MenuMeal } from '../types'
import MealCard from './MealCard.vue'

const props = defineProps<{
  day: MenuDay | null
  images: MenuImage[]
  editable?: boolean
  targetMeal?: string
}>()

const emit = defineEmits<{
  trace: [dish: MenuDish, meal: MenuMeal]
  edit: [dish: MenuDish, meal: MenuMeal]
  preview: [image: ImagePreview]
}>()

const titleId = useId()
const onlyRisk = defineModel<boolean>('onlyRisk', { required: true })
const allMealsButton = ref<HTMLButtonElement | null>(null)
const menu = ref<HTMLElement | null>(null)
const targetKey = computed(() => props.targetMeal
  ? props.day?.meals.find((meal) => meal.key === props.targetMeal || meal.mealPeriod === props.targetMeal)?.key
  : undefined)
const visibleMeals = computed(() => {
  const meals = props.day?.meals ?? []
  return onlyRisk.value ? meals.filter((meal) => meal.hasRisk) : meals
})

// Reveal on navigation, not when the same menu is recomputed after a save.
watch(targetKey, async (key) => {
  if (!key) return
  if (!visibleMeals.value.some((meal) => meal.key === key)) onlyRisk.value = false
  await nextTick()
  if (key !== targetKey.value) return
  const card = menu.value?.querySelector?.<HTMLElement>('[data-target-meal]')
  card?.focus({ preventScroll: true })
  card?.scrollIntoView?.({ block: 'nearest' })
}, { immediate: true })

function resetFilter(): void {
  onlyRisk.value = false
  allMealsButton.value?.focus()
}
</script>

<template>
  <section ref="menu" class="day-menu" :aria-labelledby="titleId">
    <template v-if="day">
      <div class="day-bar">
        <h2 :id="titleId">当天餐次</h2>
        <div class="day-actions">
          <div class="day-filters" role="group" aria-label="餐次筛选">
            <button
              ref="allMealsButton"
              type="button"
              class="menu-control"
              :aria-pressed="!onlyRisk"
              @click="onlyRisk = false"
            >
              全部
            </button>
            <button
              type="button"
              class="menu-control"
              :aria-pressed="onlyRisk"
              @click="onlyRisk = true"
            >
              仅需替餐
            </button>
          </div>
          <div v-if="images.length" class="day-images" role="group" aria-label="查看当天食谱图">
            <button
              v-for="(image, index) in images"
              :key="image.src"
              type="button"
              class="menu-control day-menu-image"
              :aria-label="`查看菜单${images.length > 1 ? ` ${index + 1}` : ''}：${image.alt}`"
              @click="emit('preview', image)"
            >
              <img :src="image.src" alt="" width="36" height="30" loading="lazy" decoding="async" />
              <span>查看菜单{{ images.length > 1 ? ` ${index + 1}` : '' }}</span>
            </button>
          </div>
          <p v-else class="day-image-unavailable">暂无当天食谱图</p>
        </div>
      </div>

      <p class="filter-note" role="status">
        <template v-if="onlyRisk">
          {{ visibleMeals.length ? `显示 ${visibleMeals.length} / ${day.meals.length} 个餐次（仅需替餐）` : '据当前记录，这天没有标记需要替餐的餐次。' }}
        </template>
      </p>
      <div v-if="visibleMeals.length" class="meal-cards">
        <MealCard
          v-for="meal in visibleMeals"
          :key="meal.key"
          :meal="meal"
          :editable="editable"
          :data-target-meal="meal.key === targetKey ? '' : undefined"
          :tabindex="meal.key === targetKey ? -1 : undefined"
          @trace="(dish, currentMeal) => emit('trace', dish, currentMeal)"
          @edit="(dish, currentMeal) => emit('edit', dish, currentMeal)"
        />
      </div>
      <div v-else class="day-empty">
        <button v-if="onlyRisk" type="button" class="menu-control" @click="resetFilter">
          查看全部餐次
        </button>
        <p v-else>当天没有登记餐次。</p>
      </div>
    </template>

    <div v-else class="day-empty unrecorded">
      <h2 :id="titleId">没有登记食谱</h2>
      <p>可以换一个日期，或回到周览查看。本日未登记不代表没有过敏风险。</p>
    </div>
  </section>
</template>

<style scoped>
.day-menu {
  min-width: 0;
  margin-top: 12px;
}

.day-bar,
.day-actions,
.day-images {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.day-bar {
  justify-content: space-between;
  gap: 8px 12px;
  margin-bottom: 9px;
}

.day-bar h2,
.day-empty h2 {
  font-size: 1.18rem;
  font-weight: 700;
  line-height: 1.3;
}

.day-filters {
  display: inline-flex;
  max-width: 100%;
  gap: 3px;
  border-radius: 14px;
  padding: 3px;
  background: var(--menu-sage, #e7eee3);
}

.day-filters .menu-control {
  background: transparent;
}

.day-filters .menu-control[aria-pressed='true'] {
  border-color: var(--menu-forest, #285941);
  background: var(--menu-forest, #285941);
  color: #fff;
}

.day-menu-image {
  gap: 7px;
  padding: 5px 9px;
  color: var(--menu-forest, #285941);
}

.day-menu-image img {
  width: 36px;
  height: 30px;
  border: 1px solid var(--menu-line, #dedfd3);
  border-radius: 5px;
  background: var(--menu-paper, #f8f6ef);
  object-fit: cover;
}

.day-image-unavailable { color: var(--menu-muted, #526256); font-size: .82rem; }

.filter-note,
.day-empty p {
  color: var(--menu-muted, #526256);
  font-size: 0.88rem;
}

.filter-note:not(:empty) {
  margin-bottom: 9px;
}

.meal-cards {
  display: grid;
  gap: 8px;
  align-items: start;
}

.day-empty {
  border: 1px solid var(--menu-line, #dedfd3);
  border-radius: 18px;
  padding: 14px 16px;
  background: var(--menu-surface, #fffefa);
}

.day-empty.unrecorded {
  padding-block: 22px;
}

.day-empty h2 + p {
  margin-top: 4px;
}

@media (min-width: 1024px) {
  .meal-cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
