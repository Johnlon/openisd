<script setup lang="ts">
import {computed, onMounted, onUnmounted, ref, shallowRef, watch, type CSSProperties} from 'vue';
import {useFocusedProject} from '../../logic/focusedProjectContext.js';
import type {Design, FrequencyAxis, FrequencyDragMode, LevelAxis, LevelDragMode, SnapDirection, SnapExtremum} from '@openisd/design/chart';
import type {Geo} from '../../types.js';
import type {ChartId} from '@openisd/design/engine';
import {NumberField} from '@openisd/design/fields';
import {DESKTOP_DRAW_STYLE, drawOne, PHONE_DRAW_STYLE} from '../canvas.js';
import {useGraphPanel} from '../../hooks/GraphPanel-hooks.js';
import {useApp} from '../../logic/app.js';
import {inputChecked} from '../../logic/domEvents.js';
import type {ProjectProblemAction} from '../../logic/projectProblemSummary.js';
import ChartDataDialog from './ChartDataDialog.vue';

// `bare`/`primaryColor` are the WinISD chart mode: a clean single trace with no
// F3/F6/F10 reference lines or legend, coloured to match the shell's Color swatch.
// `overlays` are the extra traces drawn behind the current design — other PROJECTS the
// caller wants seen alongside this one (the Original skin's open project rows). A design
// never holds another design to get it drawn, so there is no default set to fall back to:
// no overlays passed means this project is drawn alone.
// `hideAutoY` drops the Auto Y switch: the caller decides (the mobile Graph page sets it).
// `classic` is the classic phone Graph page: the chart's title and Data chip come from the caller's `band` slot
// above the chart (the panel hands it the title and the Data sheet's opener), the key inside the plot is dropped
// (the page lists the curves once) and each reference line carries its words, and the Data table is a full-screen sheet.
const props = defineProps<{ chartId: ChartId; bare?: boolean; primaryColor?: string; overlays?: Design[]; hideAutoY?: boolean; classic?: boolean; problems: readonly ProjectProblemAction[] }>();
const emit = defineEmits<{showProblems: []}>();

const project = useFocusedProject();
const { appState: { projectChanged }, presentation: presentationState, engine } = useApp();
const graph = useGraphPanel(props, engine);
// The caller that owns Auto Y elsewhere (the phone sheet footer) sets it through this.
defineExpose({ setAutoY: graph.setAutoY });

const canvasEl = ref<HTMLCanvasElement | null>(null);
const readEl   = ref<HTMLElement | null>(null);
const meta = graph.meta;
const blockText = graph.blockText;
const blocked = graph.blocked;
const warnings = graph.warnings;
const warningsDismissed = graph.warningsDismissed;
const primaryProblem = computed(() => props.problems.find(problem => problem.severity !== 'note'));
const chartWarning = computed(() => {
  const problem = primaryProblem.value;
  if (!problem) return warnings.value[0]?.message;
  if (problem.kind === 'negative-port-length') {
    const prefix = problem.text.split('. Enter a port length')[0] ?? problem.text;
    return warnings.value.find(warning => warning.message.startsWith(prefix))?.message ?? problem.text;
  }
  return problem.text;
});
const warningTitle = computed(() => [...new Set([chartWarning.value, ...warnings.value.map(warning => warning.message)])].join('\n'));
const dismissedWarning = ref<string>();
function dismissChartWarning(): void {
  dismissedWarning.value = chartWarning.value;
  graph.dismissWarnings();
}
const problemActionLabel = computed(() => props.problems.length > 1 ? 'View problems' : 'Go to problem');

function openChartProblem(): void {
  if (props.problems.length > 1) emit('showProblems');
  else if (props.problems[0]) props.problems[0].go();
  else graph.editDriverParameters();
}

// The drawn plot (with this chart's Y-axis override, when it has one) and the Auto Y switch.
const viewPlot = graph.viewPlot;
const autoY = graph.autoY;
const yRangeLabel = graph.yRangeLabel;
const rolloffs = graph.rolloffs;
const chartData = graph.chartData;
const dataOpen = ref(false);
// Reset a chart's Y scale to auto (invoked by double-clicking its axis).
function resetY() { graph.setAutoY(true); }

