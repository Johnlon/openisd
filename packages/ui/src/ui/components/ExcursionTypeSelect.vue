<script setup lang="ts">
import {selectValue} from '../../logic/domEvents.js';
import UIPickField from './UIPickField.vue';

defineProps<{
  label: string; inputId: string; value: string; note: string; unstated: boolean;
  options: readonly {value: string; label: string}[];
}>();
const emit = defineEmits<{change: [value: string]}>();

function change(event: Event) {
  emit('change', selectValue(event));
}
</script>

<template>
  <UIPickField class="excursion-type" :label="label" :input-id="inputId">
    <span class="excursion-select">
      <select :id="inputId" :value="value" :title="note || undefined" :aria-description="note || undefined" @change="change">
        <option v-for="option in options" :key="option.value" :value="option.value">{{ option.label }}</option>
      </select>
      <span class="excursion-select-arrow" aria-hidden="true"></span>
    </span>
    <template #dq>
      <span v-if="unstated" class="excursion-select-warning" aria-hidden="true">&#9888;</span>
    </template>
  </UIPickField>
</template>

<style scoped>
.excursion-type :deep(.ui-field-label) { white-space: nowrap !important; }
.excursion-type:not(.mob-ui-field) :deep(.ui-field-dq) { grid-column: -2; color: var(--mut); }
.excursion-select { position: relative; display: block; width: 100%; min-width: 0; }
/* On the phone the box ends where the number boxes end: it leaves the up/down buttons' column blank (field-layout rule 4). */
.mob-classic .excursion-type.mob-ui-field .excursion-select { margin-right: var(--mob-col-stepper); }
.mob-classic:has(.mob-ui-field .ui-field-dev) .excursion-type.mob-ui-field .excursion-select { margin-right: calc(var(--mob-col-stepper) + 10px); }
/* The phone label column is too narrow for "Xlim type" and a sign side by side: the sign goes in the blank buttons' column instead. */
.mob-classic .excursion-type.mob-ui-field :deep(.ui-field-dq) { grid-column: 2; justify-self: end; width: var(--mob-col-stepper); margin-right: 0; text-align: center; }
.excursion-type .excursion-select select {
  display: block; width: 100%; min-width: 0; box-sizing: border-box;
  appearance: none; margin: 0 !important; color: var(--fg); cursor: pointer;
  padding-inline: 6px 22px;
  border: 1px solid var(--line); border-radius: 3px; background: var(--panel); font: inherit;
}
.excursion-select option { color: CanvasText; background: Canvas; }
.excursion-select-arrow {
  position: absolute; pointer-events: none;
  inset-inline-end: 9px; top: 50%; width: 6px; height: 6px;
  border: solid var(--fg); border-width: 0 1.5px 1.5px 0;
  transform: translateY(-72%) rotate(45deg);
}
@media (forced-colors: active) {
  .excursion-type .excursion-select select { forced-color-adjust: none; background: Canvas; border-color: ButtonBorder; color: CanvasText; }
  .excursion-select-arrow { border-color: CanvasText; }
}
</style>
