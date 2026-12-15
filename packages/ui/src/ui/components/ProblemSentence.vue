<script setup lang="ts">
// One driver problem as text. `short` is for a place with one line: what is wrong, the figure to enter and how many
// other sets of figures would do. `list` is for a place with room: what is wrong, then each way to put it right on
// its own line, aligned in one column. A problem with no choices to list reads as its own sentence in both.
import {computed} from 'vue';
import {shortProblemParts} from '../../logic/driverEditorProblems.js';
import type {BarEntry} from '../../logic/problemBar.js';

const props = defineProps<{entry: Pick<BarEntry, 'text' | 'subject' | 'guidance'>; mode: 'short' | 'list'; boldSubject?: boolean; inline?: boolean}>();
const guidance = computed(() => props.entry.guidance);
const subject = computed(() => props.boldSubject === true ? props.entry.subject ?? '' : '');
const listed = computed(() => props.mode === 'list' && guidance.value !== undefined && guidance.value.choices.length > 1);
const lead = computed(() => {
  const opening = guidance.value?.opening ?? '';
  return subject.value !== '' && opening.startsWith(subject.value) ? opening.slice(subject.value.length) : opening;
});
const whole = computed(() => {
  const parts = guidance.value === undefined ? [{text: props.entry.text}] : props.mode === 'short' ? shortProblemParts(guidance.value) : guidance.value.parts;
  return subject.value !== '' && props.entry.text.startsWith(subject.value) ? [{text: parts[0].text.slice(subject.value.length)}, ...parts.slice(1)] : parts;
});
</script>

<template>
  <strong v-if="subject !== ''">{{ subject }}</strong><template v-if="listed && guidance"
    >{{ lead }}. Enter one of:<span class="problem-choices" :class="{'problem-choices-inline': inline}"><template v-if="inline">{{ ' ' }}</template><template v-for="(choice, index) in guidance.choices" :key="index"><span v-if="inline && index > 0" class="problem-sep"> · </span><span class="problem-choice" :style="{color: choice.color}">{{ choice.text }}</span></template></span></template
  ><template v-else><span v-for="(part, index) in whole" :key="index" :style="{color: part.color}">{{ part.text }}</span></template>
</template>

<style scoped>
.problem-choices { display: block; margin: 2px 0 0; padding: 0; }
.problem-choice { display: block; padding-left: 1.1em; text-indent: -0.8em; }
.problem-choice::before { content: '• '; color: var(--mut); }
/* With room (the desktop list) the ways sit side by side on the problem's own line, and wrap only when the window is too narrow. */
.problem-choices-inline { display: inline; margin: 0; }
.problem-choices-inline .problem-choice { display: inline; padding-left: 0; text-indent: 0; }
.problem-choices-inline .problem-choice::before { content: ''; }
.problem-sep { color: var(--mut); }
</style>