const effectiveF = computed(() => {
  void projectChanged.value;
  const p = project.value;
  return p.cursorLocked.value ? p.pinnedF.value : (p.cursorF.value ?? p.pinnedF.value);
});

const geoRef = shallowRef<Geo | null>(null);
let dragOrigin: { clientX: number; f: number } | null = null; // set on pointerdown (frequency band-select)
let yDrag: { mode: LevelDragMode; startY: number; axis: LevelAxis; ph: number } | null = null; // Y-axis drag
let xDrag: { mode: FrequencyDragMode; startX: number; axis: FrequencyAxis; pw: number } | null = null; // X-axis (frequency) drag

// Is a pointer position inside the left Y-axis strip (the value-label margin)?
// Returns the vertical zone for the gesture, or null if not on the axis.
//   'zoomTop' (top quarter) / 'zoomBot' (bottom quarter) → zoom that end
//   'pan' (middle) → shift the window;  Shift key → 'zoomSym' (symmetric zoom)
function yAxisZone(e: PointerEvent | MouseEvent): LevelDragMode | null {
  if (!geoRef.value || !viewPlot.value) return null;
  const rect = canvasEl.value!.getBoundingClientRect();
  const xIn = e.clientX - rect.left, yIn = e.clientY - rect.top;
  const { m, ph } = geoRef.value;
  if (xIn < 0 || xIn > m.l || yIn < m.t || yIn > m.t + ph) return null;
  if (e.shiftKey) return 'zoomSym';
  if (yIn <= m.t + 0.25 * ph) return 'zoomTop';
  if (yIn >= m.t + 0.75 * ph) return 'zoomBot';
  return 'pan';
}

// Same idea for the bottom X-axis strip (the frequency-label margin, below the plot).
//   'zoomLo' (left quarter) / 'zoomHi' (right quarter) → zoom that end
//   'pan' (middle) → shift the frequency window;  Shift → 'zoomSym'
function xAxisZone(e: PointerEvent | MouseEvent): FrequencyDragMode | null {
  if (!geoRef.value) return null;
  const rect = canvasEl.value!.getBoundingClientRect();
  const xIn = e.clientX - rect.left, yIn = e.clientY - rect.top;
  const { m, pw, ph } = geoRef.value;
  if (yIn < m.t + ph || xIn < m.l || xIn > m.l + pw) return null;
  if (e.shiftKey) return 'zoomSym';
  if (xIn <= m.l + 0.25 * pw) return 'zoomLo';
  if (xIn >= m.l + 0.75 * pw) return 'zoomHi';
  return 'pan';
}

function freqAt(clientX: number): number | null {
  if (!geoRef.value) return null;
  const { m, pw, axis } = geoRef.value;
  const rect = canvasEl.value!.getBoundingClientRect();
  const frac = (clientX - rect.left - m.l) / pw;
  if (frac < 0 || frac > 1) return null;
  return axis.at(frac);
}

// Per-panel view of the shared frequency selection — stats come from this panel's series
const localDragRange = computed(() => {
  void projectChanged.value;
  const range = project.value.dragRange.value;
  if (!range) return null;
  const { fLo, fHi } = range;
  return { fLo, fHi, stats: graph.rangeStats(fLo, fHi) ?? undefined };
});

function redraw() {
  if (!canvasEl.value) return;
  if (blocked.value || !viewPlot.value) { geoRef.value = null; return; }
  geoRef.value = drawOne(canvasEl.value, viewPlot.value, localDragRange.value ? null : effectiveF.value, readEl.value, localDragRange.value,
    props.classic ? PHONE_DRAW_STYLE : DESKTOP_DRAW_STYLE);
}

