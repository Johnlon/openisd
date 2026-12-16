import {computed, reactive, ref} from 'vue';
import {rangeStatsOf, TAB_META} from '@openisd/design/chart';
import type {ChartId, SweepResult} from '@openisd/design/engine';
import {NumberField} from '@openisd/design/fields';
import {readMeasurement} from '../logic/measurementCurve.js';
import {useApp} from '../logic/app.js';
import {useFocusedProject} from '../logic/focusedProjectContext.js';
import {ChartSelection} from './chartSelection.js';
import {useCompareOverlays} from './compareOverlays.js';
import {useGraphPanel} from './GraphPanel-hooks.js';

export interface ModernRange { min: number; max: number }
export interface ModernSeries {
  name: string;
  frequency: readonly number[];
  values: readonly number[];
  color: string;
  dashed?: boolean;
}

function peak(values: number[], sweep: SweepResult, range: ModernRange): number | null {
  return rangeStatsOf({xs: sweep.fs, ys: values, name: '', color: ''}, range.min, range.max)?.peak ?? null;
}

export function useModernCharts() {
  const {appState, presentation, engine, designIO} = useApp();
  const project = useFocusedProject();
  const selection = new ChartSelection(appState.focusedProject, appState.projectChanged, engine.box);
  const {openCharts, chartItems} = selection;
  const chartId = computed(() => openCharts.value[0] ?? engine.box.defaultChart);
  const type = computed(() => {
    void appState.projectChanged.value;
    return project.value.box.boxType.value;
  });
  const range = computed(() => ({min: appState.syncedP.value.fmin, max: appState.syncedP.value.fmax}));
  const shortNames: Partial<Record<ChartId,string>> = {
    SPL: 'SPL', TFMag: 'Response', Excursion: 'Excursion', Zmag: 'Impedance', MaxSPL: 'Max SPL',
    FrontPort: 'Front port speed', RearPort: 'Rear port speed', PRExcursion: 'Radiator excursion', IntraPort: 'Inter-chamber speed',
  };
  function shortName(id: ChartId) {
    return id === 'RearPort' && type.value === 'vented' ? 'Port speed' : shortNames[id] ?? TAB_META[id].name;
  }
  const shortcuts = computed(() => {
    const ids: ChartId[] = ['SPL', 'TFMag', 'Excursion', 'Zmag'];
    if (type.value === 'sealed') ids.push('MaxSPL');
    else ids.push('FrontPort', 'RearPort', 'IntraPort', 'PRExcursion');
    return ids.filter(id => chartItems.value.some(item => item.tab === id));
  });
  const overlays = useCompareOverlays(engine.simulation, project, appState, presentation);
  const graph = useGraphPanel(reactive({
    chartId,
    overlays,
    primaryColor: '#127870',
  }), engine);
  const measurements = presentation.measurementCurves;
  const measurementError = ref('');
  async function addMeasurement(file: File) {
    measurementError.value = '';
    try {
      measurements.push(readMeasurement(file.name, await file.text()));
    } catch (error) {
      measurementError.value = error instanceof Error ? error.message : String(error);
    }
  }

  const plot = graph.viewPlot;
  const series = computed<ModernSeries[]>(() => (plot.value?.series ?? []).filter(s => !s.phantom && !s.reference)
    .map(s => ({name: s.name, frequency: s.xs, values: s.ys, color: s.color, dashed: s.dash})));
  const reference = computed(() => {
    const line = plot.value?.series.find(s => s.reference && s.ys.every(y => y === s.ys[0]));
    return line ? {value: line.ys[0], label: line.lineLabel ?? line.name} : undefined;
  });
  const levelAxis = computed(() => graph.autoY.value && !plot.value?.logy ? undefined : plot.value?.levelAxis);
  const data = graph.chartData;
  const metrics = computed(() => {
    void appState.projectChanged.value;
    const sweep = appState.curvesData.value;
    const f3 = sweep ? project.value.rolloffFreq(sweep, 3) : null;
    const cone = sweep ? peak(sweep.exc, sweep, range.value) : null;
    const common = [{label: 'Low-end reach · F3', value: f3, unit: NumberField.PLOT_FMAX_HZ.unitLabel(), decimals: 1},
      {label: 'Peak cone travel', value: cone, unit: TAB_META.Excursion.unit, decimals: 2}];
    if (type.value === 'sealed') return [...common, {label: 'System Qtc', value: project.value.box.sealed.q_tc.value, unit: '', decimals: 3}];
    if (type.value === 'box-passive-radiator') return [...common,
      {label: 'Peak radiator travel', value: sweep ? peak(sweep.excPR, sweep, range.value) : null, unit: TAB_META.PRExcursion.unit, decimals: 2}];
    return [...common, {label: 'Peak port speed', value: sweep ? peak(sweep.pv, sweep, range.value) : null, unit: TAB_META.RearPort.unit, decimals: 1}];
  });
  function chooseGraph(event: Event) {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const value = event.target.value;
    const item = chartItems.value.find(({tab}) => tab === value);
    if (item) selection.showOnly(item.tab);
  }
  function chooseRange(event: Event) {
    if (!(event.target instanceof HTMLSelectElement)) return;
    const max = Number(event.target.value);
    if ([300, 1000, 20000].includes(max)) presentation.sweepRange = {min: 10, max};
  }
  function chooseComparison(event: Event, index: number) {
    const other = appState.openProjects()[index];
    if (other && event.target instanceof HTMLInputElement) appState.setTraceVisible(other, event.target.checked);
  }
  const comparisons = computed(() => {
    void appState.projectChanged.value;
    void appState.traceVisibilityRevision.value;
    return appState.openProjects().flatMap((other, index) => other === project.value ? []
      : [{index, name: appState.projectDisplayName(other), visible: appState.isTraceVisible(other)}]);
  });
  function exportCsv() {
    if (data.value) designIO.downloadChartData(data.value);
  }

  function toggleBaseline() {
    if (appState.pinnedBaseline.value) appState.clearBaseline();
    else appState.pinBaseline();
  }
  const drive = computed(() => {
    void appState.projectChanged.value;
    return project.value.driveVoltage_V;
  });

  return {drive, voltageField: NumberField.SIGNAL_DRIVEV_V, pinnedBaseline: appState.pinnedBaseline, toggleBaseline, graph, chartId, chartItems, shortcuts, shortName, range, series, reference, levelAxis, data, metrics, measurements,
    measurementError, comparisons, showOnly: (id: ChartId) => selection.showOnly(id), chooseGraph, chooseRange,
    chooseComparison, addMeasurement, exportCsv, exportAcousticCurve: designIO.exportAcousticCurve};
}
