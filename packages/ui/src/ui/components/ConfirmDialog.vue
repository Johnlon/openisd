<script setup lang="ts">
import {computed, nextTick, watch} from 'vue';
import type {ConfirmDialogState} from '../../logic/confirmPort.js';
import {useModalClose} from '../../logic/modalClose.js';

interface Props {
  state: ConfirmDialogState;
}

const props = defineProps<Props>();

const currentRequest = computed(() => props.state.current.value?.request);

/** Esc or a click outside: counts as Cancel unless the request wants a button press. */
function dismiss(): void {
  if (currentRequest.value?.dismissal === 'buttonsOnly') return;
  props.state.answer(false);
}

const modalClose = useModalClose(() => currentRequest.value !== undefined, dismiss);

watch(() => props.state.current.value, (current) => {
  if (current) {
    nextTick(() => {
      const confirmBtn = document.querySelector<HTMLButtonElement>('.confirm-dialog-confirm');
      confirmBtn?.focus();
    });
  }
});
</script>

<template>
  <div v-if="currentRequest" class="confirm-overlay" @pointerdown="modalClose.onPointerDown" @pointerup="modalClose.onPointerUp">
    <div class="confirm-modal" role="alertdialog" aria-labelledby="confirm-title" aria-modal="true">
      <h2 id="confirm-title">{{ currentRequest.title }}</h2>
      <p>{{ currentRequest.message }}</p>
      <div class="confirm-footer" :class="{'close-choices':currentRequest.abandon}">
        <button
          v-if="currentRequest.cancelLabel !== undefined"
          class="confirm-dialog-cancel"
          @click="props.state.answer(false)"
        >
          {{ currentRequest.cancelLabel }}
        </button>
        <button v-if="currentRequest.abandon" @click="props.state.answer('abandon')">
          {{ currentRequest.abandon.label }}
        </button>
        <button
          class="confirm-dialog-confirm pri"
          @click="props.state.answer(true)"
        >
          {{ currentRequest.confirmLabel }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.confirm-overlay {
  position: fixed;
  inset: 0;
  background: rgba(4, 8, 14, 0.66);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 10002; /* above the store gate (10001), which shows this dialog too */
}
.confirm-modal {
  width: min(420px, 92vw);
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 9px;
  box-shadow: 3px 6px 18px rgba(0, 0, 0, 0.35);
  overflow: hidden;
  color: var(--fg);
}
.confirm-modal h2 {
  margin: 0;
  font-size: 14px;
  padding: 11px 14px;
  border-bottom: 1px solid var(--line);
  background: var(--panel2);
  font-weight: 600;
}
.confirm-modal p {
  padding: 16px 14px;
  margin: 0;
  line-height: 1.5;
}
.confirm-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 10px 14px;
  border-top: 1px solid var(--line);
}
.confirm-footer button {
  min-width: 80px;
}
.confirm-footer.close-choices { flex-direction:column-reverse; }
.confirm-footer.close-choices button { min-height:44px; }
.confirm-modal:has(.close-choices) { overflow-wrap:anywhere; overflow-y:auto; max-height:90dvh; }
</style>
