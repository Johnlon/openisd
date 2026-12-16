import {measurementSeries} from '../logic/measurementCurve.js';
import {usableLevelRange} from '../logic/plotWindow.js';
import type {InjectionKey, Ref} from 'vue';
import {useApp} from '../logic/app.js';
import {computed, ref, watch} from 'vue';
import {useFeatureUse, usePerf} from './telemetryContext.js';
import {useFocusedProject} from '../logic/focusedProjectContext.js';
import {
  buildPlotData, ChartData, type ChartEngineAreas, referenceLineColors, selectedRangeCss, type Design, DPAL, FrequencyAxis, type PlotData, rangeStatsOf, type RangeStats, type Rolloff,
  type SnapDirection, type SnapExtremum, snapFrequency, TAB_META,
} from '@openisd/design/chart';
import type {ChartId, DriverError} from '@openisd/design/engine';
import {plainSentence} from '../logic/problemBar.js';
import {blockedChartText} from '@openisd/design/fields';

export interface GraphPanelProps {
  chartId: ChartId;
  bare?: boolean;
  primaryColor?: string;
  overlays?: Design[];
  /** True drops the chart's Auto Y switch (the mobile skin while What-if? is closed). */
  hideAutoY?: boolean;
  classic?: boolean;
}

export interface GraphPanelAPI {
  readonly meta: Readonly<Ref<(typeof TAB_META)[ChartId]>>;
  readonly selectedRangeCss: typeof selectedRangeCss;
  readonly currentDesign: Readonly<Ref<Design>>;
  readonly plotData: Readonly<Ref<PlotData | null>>;
  readonly blocked: Readonly<Ref<boolean>>;
  /** The sentences of the errors that stop this chart, for when the shell's bar is not there to list them. */
  readonly blockSentences: Readonly<Ref<readonly string[]>>;
  /** Why an unblocked chart has nothing to draw; '' when it draws. */
  readonly emptyReason: Readonly<Ref<string>>;
  /** This chart has no curve because nothing gives it a limit (a caution, not an error): the sentence saying so; '' otherwise. */
  readonly limitNotice: Readonly<Ref<string>>;
  readonly blockText: Readonly<Ref<ReturnType<typeof blockedChartText>>>;
  readonly warnings: Readonly<Ref<DriverError[]>>;
  readonly warningsDismissed: Readonly<Ref<boolean>>;
  /** The plot as drawn: `plotData` with this chart's Y-axis override applied, when it has one. */
  readonly viewPlot: Readonly<Ref<PlotData | null>>;
  /** The plotted curves as a text table; null with no plot. */
  readonly chartData: Readonly<Ref<ChartData | null>>;
  /** True while this chart has no Y-axis override, so its Y axis fits the data. */
  readonly autoY: Readonly<Ref<boolean>>;
  /** The drawn Y range as axis labels, `min to max`; empty with no plot. */
  readonly yRangeLabel: Readonly<Ref<string>>;

  /** Every chart of the project, whatever is on screen, as one ZIP of CSV files plus the project file. */
  exportAllChartData(): void;
  editDriverParameters(): void;
  dismissWarnings(): void;
  /** Off stores the Y range drawn now as this chart's override, so later data changes never
   *  rescale it; on removes the override. */
  setAutoY(on: boolean): void;
  /** The frequency axis as the sweep range sets it now — the starting point of an axis drag. */
  frequencyAxis(): FrequencyAxis;
  /** Ripple, peak and trough of this chart's trace between two frequencies; null with no trace. */
  rangeStats(fLo: number, fHi: number): RangeStats | null;
  /** A click on the chart at `f`: locks the cursor there; while locked, a click near the pinned
   *  point unlocks it, and a click elsewhere moves the cursor there unlocked. */
  clickCursorAt(f: number): void;
  /** The current trace's F3 and F10 on the transfer function chart; empty elsewhere or with no plot. */
  readonly rolloffs: Readonly<Ref<readonly Rolloff[]>>;
  /** Moves the cursor to `f` and locks it there, whatever its state before. */
  jumpCursorTo(f: number): void;
  /** The peak or trough of this chart's trace nearest `f` on one side; null when none. */
  snapFrequency(f: number | null, direction: SnapDirection, extremum: SnapExtremum): number | null;
}

