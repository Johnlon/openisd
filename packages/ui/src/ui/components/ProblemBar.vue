<script setup lang="ts">
import {nextTick, ref, useTemplateRef} from 'vue';
import type {ProblemBarApi} from '../../hooks/problemBar.js';
import type {BarEntry} from '../../logic/problemBar.js';

const props = defineProps<{bar: ProblemBarApi; listProblems?: boolean; phone?: boolean}>();
const title = 'Project problems';
const listOpen = ref(false);
const dialog = useTemplateRef<HTMLDialogElement>('problems');
const more = useTemplateRef<HTMLButtonElement>('more');

async function showProblemList(): Promise<void> {
  listOpen.value = true;
  await nextTick();
  dialog.value?.showModal();
}

function closeProblemList(): void {
  dialog.value?.close();
  listOpen.value = false;
}

function dismissProblemList(): void {
  closeProblemList();
  more.value?.focus();
}

function openProblem(entry: BarEntry): void {
  closeProblemList();
  props.bar.open(entry);
}
</script>

<template>
  <div v-if="bar.shown.value && listProblems && bar.more.value > 0" class="problem-bar problem-bar-with-list"
       :class="{'problem-bar-note': bar.shown.value.note}" :data-count="bar.entries.value.length">
    <button type="button" class="problem-bar-primary" :aria-label="bar.shown.value.text" @click="bar.activate()">
      <span class="problem-bar-text" :role="bar.shown.value.note ? 'status' : 'alert'">{{ bar.shown.value.text }}</span>
    </button>
    <button ref="more" type="button" class="problem-bar-more" aria-haspopup="dialog" @click="showProblemList">All {{ bar.entries.value.length }} problems</button>
    <slot />
  </div>
  <button v-else-if="bar.shown.value" type="button" class="problem-bar" :class="{'problem-bar-note': bar.shown.value.note}" :data-count="bar.entries.value.length" @click="bar.activate()">
    <span class="problem-bar-text" :role="bar.shown.value.note ? 'status' : 'alert'">{{ bar.shown.value.text }}</span>
    <span v-if="bar.more.value > 0" class="problem-bar-more">and {{ bar.more.value }} more</span>
    <slot />
  </button>
  <dialog v-if="listOpen" ref="problems" :class="phone ? 'problem-list-sheet' : 'modal problem-list-modal'"
          :aria-label="title" @keydown.esc.stop @cancel.prevent="dismissProblemList">
    <h2 :class="{'problem-list-sheet-head': phone}">
      {{ title }}
      <button type="button" :class="phone ? 'mob-help-close' : 'x'" title="Close" aria-label="Close" @click="dismissProblemList">✕</button>
    </h2>
    <div class="body">
      <ul class="problem-list" role="list">
        <li v-for="(entry, index) in bar.entries.value" :key="index">
          <span class="problem-list-message">{{ entry.text }}</span>
          <button type="button" class="problem-list-action" @click="openProblem(entry)">Go to {{ entry.fieldLabel ?? 'box' }}</button>
        </li>
      </ul>
    </div>
  </dialog>
  <component :is="'style'" v-if="bar.boxCss.value">{{ bar.boxCss.value }}</component>
</template>

<style scoped>
.problem-bar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 40px;
  box-sizing: border-box;
  margin: 0;
  padding: 6px 16px;
  border: 0;
  border-radius: 0;
  background: #b3261e;
  color: #fff;
  font: inherit;
  font-size: 15px;
  line-height: 1.3;
  text-align: left;
  cursor: pointer;
}
.problem-bar:hover { background: #9c2019; }
.problem-bar-note, .problem-bar-note:hover { background: #ffecb3; color: #3d2e00; }
.problem-bar-note:focus-visible { outline-color: #3d2e00; }
.problem-bar:focus-visible { outline: 3px solid #fff; outline-offset: -5px; }
.problem-bar-text { flex: 1 1 auto; min-width: 0; font-weight: 700; overflow-wrap: anywhere; }
.problem-bar-more { flex: none; white-space: nowrap; }
span.problem-bar-more { text-decoration: underline; }
button.problem-bar-more { min-height: 28px; padding-block: 3px; background: var(--panel); font-weight: 600; }
.problem-bar-with-list, .problem-bar-with-list:hover { background: #b3261e; cursor: default; }
.problem-bar-with-list.problem-bar-note { background: #ffecb3; }
.problem-bar-primary {
  align-self: stretch;
  border: 0;
  padding: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.problem-bar-primary { flex: 1 1 auto; min-width: 0; text-align: left; }
.problem-bar-primary:focus-visible, button.problem-bar-more:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.problem-bar-primary:hover .problem-bar-text { text-decoration: underline; }
.problem-list-modal {
  width: min(32rem, 92vw);
  height: min(16rem, 86vh);
  padding: 0;
  color: var(--fg);
}
.problem-list-modal h2 { flex-shrink: 0; }
.problem-list-sheet {
  position: fixed;
  inset: auto 0 0;
  margin: 0;
  padding: 0;
  max-width: none;
  max-height: 60dvh;
  border: 1px solid var(--line);
  border-bottom: none;
  overflow: hidden;
  font-size: inherit;
}
.problem-list-sheet[open] { display: flex; flex-direction: column; }
.problem-list-sheet-head {
  flex-shrink: 0;
  margin: 0;
  padding: 0 8px 0 16px;
  border-bottom: 1px solid var(--line);
  background: var(--panel);
}
.problem-list-sheet-head .mob-help-close { box-sizing: border-box; min-width: 44px; min-height: 44px; text-align: center; }
.problem-list-sheet .body { overflow-y: auto; overscroll-behavior: contain; padding-bottom: env(safe-area-inset-bottom); }
.problem-list-sheet li { padding: 6px 8px 6px 16px; border-bottom: 1px solid var(--line); }
.problem-list-sheet .problem-list-action { min-height: 44px; }
.problem-list { margin: 0; padding: 0; list-style: none; }
.problem-list-modal .problem-list { display: grid; gap: 6px; }
.problem-list li { display: flex; align-items: center; gap: 8px; }
.problem-list-modal li { padding: 4px 6px 4px 10px; background: var(--panel2); border: 1px solid var(--line); border-radius: 5px; }
.problem-list-message { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.problem-list-action { flex: none; max-width: 44%; overflow-wrap: anywhere; background: var(--panel); }
</style>