function onPointerDown(e: PointerEvent) {
  if (e.button !== 0 || !geoRef.value) return;
  // Y-axis strip → start a level pan/zoom drag (takes priority over the freq band).
  const zone = yAxisZone(e);
  if (zone) {
    const p = viewPlot.value!;
    yDrag = { mode: zone, startY: e.clientY, ph: geoRef.value.ph, axis: p.levelAxis };
    const el = e.currentTarget;
    if (el instanceof Element) el.setPointerCapture(e.pointerId);
    e.preventDefault();
    return;
  }
  // X-axis (frequency) strip → start a frequency pan/zoom drag.
  const xzone = xAxisZone(e);
  if (xzone) {
    xDrag = {
      mode: xzone, startX: e.clientX, pw: geoRef.value.pw,
      axis: graph.frequencyAxis(),
    };
    const el = e.currentTarget;
    if (el instanceof Element) el.setPointerCapture(e.pointerId);
    e.preventDefault();
    return;
  }
  const f = freqAt(e.clientX);
  if (f !== null) {
    project.value.dragRange.set(null); // clear previous selection
    dragOrigin = { clientX: e.clientX, f };
    const el = e.currentTarget;
    if (el instanceof Element) el.setPointerCapture(e.pointerId);
  }
}

// Apply the in-progress Y-axis drag → write a per-chart Y override (which viewPlot
// picks up and redraws).
function applyYDrag(e: PointerEvent) {
  const { mode, startY, axis, ph } = yDrag!;
  const next = axis.drag(mode, (e.clientY - startY) / ph);
  if (next) presentationState.yRanges[props.chartId] = { min: next.min, max: next.max };
}

// Apply the in-progress X-axis (frequency) drag → write the global sweep range
// (`presentationState.sweepRange`, shared across every open project).
function applyXDrag(e: PointerEvent) {
  const { mode, startX, axis, pw } = xDrag!;
  const next = axis.drag(mode, (e.clientX - startX) / pw);
  if (next) presentationState.sweepRange = { min: next.fmin, max: next.fmax };
}

function onPointerMove(e: PointerEvent) {
  e.preventDefault(); // prevent scroll/zoom on touch and stylus
  // Hint which axis strip is under the pointer and what a drag there will do:
  // directional resize arrows on the zoom ends, a grab hand in the pan middle.
  if (!yDrag && !xDrag && !dragOrigin && canvasEl.value) {
    const yz = yAxisZone(e), xz = xAxisZone(e);
    canvasEl.value!.style.cursor =
      yz === 'zoomTop' ? 'n-resize' : yz === 'zoomBot' ? 's-resize' : yz === 'zoomSym' ? 'ns-resize' : yz ? 'grab' :
      xz === 'zoomLo' ? 'w-resize' : xz === 'zoomHi' ? 'e-resize' : xz === 'zoomSym' ? 'ew-resize' : xz ? 'grab' : '';
  }
  if (yDrag && (e.buttons & 1)) { applyYDrag(e); return; }
  if (xDrag && (e.buttons & 1)) { applyXDrag(e); return; }
  if (dragOrigin && (e.buttons & 1)) {
    if (Math.abs(e.clientX - dragOrigin.clientX) >= 5) {
      const f2 = freqAt(e.clientX);
      if (f2 !== null) {
        const fLo = Math.min(dragOrigin.f, f2), fHi = Math.max(dragOrigin.f, f2);
        project.value.dragRange.set({ fLo, fHi });
        redraw();
      }
      return;
    }
  }
  if (project.value.cursorLocked.value || !geoRef.value) return;
  const { m, pw, axis } = geoRef.value;
  const rect = canvasEl.value!.getBoundingClientRect();
  const frac = (e.clientX - rect.left - m.l) / pw;
  if (frac < 0 || frac > 1) { if (project.value.cursorF.value !== null) project.value.cursorF.set(null); return; }
  project.value.cursorF.set(axis.at(frac));
}

function onPointerUp(e: PointerEvent) {
  if (yDrag) { yDrag = null; return; }
  if (xDrag) { xDrag = null; return; }
  if (!dragOrigin || e.button !== 0) { dragOrigin = null; return; }
  const wasDrag = Math.abs(e.clientX - dragOrigin.clientX) >= 5;
  dragOrigin = null;
  if (wasDrag) return; // leave selection visible; cleared on next pointerdown
  project.value.dragRange.set(null);
  const f = freqAt(e.clientX);
  if (f === null) return;
  graph.clickCursorAt(f);
}

