<script setup lang="ts">
import type { ImagePreview } from '../types'
import ModalFrame from './ModalFrame.vue'

const props = defineProps<{ image: ImagePreview | null }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <ModalFrame :open="Boolean(props.image)" labelledby="menu-image-title" size="image" @close="emit('close')">
    <figure v-if="image" class="grid gap-3">
      <div class="flex items-start justify-between gap-3">
        <figcaption id="menu-image-title" class="self-center text-sm font-semibold">{{ image.alt }}</figcaption>
        <button class="menu-control shrink-0" type="button" autofocus @click="emit('close')">关闭</button>
      </div>
      <img :src="image.src" :alt="image.alt" class="mx-auto max-h-[72vh] max-w-full rounded-lg object-contain" />
    </figure>
  </ModalFrame>
</template>
