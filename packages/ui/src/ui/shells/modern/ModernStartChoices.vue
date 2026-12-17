<script setup lang="ts">
const emit = defineEmits<{goal:[];driver:[];space:[check:boolean]}>();
</script>

<template>
  <button class="start-choice" @click="emit('goal')">
    <strong>Help me choose a driver</strong>
    <span>Start with a goal. Compare drivers and boxes together.</span>
  </button>
  <button class="start-choice" @click="emit('driver')">
    <strong>I have a driver</strong>
    <span>Find my model and compare enclosures for it.</span>
  </button>
  <button class="start-choice" @click="emit('space', false)">
    <strong>I have a box or a space</strong>
    <span>Use my measurements to find designs within a volume limit.</span>
  </button>
  <button class="start-choice" @click="emit('space', true)">
    <strong>Check my design</strong>
    <span>Will my planned air volume fit inside the cabinet?</span>
  </button>
</template>
