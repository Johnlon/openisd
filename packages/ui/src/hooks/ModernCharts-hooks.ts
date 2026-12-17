import {computed, reactive, ref} from 'vue';
import {designSummary, TAB_META} from '@openisd/design/chart';
import type {ChartId} from '@openisd/design/engine';
import {NumberField, toDisplay, unitFor} from '@openisd/design/fields';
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

export const priorities = {
  balanced: 'Balanced', bass: 'Deep bass', output: 'Maximum output',
  compact: 'Compact box', shape: 'Response shape', amp: 'Amplifier load',
};
export type ModernPriority = keyof typeof priorities;

export function useModernCharts(initialPriority: ModernPriority = 'balanced') {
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
  const priority = ref<ModernPriority>(initialPriority);
  const shortcuts = computed(() => {
    const ports: ChartId[] = ['FrontPort', 'RearPort', 'IntraPort', 'PRExcursion'];
    const choices: Record<keyof typeof priorities, ChartId[]> = {
      balanced: ['SPL', 'TFMag', 'Excursion', 'Zmag', ...ports],
      bass: ['TFMag', 'SPL', 'Excursion', 'GD'],
      output: ['MaxSPL', 'MaxPwr', 'SPL', 'Excursion', ...ports],
      compact: ['TFMag', ...ports, 'Excursion', 'SPL'],
      shape: ['TFMag', 'GD', 'Phase', 'SPL'],
      amp: ['Zmag', 'Zph', 'VA', 'MaxPwr'],
    };
    const ids = choices[priority.value];
    if (type.value === 'sealed' && priority.value === 'balanced') ids.push('MaxSPL');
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
    const p = project.value;
    const values = sweep && designSummary(sweep, appState.maxData.value, p.splGraphIsXmaxLimited.value);
    const hz = NumberField.PLOT_FMAX_HZ.unitLabel();
    const level = TAB_META.SPL.unit;
    function metric(label: string, v: number | null | undefined, unit: string, decimals = 1) {
      return {label, value: v ?? null, unit, decimals};
    }
    const f10 = metric('F10', sweep && p.rolloffFreq(sweep, 10), hz);
    const spl30 = metric('SPL at 30 ' + hz, values?.spl30, level);
    const spl50 = metric('SPL at 50 ' + hz, values?.spl50, level);
    const cone = metric('Peak travel', values?.cone, TAB_META.Excursion.unit, 2);
    const z = metric('Min impedance', values?.minimumZ, TAB_META.Zmag.unit, 2);
    const delay = metric('Delay at 50 ' + hz, values?.delay, TAB_META.GD.unit);
    const limit = type.value === 'sealed' ? z : type.value === 'box-passive-radiator'
      ? metric('Peak PR travel', values?.radiator, TAB_META.PRExcursion.unit, 2)
      : metric('Peak port speed', values?.speed, TAB_META.RearPort.unit);
    switch (priority.value) {
      case 'bass': {
        const xmax = p.driver.specs.Xmax_m.value;
        const percent = unitFor('percent', 'pct');
        const used = values?.cone != null && xmax != null && xmax > 0
          ? toDisplay(percent, values.cone / NumberField.XMAX_M.toDisplay(xmax, TAB_META.Excursion.unit)) : null;
        return [f10, spl30, used == null ? cone : metric('Xmax used', used, percent.label, 0)];
      }
      case 'output': return [metric('Max at 50 ' + hz, values?.max50, level), spl50, cone];
      case 'amp': return [z, metric('Peak load', values?.peakVA, TAB_META.VA.unit), spl50];
      case 'shape': return [metric('40–100 ' + hz + ' span', values?.ripple, level), delay, f10];
      case 'compact': {
        const lengths = p.box.ventPortsOf(type.value).flatMap(port => port.vent.length_m.value ?? []);
        const field = NumberField.VENT_L_CM;
        const token = field.unitTokenFor(presentation.ui.unitTokens ?? {});
        const size = lengths.length ? metric('Longest port', field.toDisplay(Math.max(...lengths), token), field.unitLabel(token)) : cone;
        return [size, spl30, limit];
      }
      case 'balanced': return [metric('Peak SPL', values?.peakSpl, level), cone, limit];
    }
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
  const driveLevel = computed(() => {
    void appState.projectChanged.value;
    return {watts: project.value.powerDrive_W.value, volts: project.value.driveVoltage_V.value};
  });
  return {priority, priorities, driveLevel, pinnedBaseline: appState.pinnedBaseline, toggleBaseline, graph, chartId, chartItems, shortcuts, shortName, range, series, reference, levelAxis, data, metrics, measurements,
    measurementError, comparisons, showOnly: (id: ChartId) => selection.showOnly(id), chooseGraph, chooseRange,
    chooseComparison, addMeasurement, exportCsv, exportAcousticCurve: designIO.exportAcousticCurve};
}

export function useModernDriveControls() {
  const {appState} = useApp();
  const project = useFocusedProject();
  const drive = computed(() => {
    void appState.projectChanged.value;
    return project.value.driveVoltage_V;
  });

  const power = computed(() => {
    void appState.projectChanged.value;
    return project.value.powerDrive_W;
  });
  return {power, drive};
}
