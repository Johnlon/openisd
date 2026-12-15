<script setup lang="ts">
import {useId} from 'vue';
import type {ExcursionDefault} from '@openisd/design/engine';

const convention = defineModel<ExcursionDefault>({required: true});
const descriptionId = useId();
</script>

<template>
  <fieldset class="opt-group">
    <legend>Excursion</legend>
    <label>
      Default excursion convention
      <select v-model="convention" :aria-describedby="descriptionId">
        <option value="not-stated">Not stated</option>
        <option value="one-way">One-way</option>
        <option value="peak-to-peak">Peak-to-peak</option>
      </select>
    </label>
    <p :id="descriptionId">
      Applies when Xmax or Xlim type is set to Default. WinISD treats Xmax as one-way.
      One-way uses the full figure. Peak-to-peak uses half the figure.
      Not stated uses the full figure and shows an unknown-convention warning.
    </p>
  </fieldset>
</template>

<style scoped>
label { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; }
p { margin: 8px 0 0; }
</style>
