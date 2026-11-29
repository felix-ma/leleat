<script setup lang="ts">
import type { ImagePreview } from '../types'
import ModalFrame from './ModalFrame.vue'

const props = defineProps<{ image: ImagePreview | null }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <ModalFrame :open="Boolean(props.image)" labelledby="menu-image-title" size="image" @close="emit('close')">
    <div v-if="image" class="grid gap-3">
      <div class="flex items-start justify-between gap-3">
        <h2 id="menu-image-title" class="self-center text-sm font-semibold">{{ image.alt }}</h2>
        <button class="menu-control shrink-0" type="button" autofocus @click="emit('close')">关闭</button>
      </div>
      <img :src="image.src" :alt="image.alt" class="menu-image" />
    </div>
  </ModalFrame>
</template>

<style scoped>
.menu-image {
  width: auto;
  max-width: 100%;
  max-height: 88vh;
  max-height: 88dvh;
  margin-inline: auto;
  border-radius: 8px;
  object-fit: contain;
}
</style>