// Double-click the Y-axis strip resets that chart's level scale to auto; double-click
// the X-axis strip resets the frequency range to the app default (NumberField.PLOT_RANGE_DEFAULT_HZ).
function onDblClick(e: MouseEvent) {
  if (yAxisZone(e)) resetY();
  else if (xAxisZone(e)) { presentationState.sweepRange = { min: NumberField.PLOT_RANGE_DEFAULT_HZ.min, max: NumberField.PLOT_RANGE_DEFAULT_HZ.max }; }
}

function onPointerLeave() {
  dragOrigin = null;
  // Don't clear the project's dragRange — selection persists across all panels
  if (!project.value.cursorLocked.value) project.value.cursorF.set(null);
}

function onPointerCancel() {
  dragOrigin = null; yDrag = null; xDrag = null;
  const p = project.value;
  p.dragRange.set(null);
  if (!p.cursorLocked.value) p.cursorF.set(null);
}

// ── context menu ──────────────────────────────────────────────
const ctxMenu = ref<{ visible: boolean; x: number; y: number; f: number | null }>({ visible: false, x: 0, y: 0, f: null });

function onContextMenu(e: MouseEvent) {
  e.preventDefault();
  const p = project.value;
  const f = p.cursorF.value ?? p.pinnedF.value;
  ctxMenu.value = { visible: true, x: e.clientX, y: e.clientY, f };
}

function closeMenu() { ctxMenu.value.visible = false; }

function snapAction(direction: SnapDirection, extremum: SnapExtremum) {
  const f = graph.snapFrequency(ctxMenu.value.f, direction, extremum);
  if (f !== null) {
    project.value.pinnedF.set(f);
    project.value.cursorLocked.set(true);   // hold the snapped point so hover doesn't override it
  }
  closeMenu();
}

function pinHere() {
  const f = ctxMenu.value.f;
  if (f) { project.value.pinnedF.set(f); project.value.cursorLocked.set(true); }
  closeMenu();
}

function jumpAction(f: number) {
  graph.jumpCursorTo(f);
  closeMenu();
}

function onDocKey(e: KeyboardEvent) {
  if (e.key === 'Escape' && ctxMenu.value.visible) closeMenu();
}

function onDocClick() {
  if (ctxMenu.value.visible) closeMenu();
}

let ro: ResizeObserver | undefined;
onMounted(() => {
  // Draw the mounted canvas before it can receive pointer input. The observer's first
  // notification is deferred, so a pointer move in that gap would have no plot geometry.
  redraw();
  // Deferred to the next frame: drawing resizes the canvas backing store, and a resize inside
  // the observer's own callback is the loop Chrome reports as an error (BUG_20261001).
  ro = new ResizeObserver(() => requestAnimationFrame(redraw));
  ro.observe(canvasEl.value!);
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onDocKey);
  // Canvas text is rasterized at draw time — a draw made before its font is in used a fallback
  // font. Redraw whenever a font finishes loading: a draw itself can start a font's download.
  document.fonts.addEventListener('loadingdone', redraw);
});
onUnmounted(() => {
  ro?.disconnect();
  document.fonts.removeEventListener('loadingdone', redraw);
  document.removeEventListener('click', onDocClick);
  document.removeEventListener('keydown', onDocKey);
});

const canvasStyles = computed(() => {
  const colors = presentationState.ui.chartColors;
  if (!colors) return {};
  const styles: Record<string, string> = {};
  if (colors.background) styles['--chart-bg-override'] = colors.background;
  if (colors.otherLines) styles['--chart-grid'] = colors.otherLines;
  if (colors.labels) styles['--chart-text'] = colors.labels;
  if (colors.xmaxLimit) styles['--chart-pelimit'] = colors.xmaxLimit;
  if (colors.cursor) {
    styles['--chart-cross'] = colors.cursor;
  }
  if (colors.selectedRange) {
    const range = graph.selectedRangeCss(colors.selectedRange);
    styles['--chart-band-line'] = range.edge;
    styles['--chart-band'] = range.fill;
  }
  return styles;
});

