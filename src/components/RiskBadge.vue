<script setup lang="ts">
withDefaults(
  defineProps<{
    allergenNames: string[]
    hasRisk?: boolean
    compact?: boolean
  }>(),
  { compact: false },
)
</script>

<template>
  <template v-if="allergenNames.length">
    <span
      v-for="name in allergenNames"
      :key="name"
      class="risk-badge marked"
      :class="{ compact }"
    >
      风险标记：{{ name }}
    </span>
  </template>
  <span v-else class="risk-badge" :class="{ marked: hasRisk, compact }">
    {{ hasRisk ? '需替餐' : '未标记风险' }}
  </span>
</template>

<style scoped>
.risk-badge {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 3px 8px;
  background: #f0f0e9;
  color: var(--menu-muted, #526256);
  font-size: 0.84rem;
  font-weight: 700;
  line-height: 1.4;
}

.risk-badge.marked {
  background: var(--menu-rose-bg, #f8e9ed);
  color: var(--menu-rose, #852d48);
}

.risk-badge.compact {
  padding: 2px 7px;
  font-size: 0.78rem;
}
</style>