export const GraphPanelKey: InjectionKey<GraphPanelAPI> = Symbol('GraphPanelAPI');

/** `chartEngine`: the simulation and environment areas the curves read — the app facade's
 *  engine, handed in by the component rather than reached for here. */
export function useGraphPanel(props: GraphPanelProps, chartEngine: ChartEngineAreas): GraphPanelAPI {
  const {appState, presentation: presentationState, designIO, selection} = useApp();
  const {allIssues, curvesData, driverName, maxData, openProjects, syncedP} = appState;
  const project = useFocusedProject();
  const featureUse = useFeatureUse();
  const perf = usePerf();
  const overlayDesigns = computed(() => props.overlays ?? []);

  const meta = computed(() => TAB_META[props.chartId]);

  const currentDesign = computed<Design>(() => ({
    driver: project.value.driver.specs.sweepDriver(),
    box: project.value.box.boxType.value,
    P: syncedP.value,
    curves: curvesData.value,
    maxCurves: maxData.value ?? undefined,
    standIn: allIssues.value.some(issue => issue.standIn === true),
    // The compare-overlay legend prefixes each trace with its design's name (`series.ts`,
    // `buildPlotData`) — this project's own real name/driver, not the literal word "Current".
    name: project.value.name.value || driverName.value,
    color: props.primaryColor || DPAL[0],
    // Legend/draw order follows the sidebar's project list order, not "current first".
    sortIndex: openProjects().indexOf(project.value),
  }));

  const plot = computed(() =>
    buildPlotData(
      chartEngine,
      props.chartId,
      syncedP.value.fmin,
      syncedP.value.fmax,
      currentDesign.value,
      overlayDesigns.value,
      allIssues.value,
      { bare: props.bare, primaryColor: props.primaryColor, referenceLines: referenceLineColors(presentationState.ui.chartColors) }
    )
  );

  const plotData = computed(() => {
    const data = plot.value.value;
    if (!data) return null;
    const measured = measurementSeries(presentationState.measurementCurves, props.chartId);
    return measured.length ? {...data, series: [...data.series, ...measured]} : data;
  });
  const chartData = computed(() => plotData.value ? ChartData.of(meta.value.name, plotData.value) : null);
  const blockErrors = computed(() => plot.value.errors.filter(e => e.level === 'error'));
  const blocked = computed(() => blockErrors.value.length > 0);
  const blockSentences = computed(() => blockErrors.value.map(e => /[.!?]$/.test(e.message.trim()) ? e.message.trim() : `${e.message.trim()}.`));
  const emptyReason = computed(() => {
    if (blocked.value || plotData.value !== null) return '';
    const name = meta.value.name;
    if (!currentDesign.value.driver || !currentDesign.value.curves) return `There is nothing to draw on ${name} yet: the curves are still being calculated.`;
    if ((props.chartId === 'MaxSPL' || props.chartId === 'MaxPwr') && currentDesign.value.maxCurves === undefined) return `There are no maximum-level curves to draw on ${name} yet.`;
    return `This enclosure type has no ${name} chart.`;
  });
  const limitNotice = computed(() => {
    const unbounded = plot.value.errors.find(e => e.level === 'warn' && (e.field === 'maxspl' || e.field === 'maxpwr') && e.chartFix !== undefined);
    return blocked.value || unbounded === undefined ? '' : plainSentence(unbounded, props.classic === true);
  });
  const warnings = computed(() =>
    blocked.value ? [] : plot.value.errors.filter(e => e.level === 'warn')
  );

  const warningsDismissed = ref(false);
  watch([project, warnings], ([nextProject, nextWarnings], [previousProject, previousWarnings]) => {
    const same = nextProject === previousProject && nextWarnings.length === previousWarnings.length &&
      nextWarnings.every((warning, index) => {
        const previous = previousWarnings[index];
        return warning.field === previous.field && warning.message === previous.message &&
          warning.standIn === previous.standIn && warning.chartFix?.desktop === previous.chartFix?.desktop &&
          warning.chartFix?.phone === previous.chartFix?.phone && warning.chartFix?.summary === previous.chartFix?.summary;
      });
    if (!same) warningsDismissed.value = false;
  });

  function dismissWarnings() {
    warningsDismissed.value = true;
  }

  const yOverride = computed(() => presentationState.yRanges[props.chartId] ?? null);
  const viewPlot = computed<PlotData | null>(() => {
    const p = plotData.value;
    const ov = yOverride.value;
    const axis = p && ov && usableLevelRange(props.chartId, ov) ? p.levelAxis.overridden(ov.min, ov.max) : null;
    return p && axis ? {...p, ymin: axis.min, ymax: axis.max, levelAxis: axis} : p;
  });
  watch(viewPlot, plot => { if (plot !== null) perf.chartDrawn(); }, {immediate: true, flush: 'post'});
  const autoY = computed(() => yOverride.value === null);
  const yRangeLabel = computed(() => {
    const axis = viewPlot.value?.levelAxis;
    return axis ? `${axis.tickLabel(axis.min)} to ${axis.tickLabel(axis.max)}` : '';
  });

  function setAutoY(on: boolean): void {
    if (on) { delete presentationState.yRanges[props.chartId]; return; }
    const axis = viewPlot.value?.levelAxis;
    if (axis) presentationState.yRanges[props.chartId] = {min: axis.min, max: axis.max};
  }

  function frequencyAxis(): FrequencyAxis {
    return new FrequencyAxis(syncedP.value.fmin, syncedP.value.fmax);
  }

  function rangeStats(fLo: number, fHi: number): RangeStats | null {
    const series = plotData.value?.series ?? [];
    const s = series.find(x => x.current && !x.dash && !x.phantom)
      ?? series.find(x => !x.dash && !x.phantom);
    return s ? rangeStatsOf(s, fLo, fHi) : null;
  }

  function snapFrequencyOnTrace(f: number | null, direction: SnapDirection, extremum: SnapExtremum): number | null {
    const series = plotData.value?.series ?? [];
    const s = series.find(x => x.current && !x.dash && !x.phantom)
      ?? series.find(x => !x.dash && !x.phantom);
    return s ? snapFrequency(s.xs, s.ys, f, direction, extremum) : null;
  }

  const rolloffs = computed<readonly Rolloff[]>(() => plotData.value?.rolloffs ?? []);

  function jumpCursorTo(f: number): void {
    const p = project.value;
    p.pinnedF.set(f);
    p.cursorF.set(f);
    p.cursorLocked.set(true);
  }

  function clickCursorAt(f: number): void {
    const p = project.value;
    const pinnedF = p.pinnedF.value;
    if (p.cursorLocked.value && pinnedF !== null && frequencyAxis().isNear(f, pinnedF)) {
      p.cursorLocked.set(false);
    } else if (p.cursorLocked.value) {
      p.pinnedF.set(f);
      p.cursorF.set(f);
      p.cursorLocked.set(false);
    } else {
      p.pinnedF.set(f);
      p.cursorF.set(f);
      p.cursorLocked.set(true);
    }
  }

  return {
    meta,
    selectedRangeCss,
    currentDesign,
    plotData,
    blocked,
    blockSentences, emptyReason, limitNotice,
    blockText: computed(() => blockedChartText(blockErrors.value, props.classic === true)),
    warnings,
    warningsDismissed,
    viewPlot,
    chartData,
    autoY,
    yRangeLabel,
    dismissWarnings,
    exportAllChartData: () => designIO.downloadAllChartData(),
    editDriverParameters: () => {
      featureUse.feature('driver_editor');
      selection.editProjectDriver(false);
    },
    setAutoY,
    frequencyAxis,
    clickCursorAt,
    rolloffs,
    jumpCursorTo,
    rangeStats,
    snapFrequency: snapFrequencyOnTrace,
  };
}