const yAxisOverlayStyle = computed<CSSProperties>(() => {
  if (!geoRef.value) return { display: 'none' };
  const { m, ph } = geoRef.value;
  return {
    position: 'absolute',
    left: '0',
    top: m.t + 'px',
    width: m.l + 'px',
    height: ph + 'px',
    touchAction: 'none',
    zIndex: 1,
  };
});

const xAxisOverlayStyle = computed<CSSProperties>(() => {
  if (!geoRef.value) return { display: 'none' };
  const { m, pw, ph } = geoRef.value;
  return {
    position: 'absolute',
    left: m.l + 'px',
    top: m.t + ph + 'px',
    width: pw + 'px',
    height: m.b + 'px',
    touchAction: 'none',
    zIndex: 1,
  };
});

watch([viewPlot, effectiveF, localDragRange, blocked, canvasStyles], redraw, { flush: 'post' });
</script>

<template>
  <slot name="band" :title="meta.name" :has-data="chartData !== null" :open-data="() => { dataOpen = true; }" />
  <div class="gpanel" :class="{ 'y-manual': !autoY, classic }" :data-y-range="yRangeLabel">
    <canvas ref="canvasEl"
            :style="canvasStyles"
            @pointerdown="onPointerDown"
            @pointerup="onPointerUp"
            @pointermove="onPointerMove"
            @pointerleave="onPointerLeave"
            @pointercancel="onPointerCancel"
            @dblclick="onDblClick"
            @contextmenu="onContextMenu" />
    <!-- Y-axis strip overlay (left margin) — intercepts vertical touch drags for Y-axis zoom/pan -->
    <div class="axis-overlay y-axis-overlay"
         :style="yAxisOverlayStyle"
         @pointerdown="onPointerDown"
         @pointerup="onPointerUp"
         @pointermove="onPointerMove"
         @pointerleave="onPointerLeave"
         @pointercancel="onPointerCancel"
         @dblclick="onDblClick" />
    <!-- X-axis strip overlay (bottom margin) — intercepts vertical touch drags on X-axis strip -->
    <div class="axis-overlay x-axis-overlay"
         :style="xAxisOverlayStyle"
         @pointerdown="onPointerDown"
         @pointerup="onPointerUp"
         @pointermove="onPointerMove"
         @pointerleave="onPointerLeave"
         @pointercancel="onPointerCancel"
         @dblclick="onDblClick" />
    <div v-if="!classic" class="gtitle">{{ meta.name }}<button v-if="chartData" type="button" class="gdata"
            title="Show this chart's data as a table, to copy or download as CSV" @click="dataOpen = true">Data</button><button v-if="chartData" type="button" class="gdata-all"
            title="Export all chart data" aria-label="Export every chart" @click="graph.exportAllChartData()">All</button>
      <label v-if="!blocked && !hideAutoY" class="gautoy"
             title="Auto Y: ticked, the Y axis rescales to fit the curves after every edit. Unticked, the Y axis stays at the range shown when you unticked it, and edits never rescale it; the range is this chart's Y-axis limit in Options, where Reset to auto-scale ticks this again.">
        <input type="checkbox" :checked="autoY" aria-label="Auto Y" @change="graph.setAutoY(inputChecked($event))">
        <span>Auto Y</span>
      </label>
    </div>
    <ChartDataDialog v-if="dataOpen && chartData" :data="chartData" :phone="classic === true" @close="dataOpen = false" />
    <div v-if="!blocked && chartWarning && (!warningsDismissed || dismissedWarning !== chartWarning)" class="gwarn gwarn-pill"
         :data-severity="primaryProblem?.severity ?? 'caution'" :title="warningTitle">
      <button type="button" class="gwarn-action" :aria-label="problemActionLabel" :aria-description="chartWarning" @click="openChartProblem">
        <span class="gwarn-icon" aria-hidden="true">⚠</span>
        <span class="gwarn-text">{{ chartWarning }}</span>
        <span class="chart-problem-label">{{ problemActionLabel }}</span>
      </button>
      <button type="button" class="gwarn-x" @click="dismissChartWarning" title="Dismiss warning">✕</button>
    </div>
    <div ref="readEl" class="gread"></div>
    <div v-if="blocked" class="gmsg" :data-severity="primaryProblem?.severity">
      <div class="gmsg-title">Can’t plot {{ meta.name }}</div>
      <div class="gmsg-foot">{{ blockText.fix }}</div>
      <button v-if="problems.length || blockText.canEditDriverParameters" type="button" class="gmsg-problem chart-problem-label" @click="openChartProblem">{{ problemActionLabel }}</button>
      <button v-if="blockText.canEditDriverParameters" type="button" class="gmsg-edit" @click="graph.editDriverParameters()">Edit driver parameters</button>
      <div v-if="blockText.summary" class="gmsg-summary">{{ blockText.summary }}</div>
      <div v-for="e in blockText.details" :key="e.field" class="gmsg-line">{{ e.text }}</div>
    </div>
  </div>

  <Teleport to="body">
    <div v-if="ctxMenu.visible"
         class="ctx-menu"
         :style="{ left: ctxMenu.x + 'px', top: ctxMenu.y + 'px' }"
         @click.stop>
      <div class="ctx-item" @click="pinHere" title="Place the marker at this frequency">Pin marker here</div>
      <div class="ctx-sep"></div>
      <div class="ctx-item" @click="snapAction('left',  'max')" title="Snap cursor left to the nearest peak (local maximum)">◄ Max to left</div>
      <div class="ctx-item" @click="snapAction('left',  'min')" title="Snap cursor left to the nearest trough (local minimum)">◄ Min to left</div>
      <div class="ctx-item" @click="snapAction('right', 'max')" title="Snap cursor right to the nearest peak (local maximum)">Max to right ►</div>
      <div class="ctx-item" @click="snapAction('right', 'min')" title="Snap cursor right to the nearest trough (local minimum)">Min to right ►</div>
      <template v-if="rolloffs.length">
        <div class="ctx-sep"></div>
        <template v-for="r in rolloffs" :key="r.label">
          <div v-if="r.f !== null" class="ctx-item" @click="jumpAction(r.f)"
               :title="`Move the cursor to ${r.label}`">Jump to {{ r.label }}</div>
          <div v-else class="ctx-item ctx-off"
               :title="`${r.label} is not reached: the response never falls that far`">Jump to {{ r.label }}</div>
        </template>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
