<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from 'vue';
import {projectProblemSummary, type ProjectProblemAction} from '../../logic/projectProblemSummary.js';

const PROBLEMS_BUTTON_REGROW_DELAY_MS = 5 * 60 * 1000;
const props = defineProps<{problems: readonly ProjectProblemAction[]; expanded: boolean}>();
const emit = defineEmits<{open: []}>();
const summary = computed(() => projectProblemSummary(props.problems));
const collapsed = ref(false);
const indicator = useTemplateRef<HTMLButtonElement>('indicator');
const seenErrors = computed(() => props.problems.filter(problem => problem.severity === 'error').map(problem => `${problem.kind ?? ''}:${problem.text}`).sort());
const hasUrgentProblems = computed(() => summary.value.severity === 'error' || summary.value.severity === 'caution');
const pulseEnabled = ref(true);
const pulseKey = ref(0);
let regrowTimer: ReturnType<typeof setTimeout> | undefined;

function clearRegrowTimer() {
  if (regrowTimer !== undefined) clearTimeout(regrowTimer);
  regrowTimer = undefined;
}

function collapse() {
  collapsed.value = true;
  void nextTick(() => indicator.value?.focus());
  clearRegrowTimer();
  regrowTimer = setTimeout(() => {
    regrowTimer = undefined;
    if (hasUrgentProblems.value) collapsed.value = false;
  }, PROBLEMS_BUTTON_REGROW_DELAY_MS);
}

watch(seenErrors, (current, previous) => {
  const priorErrors = new Set(previous);
  if (current.some(error => !priorErrors.has(error))) {
    collapsed.value = false;
    pulseEnabled.value = true;
    pulseKey.value++;
    clearRegrowTimer();
  }
});
watch(hasUrgentProblems, urgent => {
  if (!urgent) {
    collapsed.value = false;
    clearRegrowTimer();
  }
});
watch(() => props.expanded, expanded => { if (expanded) pulseEnabled.value = false; });
onBeforeUnmount(clearRegrowTimer);
</script>

<template>
  <div class="problems-control" :data-severity="summary.severity" :data-count="problems.length" :class="{'is-collapsed': collapsed, 'pulse-alternate': pulseKey % 2 === 1}">
    <button ref="indicator" type="button" class="problems-button" :data-severity="summary.severity" :data-count="problems.length"
            :data-pulse="!collapsed && summary.severity === 'error' && pulseEnabled && !expanded ? 'on' : undefined"
            :aria-expanded="expanded" @click.stop="emit('open')">
      <span v-if="!collapsed && hasUrgentProblems" aria-hidden="true">⚠ </span><span class="problems-label">{{ summary.label }}</span>
    </button>
    <button v-if="!collapsed && hasUrgentProblems" type="button" class="problems-collapse" aria-label="Shrink problems indicator" title="Shrink problems indicator" @click.stop="collapse">×</button>
  </div>
</template>

<style scoped>
.problems-control { position: relative; display: inline-flex; align-items: center; flex: none; border-radius: 999px; }
.problems-button {
  flex: none;
  min-height: 22px;
  border: 1px solid transparent;
  border-radius: 999px;
  padding: 0 10px;
  background: transparent;
  color: #555;
  font: inherit;
  font-size: 13px;
  cursor: pointer;
}
.problems-button[data-severity] {
  border-color: #aaa;
  background: #f0f0f0;
}
.problems-button:is([data-severity="error"], [data-severity="caution"]) {
  min-height: 52px;
  padding: 3px 56px 3px 14px;
  font-size: 15px;
  font-weight: 700;
  border-width: 2px;
}
.problems-button[data-severity="error"] {
  background: #c62828;
  border-color: #c62828;
  color: #fff;
}
.problems-button[data-severity="caution"] {
  background: #e2a51a;
  border-color: #e2a51a;
  color: #674400;
}
.problems-control.is-collapsed .problems-button[data-severity] { min-height: 22px; padding: 0 10px; border-width: 1px; border-color: #aaa; background: #f0f0f0; color: #555; font-size: 13px; font-weight: 400; animation: none; }
.problems-control .problems-collapse {
  position: absolute;
  inset-inline-end: 5px;
  display: grid;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid currentColor;
  border-radius: 50%;
  background: transparent;
  color: #493000;
  font: inherit;
  font-size: 24px;
  line-height: 1;
  cursor: pointer;
}
.problems-control[data-severity="error"] .problems-collapse { color: white; }
.problems-collapse:hover { background: rgb(0 0 0 / 12%); }
.problems-collapse:focus-visible { outline: 2px solid currentColor; outline-offset: -4px; }
.problems-control:has(.problems-button[data-pulse="on"]) { animation: problems-pulse 8s ease-in-out infinite; }
.problems-control.pulse-alternate:has(.problems-button[data-pulse="on"]) { animation-name: problems-pulse-alternate; }
@keyframes problems-pulse {
  0%, 4%, 8%, 12%, 16%, 20%, 24%, 100% { box-shadow: 0 0 0 0 rgb(198 40 40 / 0%); transform: scale(1); }
  2%, 10%, 18% { box-shadow: 0 0 0 5px rgb(198 40 40 / 45%); transform: scale(1.04); }
}
@keyframes problems-pulse-alternate {
  0%, 4%, 8%, 12%, 16%, 20%, 24%, 100% { box-shadow: 0 0 0 0 rgb(198 40 40 / 0%); transform: scale(1); }
  2%, 10%, 18% { box-shadow: 0 0 0 5px rgb(198 40 40 / 45%); transform: scale(1.04); }
}
@media (prefers-reduced-motion: reduce) {
  .problems-control:has(.problems-button[data-pulse="on"]) { animation: none; }
  .problems-control.pulse-alternate:has(.problems-button[data-pulse="on"]) { animation-name: none; }
}
.problems-button:hover { box-shadow: inset 0 0 0 1px currentColor; }
.problems-button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
</style>
