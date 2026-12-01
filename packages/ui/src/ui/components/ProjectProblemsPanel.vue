<script setup lang="ts">
import {computed, onMounted, useId, useTemplateRef} from 'vue';
import {PROBLEM_LABELS, projectProblemGroups, type ProjectProblemAction} from '../../logic/projectProblemSummary.js';

const props = defineProps<{problems: readonly ProjectProblemAction[]}>();
const emit = defineEmits<{close: []}>();
const headingId = useId();
const closeButton = useTemplateRef<HTMLButtonElement>('closeButton');
const groups = computed(() => projectProblemGroups(props.problems));
const highestLevel = computed(() => groups.value.find(group => group.items.length)?.level);
const icons = {error: '!', caution: '▲', note: 'i'};
let opener: Element | null = null;

onMounted(() => {
  opener = document.activeElement;
  closeButton.value?.focus({preventScroll: true});
});

function close() {
  emit('close');
  if (opener instanceof HTMLElement) opener.focus({preventScroll: true});
}

function problemTitle(problem: ProjectProblemAction): string {
  // Sentence boundaries have whitespace after the stop, unlike a decimal value.
  return problem.title ?? problem.text.split(/\.\s/, 1)[0]!.replace(/\.$/, '');
}
</script>

<template>
  <div class="problems-panel" role="dialog" :aria-labelledby="headingId" @keydown.esc.stop.prevent="close">
    <header class="problems-heading" :data-severity="highestLevel">
      <div>
        <h2 :id="headingId">Project problems</h2>
        <p class="problems-counts">
          <span v-for="group in groups" :key="group.level">{{ group.items.length }} {{ group.items.length === 1 ? PROBLEM_LABELS[group.level][0] : group.label }}</span>
        </p>
      </div>
      <button ref="closeButton" type="button" class="problems-close" aria-label="Close project problems" @click="close">×</button>
    </header>
    <div v-if="problems.length" class="problems-list">
      <section v-for="group in groups.filter(group => group.items.length)" :key="group.level" :data-severity="group.level">
        <h3>{{ group.label }} <span>{{ group.items.length }}</span></h3>
        <ul>
          <li v-for="(problem, index) in group.items" :key="`${problem.text}:${index}`" :data-severity="group.level">
            <details>
              <summary>
                <span class="level-icon" aria-hidden="true">{{ icons[group.level] }}</span>
                <span class="problem-title">{{ problemTitle(problem) }}</span>
                <span class="problem-chevron" aria-hidden="true"></span>
              </summary>
              <p class="problem-detail">{{ problem.text }}</p>
            </details>
            <button type="button" class="problem-go" @click="problem.go">Go to <span aria-hidden="true">→</span></button>
          </li>
        </ul>
      </section>
    </div>
    <p v-else class="problems-empty">No problems.</p>
  </div>
</template>

<style scoped>
.problems-panel {
  --problems-inset: 8px;
  position: fixed;
  z-index: 1200;
  right: var(--problems-inset);
  bottom: var(--problems-bottom, 44px);
  display: flex;
  flex-direction: column;
  width: min(560px, calc(100% - 2 * var(--problems-inset)));
  max-height: min(480px, 70dvh, calc(100dvh - var(--problems-bottom, 44px) - 60px));
  overflow: hidden;
  border: 1px solid var(--line, #aaa);
  border-radius: 9px;
  background: var(--panel, white);
  box-shadow: 0 6px 24px #0003;
  color: var(--fg, #1a1a1a);
  font-size: 14px;
}
.problems-heading {
  --heading-bg: #3f494f;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px 8px 14px;
  background: var(--heading-bg);
  color: white;
}
.problems-heading[data-severity="error"] { --heading-bg: #9d2727; }
.problems-heading[data-severity="caution"] { --heading-bg: #79500a; }
h2 { margin: 0; font-size: 17px; line-height: 1.25; }
.problems-counts { display: flex; flex-wrap: wrap; gap: 2px 10px; margin: 4px 0 0; font-size: 12px; }
.problems-counts span + span::before { content: '·'; margin-inline-end: 10px; }
.problems-heading .problems-close {
  display: grid;
  flex: none;
  place-items: center;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid #fff8;
  border-radius: 6px;
  background: #fff1;
  color: inherit;
  font: inherit;
  font-size: 26px;
  line-height: 1;
}
.problems-close:hover { background: #fff3; }
.problems-close:focus-visible { outline: 2px solid white; outline-offset: -4px; }

.problems-list {
  overflow: auto;
  overscroll-behavior: contain;
  padding: 12px;
}
section {
  --level-color: #41494f;
  --level-band: #7b858e;
  --level-fill: #edf0f2;
}
section[data-severity="error"] {
  --level-color: #861c1c;
  --level-band: #c62828;
  --level-fill: #fce7e5;
}
section[data-severity="caution"] {
  --level-color: #684407;
  --level-band: #bc7a0c;
  --level-fill: #fff2d8;
}
section + section { margin-top: 14px; }
h3 {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 6px;
  color: var(--level-color);
  font-size: 13px;
  text-transform: capitalize;
}
h3 span {
  min-width: 20px;
  padding: 0 4px;
  border-radius: 10px;
  background: var(--level-fill);
  text-align: center;
  font-size: 12px;
}
ul { display: grid; grid-template-columns: minmax(0, 1fr); gap: 5px; margin: 0; padding: 0; list-style: none; }
li {
  position: relative;
  border-inline-start: 4px solid var(--level-band);
  border-radius: 5px;
  background: var(--level-fill);
  color: var(--level-color);
}
li[data-severity="error"] { border-inline-start-width: 6px; }
summary {
  display: flex;
  min-height: 52px;
  align-items: center;
  gap: 8px;
  padding-inline: 8px 88px;
  list-style: none;
  cursor: pointer;
}
summary::-webkit-details-marker { display: none; }
summary:focus-visible, .problem-go:focus-visible { outline: 2px solid var(--acc, #1868d1); outline-offset: -2px; }
.level-icon {
  display: grid;
  flex: none;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 1px solid currentColor;
  border-radius: 50%;
  font-size: 12px;
  font-weight: 700;
}
li[data-severity="error"] .level-icon { background: var(--level-color); color: white; }
li[data-severity="caution"] .level-icon { border-radius: 5px; }
.problem-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
li[data-severity="error"] .problem-title { font-weight: 750; }
.problem-chevron {
  flex: none;
  width: 7px;
  height: 7px;
  border-right: 1.5px solid;
  border-bottom: 1.5px solid;
  transform: translateY(-2px) rotate(45deg);
}
details[open] .problem-chevron { transform: translateY(2px) rotate(225deg); }
.problem-detail { margin: 0 10px 0 36px; padding-bottom: 10px; overflow-wrap: anywhere; color: var(--fg, #1a1a1a); }
.problem-go {
  position: absolute;
  inset-block-start: 4px;
  inset-inline-end: 4px;
  width: 76px;
  height: 44px;
  padding: 0 4px;
  border-color: #818a92;
  background: #fff;
  color: #164878;
  font-weight: 600;
  white-space: nowrap;
}
.problem-go:hover { background: #e9f3ff; }
.problems-empty { margin: 0; padding: 14px; }
</style>