canvas { touch-action: none; }

.gpanel { position: relative; container-type: inline-size; }
/* Classic phone page: no title on the chart, so a warning pill sits at the left edge. */
.gpanel.classic .gwarn-pill { left: 8px; max-width: calc(100% - 16px); }

.axis-overlay {
  pointer-events: auto;
}

/* "Data" opens the chart's data table: a small button after the title, inside the title's band. */
.gdata,
.gdata-all {
  pointer-events: auto;
  position: relative;
  vertical-align: top; /* keeps the title one 12 px line, inside the title's band */
  margin-left: 6px;
  padding: 0 4px;
  font: inherit;
  font-size: 9.5px;
  line-height: 10px;
  color: var(--chart-text, var(--mut));
  background: transparent;
  border: 1px solid currentColor;
  border-radius: 3px;
  cursor: pointer;
}
.gdata:hover, .gdata-all:hover { color: var(--fg); }
/* A finger needs a bigger target than the drawn button. */
@media (pointer: coarse) {
  .gdata::after, .gdata-all::after { content: ''; position: absolute; inset: -12px -10px; }
}

/* Auto Y switch: sits in the title row after the chart title and Data tag (QO278 option b). */
.gautoy {
  pointer-events: auto;
  position: relative;
  vertical-align: top;
  margin-left: 8px;
  display: inline-flex;
  align-items: center;
  gap: 2px;
  font-size: 9.5px;
  line-height: 10px;
  color: var(--chart-text, var(--mut));
  cursor: pointer;
  user-select: none;
}
.gautoy:hover { color: var(--fg); }
.gautoy input { margin: 0; width: 11px; height: 11px; cursor: pointer; }

/* Blocking message shown in place of the chart when the driver has no derivable
   value (a core T/S parameter is missing). Opaque so any stale curve is hidden. */
