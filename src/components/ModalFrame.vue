<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  open: boolean
  labelledby: string
  size?: 'normal' | 'wide' | 'image'
}>(), { size: 'normal' })

const emit = defineEmits<{ close: [] }>()
const dialog = ref<HTMLDialogElement | null>(null)
let pressedBackdrop = false

function syncDialog(): void {
  const element = dialog.value
  if (!element) return
  if (props.open && !element.open) {
    pressedBackdrop = false
    element.showModal()
    element.scrollTop = 0
  } else if (!props.open && element.open) {
    element.close()
  }
}

function isBackdrop(event: MouseEvent): boolean {
  const element = dialog.value
  if (!element || event.target !== element) return false
  const { top, right, bottom, left } = element.getBoundingClientRect()
  return event.clientX < left || event.clientX >= right || event.clientY < top || event.clientY >= bottom
}

function onPointerDown(event: PointerEvent): void {
  pressedBackdrop = isBackdrop(event)
}

function onBackdropClick(event: MouseEvent): void {
  if (pressedBackdrop && isBackdrop(event)) emit('close')
  pressedBackdrop = false
}

watch(() => props.open, syncDialog, { flush: 'post' })
onMounted(syncDialog)
onBeforeUnmount(() => dialog.value?.close())
</script>

<template>
  <Teleport to="body">
    <dialog
      ref="dialog"
      class="screen-only menu-dialog"
      :class="`menu-dialog--${size}`"
      :aria-labelledby="labelledby"
      @pointerdown="onPointerDown"
      @click.self="onBackdropClick"
      @cancel.prevent="emit('close')"
    >
      <div v-if="open" class="menu-dialog-panel"><slot /></div>
    </dialog>
  </Teleport>
</template>

<style scoped>
.menu-dialog {
  --dialog-width: 38rem;
  box-sizing: border-box;
  width: min(var(--dialog-width), calc(100% - 24px));
  max-width: 100%;
  max-height: calc(100vh - 24px);
  max-height: calc(100dvh - 24px);
  margin: auto;
  padding: 0;
  border: 1px solid var(--menu-line);
  border-radius: 20px;
  background: var(--menu-surface);
  color: var(--menu-ink);
  box-shadow: 0 16px 52px #162d2544;
  overflow: auto;
  overscroll-behavior: contain;
}

.menu-dialog--wide { --dialog-width: 48rem; }
.menu-dialog--image { --dialog-width: 72rem; }
.menu-dialog::backdrop { background: #1c2d23aa; }
.menu-dialog-panel { padding: clamp(14px, 4vw, 24px); }
.menu-dialog--image .menu-dialog-panel { padding: clamp(8px, 2vw, 14px); }

@media (max-width: 600px) {
  .menu-dialog:not(.menu-dialog--image) {
    width: 100%;
    max-height: min(88vh, 740px);
    max-height: min(88dvh, 740px);
    margin: auto auto 0;
    border-radius: 20px 20px 0 0;
  }

  .menu-dialog:not(.menu-dialog--image) .menu-dialog-panel {
    padding-bottom: calc(16px + env(safe-area-inset-bottom, 0px));
  }
}
</style>
