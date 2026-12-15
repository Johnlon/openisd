<script setup lang="ts">
/** A field row for a number that is always there: an emptied box is refused, never
 *  stored. Takes the number and reports a new one; see `UIFieldBody`. */
import {computed} from 'vue';
import UIFieldBody from './UIFieldBody.vue';
import type {UIBinding, UIFieldCommon} from './uiFieldBinding.js';

const props = withDefaults(defineProps<UIFieldCommon & {value: number | null}>(), {
  stepper: true,
  defaulted: undefined,
  chartInputs: undefined,
});
const emit = defineEmits<{'update:value': [v: number]}>();

const binding = computed<UIBinding>(() => ({
  kind: 'fixed',
  cell: {value: props.value, set: (v: number | null) => { if (v !== null) emit('update:value', v); }},
}));
</script>

<template>
  <UIFieldBody :field="field" :label="label" :count-unit="countUnit" :required="required" :input-id="inputId" :min="min" :max="max" :stepper="stepper" :spin="spin" :readonly="readonly" :plain="plain" :format="format" :binding="binding" :deviation="deviation" :dq-state="dqState" :allow-out-of-range="allowOutOfRange" :defaulted="defaulted" :dq="dq" :dq-severity="dqSeverity" :dq-warnings="dqWarnings" :note-tone="noteTone" :chart-inputs="chartInputs">
    <template v-for="(_, name) in $slots" #[name]="slotData"><slot :name="name" v-bind="slotData" /></template>
  </UIFieldBody>
</template>
