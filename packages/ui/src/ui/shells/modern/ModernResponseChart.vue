<script setup lang="ts">
import {NumberField, formatFixed} from '@openisd/design/fields';
import {useModernResponseChart, type ModernResponseChartProps} from '../../../hooks/ModernResponseChart-hooks.js';

const props = defineProps<ModernResponseChartProps>();
const {canvas, cursor, readings, point, step} = useModernResponseChart(props);
</script>

<template>
  <div class="plot">
    <canvas ref="canvas" tabindex="0" role="img" :aria-label="name + ' plot. Arrow keys move the cursor.'"
      @pointermove="point" @pointerdown="point" @keydown="step"></canvas>
    <div v-if="!series.length" class="plot-empty">Add a valid design to see its curve.</div>
  </div>
  <div class="plot-lower">
    <div class="legend">
      <span v-for="s in series" :key="s.name + s.color"><i :style="{background:s.color}"></i>{{ s.name }}</span>
      <span v-if="reference"><i class="limit-line"></i>{{ reference.label }}</span>
    </div>
    <div class="cursor-value">
      <template v-if="cursor !== null && readings.length">
        <strong>{{ formatFixed(cursor, 1) }} {{ NumberField.PLOT_FMAX_HZ.unitLabel() }}</strong>
        <span v-for="r in readings" :key="r.name">{{ r.name }} {{ Number.isFinite(r.value) ? formatFixed(r.value, 2) : '—' }} {{ unit }}</span>
      </template>
      <span v-else>Point at the curve to see a reading.</span>
    </div>
  </div>
</template>
