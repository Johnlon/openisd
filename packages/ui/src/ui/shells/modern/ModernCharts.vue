<script setup lang="ts">
import {NumberField, formatFixed} from '@openisd/design/fields';
import {onUnmounted, ref, watch} from 'vue';
import {useModernCharts, type ModernPriority} from '../../../hooks/ModernCharts-hooks.js';
import {createViewportWatch} from '../../../logic/viewport.js';
import ModernDriveControls from './ModernDriveControls.vue';
import ModernResponseChart from './ModernResponseChart.vue';

const props = defineProps<{initialPriority: ModernPriority}>();
defineEmits<{tune: []; duplicate: []}>();

const {
  priorities, priority, driveLevel, pinnedBaseline, toggleBaseline, graph, chartId, chartItems, shortcuts, shortName, range, series, reference, levelAxis, data, metrics, measurements,
  measurementError, comparisons, showOnly, chooseGraph, chooseRange, chooseComparison, addMeasurement, exportCsv, exportAcousticCurve,
} = useModernCharts(props.initialPriority);
const {meta, emptyReason, blocked, blockSentences, limitNotice} = graph;
const measurementInput = ref<HTMLInputElement>();
const dataDialog = ref<HTMLDialogElement>();
const {narrow, stop} = createViewportWatch('(max-width:789px)');
onUnmounted(stop);
watch(() => props.initialPriority, value => { priority.value=value; });
const card = ref<HTMLElement>();
const visibleRows = ref(90);

function importMeasurement(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  const file = event.target.files?.item(0);
  event.target.value = '';
  if (file) void addMeasurement(file);
}

function format(value: number | null, decimals: number) {
  return value == null ? '—' : String(Number(formatFixed(value, decimals)));
}
</script>

<template>
  <section class="results-column" aria-label="Simulation results">
    <div ref="card" class="card results-card">
      <div class="card-heading results-heading">
        <strong v-if="narrow">Predicted results</strong>
        <label v-else class="priority-control">
          <span class="eyebrow">Design priority</span>
          <select class="priority-select" v-model="priority">
            <option v-for="(label,key) in priorities" :key="key" :value="key">{{ label }}</option>
          </select>
        </label>
        <button class="button baseline-control" :class="{'is-pinned': pinnedBaseline}" @click="toggleBaseline">{{ pinnedBaseline ? 'Clear baseline' : 'Pin baseline' }}</button>
      </div>
      <div class="metrics" aria-live="polite">
        <div v-for="metric in metrics" :key="metric.label">
          <small>{{ metric.label }}</small><strong>{{ format(metric.value, metric.decimals) }} <span>{{ metric.unit }}</span></strong>
        </div>
      </div>
      <ModernDriveControls v-if="!narrow" />
      <div class="plot-toolbar">
        <div class="segmented chart-buttons" role="group" aria-label="Common graphs">
          <button v-for="id in shortcuts" :key="id" :aria-pressed="chartId === id" @click="showOnly(id)">{{ shortName(id) }}</button>
        </div>
        <div class="plot-selects">
          <select aria-label="Graph type" :value="chartId" @change="chooseGraph">
            <option v-for="item in chartItems" :key="item.tab" :value="item.tab">{{ item.label }}</option>
          </select>
          <select aria-label="Frequency range" :value="range.min === 10 ? range.max : ''" @change="chooseRange">
            <option v-if="range.min !== 10 || ![300, 1000, 20000].includes(range.max)" value="">Current range</option>
            <option v-for="max in [300, 1000, 20000]" :key="max" :value="max">10–{{ max }} {{ NumberField.PLOT_FMAX_HZ.unitLabel() }}</option>
          </select>
        </div>
      </div>
      <p v-if="blocked" role="alert">{{ blockSentences.join(' ') }}</p>
      <p v-else-if="emptyReason" role="status">{{ emptyReason }}</p>
      <ModernResponseChart v-else :name="meta.name" :unit="meta.unit" :range="range" :series="series" :reference="reference" :level-axis="levelAxis" />
      <p v-if="limitNotice" role="status">{{ limitNotice }}</p>
      <details v-if="narrow" class="drive-level">
        <summary>
          <strong>Drive level</strong>
          <span>{{ format(driveLevel.watts, 2) }} {{ NumberField.SIGNAL_PIN_W.unitLabel() }} / {{ format(driveLevel.volts, 2) }} {{ NumberField.SIGNAL_DRIVEV_V.unitLabel() }}</span>
        </summary>
        <ModernDriveControls />
      </details>
      <div class="chart-actions">
        <button class="button quiet" :disabled="!data?.rows.length" @click="visibleRows = 90; dataDialog?.showModal()">View data</button>
        <button class="button quiet" :disabled="!data?.rows.length" @click="exportCsv">Export CSV</button>
        <button class="button quiet" @click="measurementInput?.click()">Add measurement</button>
        <button class="button tune-shortcut" @click="$emit('tune')">Edit enclosure ↓</button>
      </div>
      <input ref="measurementInput" hidden type="file" accept=".frd,.zma" @change="importMeasurement">
      <p v-if="measurementError" role="alert">{{ measurementError }}</p>
      <dialog ref="dataDialog" class="dialog" aria-label="Chart data">
        <div class="dialog-body">
          <div class="dialog-heading"><h2>{{ data?.chartName }}</h2><button class="button" @click="dataDialog?.close()">Close</button></div>
          <div class="table-scroll">
            <table v-if="data">
              <thead><tr><th v-for="header in data.headers" :key="header" scope="col">{{ header }}</th></tr></thead>
              <tbody><tr v-for="(row, idx) in data.rows.slice(0, visibleRows)" :key="idx"><td v-for="(value, col) in row" :key="col">{{ value }}</td></tr></tbody>
            </table>
          </div>
          <div class="action-row dialog-actions">
            <button v-if="data && data.rows.length > visibleRows" class="button" @click="visibleRows += 90">Show more rows</button>
            <button class="button" @click="exportCsv">Export CSV</button>
            <button class="button" @click="exportAcousticCurve('frd')">Export FRD</button>
            <button class="button" @click="exportAcousticCurve('zma')">Export ZMA</button>
          </div>
        </div>
      </dialog>
    </div>
    <div class="phone-result-strip">
      <span><strong>{{ metrics[0]?.label }}</strong> {{ format(metrics[0]?.value ?? null, metrics[0]?.decimals ?? 1) }} {{ metrics[0]?.unit }}</span>
      <button class="button" @click="card?.scrollIntoView({block: 'start'})">Graph ↑</button>
    </div>
    <div class="card compare-card">
      <div class="card-heading">
        <div><h2>Compare designs</h2><p>Select another project to overlay it on the graph.</p></div>
        <button class="button" @click="$emit('duplicate')">Duplicate design</button>
      </div>
      <div class="comparison-list">
        <label v-for="other in comparisons" :key="other.index" class="check">
          <input type="checkbox" :checked="other.visible" @change="chooseComparison($event, other.index)">{{ other.name }}
        </label>
        <div v-for="(item, index) in measurements" :key="index" class="inline-heading">
          <span>{{ item.series.name }}</span>
          <button class="text-button" @click="measurements.splice(index, 1)">Remove</button>
        </div>
      </div>
    </div>
  </section>
</template>
