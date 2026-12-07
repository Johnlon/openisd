<script setup lang="ts">
import {computed, nextTick, ref, useId, useTemplateRef} from 'vue';
import type {ProblemBarApi} from '../../hooks/problemBar.js';
import ProblemSentence from './ProblemSentence.vue';
import type {BarEntry} from '../../logic/problemBar.js';

const props = defineProps<{bar: ProblemBarApi; driverList?: boolean; listProblems?: boolean; phone?: boolean; openList?: boolean}>();
const expanded = ref(props.openList === true);
const listId = useId();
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

/** What the driver editor's strip says before the sentence: a blank figure the charts need, or a value that is only unusual, gets a lead; a refused value reads as its rule alone. */
const driverLead = computed(() => {
  const shown = props.bar.shown.value;
  if (shown === null) return '';
  if (shown.missing) return 'Saves fine, but the charts stay blank:';
  return shown.usualRange ? 'Check this value:' : '';
});
</script>

<template>
  <section v-if="bar.shown.value" class="problem-bar" :class="{'problem-bar-note': bar.shown.value.note, 'problem-bar-list': driverList, 'problem-bar-phone': phone}"
           :data-count="bar.entries.value.length" aria-label="Problems">
    <div class="problem-bar-header">
      <p v-if="driverList" class="problem-bar-heading">
        <template v-if="driverLead">{{ driverLead + ' ' }}</template><ProblemSentence :entry="bar.shown.value" mode="short" />
      </p>
      <button v-else type="button" class="problem-bar-primary" :aria-label="bar.shown.value.text" @click="bar.activate()">
        <span class="problem-bar-text" aria-live="polite"><ProblemSentence :entry="bar.shown.value" mode="short" /></span>
      </button>
      <button v-if="driverList && phone" type="button" :aria-expanded="expanded" :aria-controls="listId" @click="expanded = !expanded">
        {{ expanded ? 'Hide' : 'Show' }}
      </button>
      <div class="problem-navigation" role="group" aria-label="Go to a problem">
        <button type="button" aria-label="‹ Previous" @click="bar.move(-1)">‹<span class="problem-nav-word"> Previous</span></button>
        <button type="button" :title="bar.shown.value.text" :aria-label="`${bar.position.value} of ${bar.entries.value.length}`" @click="bar.open(bar.shown.value)">{{ bar.position.value }}<span class="problem-of-long"> of </span><span class="problem-of-short">/</span>{{ bar.entries.value.length }}</button>
        <button type="button" aria-label="Next ›" @click="bar.move(1)"><span class="problem-nav-word">Next </span>›</button>
      </div>
      <button v-if="listProblems" ref="more" type="button" class="problem-bar-more" aria-haspopup="dialog" @click="showProblemList">
        All {{ bar.entries.value.length }} {{ bar.entries.value.length === 1 ? 'problem' : 'problems' }}
      </button>
      <slot />
    </div>
    <ul v-if="driverList" v-show="!phone || expanded" :id="listId" class="driver-problem-list">
      <li v-for="entry in bar.entries.value" :key="entry.boxId + entry.text" :class="{'driver-problem-error': !entry.missing}">
        <button type="button" :aria-label="entry.text" :aria-current="bar.selectedBox.value !== null && bar.selectedBox.value === entry.boxId ? 'true' : undefined" @click="bar.open(entry)"><ProblemSentence :entry="entry" mode="list" bold-subject /></button>
      </li>
    </ul>
  </section>
  <dialog v-if="listOpen" ref="problems" :class="phone ? 'problem-list-sheet' : 'modal problem-list-modal'"
          :aria-label="title" @keydown.esc.stop @cancel.prevent="dismissProblemList">
    <h2 :class="{'problem-list-sheet-head': phone}">
      {{ title }}
      <button type="button" :class="phone ? 'mob-help-close' : 'x'" title="Close" aria-label="Close" @click="dismissProblemList">✕</button>
    </h2>
    <div class="body">
      <ul class="problem-list" role="list">
        <li v-for="(entry, index) in bar.entries.value" :key="index">
          <span class="problem-list-message"><ProblemSentence :entry="entry" mode="list" /></span>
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
  width: 100%;
  box-sizing: border-box;
  margin: 0;
  padding: 5px 14px;
  border-top: 1px solid var(--line);
  background: color-mix(in srgb, #d9381e 8%, var(--bg));
  color: var(--fg);
  font-size: 14px;
  line-height: 1.4;
}
.problem-bar-note { background: #ffecb3; color: #3d2e00; }
.problem-bar-list { font-size: 11px; }
.problem-bar-header { display: flex; align-items: center; gap: 4px 8px; }
.problem-bar-text, .problem-bar-heading { flex: 1 1 auto; min-width: 0; margin: 0; overflow-wrap: anywhere; }
.problem-bar-heading { font-weight: 600; color: #b3261e; }
.problem-navigation { display: flex; flex: none; align-items: center; gap: 4px; margin-left: auto; }
.problem-bar-header button {
  padding: 2px 7px;
  color: var(--acc);
  background: var(--panel);
  border: 1px solid currentColor;
  border-radius: 4px;
  font: inherit;
  font-weight: 600;
  white-space: nowrap;
}
.problem-navigation button:nth-child(2) { color: inherit; background: transparent; border-color: transparent; font-weight: normal; }
.problem-bar button:hover { text-decoration: underline; }
.problem-bar button:focus-visible { outline: 2px solid var(--acc); }
.driver-problem-list {
  margin: 0;
  padding-left: 1.2em;
  list-style: disc outside;
  max-height: 25vh;
  overflow: auto;
  color: var(--mut);
}
.driver-problem-list strong { color: var(--fg); }
.driver-problem-list li::marker { font-size: 0.8em; }
.driver-problem-list button {
  display: block;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
}
.driver-problem-error { color: #b3261e; font-weight: 700; }
.problem-bar-phone { font-size: 12px; }
.problem-bar-phone:not(.problem-bar-list) { font-size: 14px; }
.problem-bar-phone .problem-bar-header { flex-wrap: wrap; }
.problem-bar-phone button { min-height: 28px; }
/* The driver editor's strip on a phone is one row: the message (two lines at most) and the controls at its right. */
.problem-bar-phone.problem-bar-list .problem-bar-header { flex-wrap: nowrap; gap: 4px 6px; }
.problem-bar-phone.problem-bar-list .problem-bar-heading {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; line-height: 1.25;
}
.problem-bar-phone.problem-bar-list .problem-navigation { flex: none; margin-left: 0; gap: 2px; }
.problem-bar-phone.problem-bar-list .problem-nav-word { display: none; }
.problem-of-short { display: none; }
.problem-bar-phone.problem-bar-list .problem-of-long { display: none; }
.problem-bar-phone.problem-bar-list .problem-of-short { display: inline; }
/* Touch-sized controls, as the app's other phone buttons: the message gives way (two lines) before a button shrinks. */
.problem-bar-phone.problem-bar-list { padding: 3px 8px; }
.problem-bar-phone.problem-bar-list .problem-bar-header button { flex: none; min-width: 44px; min-height: 44px; padding: 0 6px; font-size: 14px; }
.problem-bar-phone .driver-problem-list { margin-top: 4px; }
.problem-bar-phone .driver-problem-list button {
  display: block;
  width: 100%;
  min-height: 26px;
  overflow-wrap: anywhere;
}
.problem-bar:not(.problem-bar-list) .problem-bar-header { min-height: 29px; }
.problem-bar-header .problem-bar-primary {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
}
.problem-bar-phone .problem-bar-primary { flex-basis: 100%; white-space: normal; }
@media (max-width: 600px) {
  .problem-bar:not(.problem-bar-list) .problem-bar-header { flex-wrap: wrap; }
  .problem-bar-header .problem-bar-primary { flex-basis: 100%; }
}
.problem-bar-header .problem-bar-more { min-height: 28px; }
.problem-bar-phone .problem-bar-header .problem-bar-more { min-height: 44px; }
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