.gmsg {
  position: absolute;
  inset: 0;
  display: grid;
  grid-template-columns: minmax(0, max-content);
  justify-content: center;
  align-content: safe center;
  gap: 4px;
  padding: 12px;
  overflow-y: auto;
  text-align: left;
  overflow-wrap: anywhere;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 6px;
}
.gmsg-title { font-size: 13px; font-weight: 600; color: var(--fg); }
.gmsg-line, .gmsg-summary { font-size: 11px; color: var(--mut); line-height: 1.4; }
.gmsg-foot  { font-size: 15px; font-weight: 700; color: var(--fg); margin-bottom: 6px; }
.gmsg-edit { justify-self: start; max-width: 100%; margin-bottom: 4px; font-size: 14px; text-align: inherit; }
.classic .gmsg-edit { min-height: var(--mob-touch-min); }
.gmsg-problem { justify-self: start; }
.gmsg-problem::after { content: ''; position: absolute; inset: 0; }
.gmsg-edit { position: relative; }
[data-severity="error"] {
  --warning-bg: #fff0ee;
  --warning-border: #e14a42;
  --warning-text: #921c13;
  --warning-action: #b82e25;
}
[data-severity="caution"] {
  --warning-bg: #fff4d8;
  --warning-border: #c38a22;
  --warning-text: #674400;
  --warning-action: #795000;
}
.gmsg[data-severity] {
  background: var(--warning-bg);
  border-color: var(--warning-border);
}
.gmsg[data-severity] :is(.gmsg-title, .gmsg-foot, .gmsg-summary, .gmsg-line) {
  color: var(--warning-text);
  font-size: 14px;
}
.chart-problem-label {
  border: 0;
  border-radius: 4px;
  padding: 4px 8px;
  background: var(--warning-action, #555);
  color: #fff;
  font: 700 13px/1.3 var(--font-ui);
  cursor: pointer;
}
.gmsg-problem { min-height: 28px; }
.classic .gmsg-problem { min-height: var(--mob-touch-min); }
.chart-problem-label:hover, .gwarn-action:hover .chart-problem-label { filter: brightness(0.88); }
.gwarn-action {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.gwarn-action .chart-problem-label { flex: none; }
.gwarn-pill {
  position: absolute;
  left: 216px;
  top: 3px;
  max-width: calc(100% - 224px);
  display: flex;
  align-items: start;
  gap: 8px;
  padding: 6px 10px;
  color: var(--warning-text);
  background: var(--warning-bg);
  border: 1px solid var(--warning-border);
  border-radius: 3px;
  z-index: 3;
}
.gwarn-icon { flex: none; font-size: 14px; }
.gwarn-text { font-size: 14px; line-height: 1.3; overflow-wrap: anywhere; }
.gwarn-x {
  flex: none;
  padding: 4px;
  background: transparent;
  border: 0;
  color: inherit;
  cursor: pointer;
  line-height: 1;
}
@container (max-width: 490px) {
  .gpanel:not(.classic) .gwarn-pill { top: 22px; left: 5px; max-width: calc(100% - 10px); }
}
@container (max-width: 430px) {
  .gwarn-action { flex-wrap: wrap; gap: 4px 6px; }
  .gwarn-text { flex: 1 0 calc(100% - 30px); }
}
@container (max-width: 240px) {
  .gwarn-pill { padding: 5px 6px; }
  .gwarn-action { width: 100%; }
  .gwarn-icon { display: none; }
  .gwarn-text {
    flex-basis: 100%;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
  }
  .gwarn-action .chart-problem-label { flex-shrink: 1; margin-right: 19px; padding-inline: 5px; }
  .gwarn-x { position: absolute; right: 3px; bottom: 5px; }
}

.ctx-menu {
  position: fixed;
  z-index: 9999;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 5px;
  padding: 3px 0;
  min-width: 160px;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35);
  font-size: 12px;
  user-select: none;
}
.ctx-item {
  padding: 5px 14px;
  color: var(--fg);
  cursor: pointer;
}
.ctx-item:hover { background: var(--panel2); }
.ctx-off { color: var(--mut); cursor: default; }
.ctx-off:hover { background: transparent; }
.ctx-sep {
  height: 1px;
  background: var(--line);
  margin: 3px 0;
}
</style>
