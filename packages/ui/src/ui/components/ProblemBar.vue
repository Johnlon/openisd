<script setup lang="ts">
// A click goes to the problem's box. A second click steps to the next message.
import type {ProblemBarApi} from '../../hooks/problemBar.js';

defineProps<{bar: ProblemBarApi}>();
</script>

<template>
  <button v-if="bar.shown.value" type="button" class="problem-bar" :class="{'problem-bar-note': bar.shown.value.note}" :data-count="bar.entries.value.length" @click="bar.activate()">
    <span class="problem-bar-text" :role="bar.shown.value.note ? 'status' : 'alert'">{{ bar.shown.value.text }}</span>
    <span v-if="bar.more.value > 0" class="problem-bar-more">and {{ bar.more.value }} more</span>
    <slot />
  </button>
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
.problem-bar-more { flex: none; text-decoration: underline; white-space: nowrap; }
</style>
