import {NumberField} from '@openisd/design/fields';
import {computed} from 'vue';
import {useProblemBarApi} from './problemBar.js';
import {refusedChartRows, type BarEntry} from '../logic/problemBar.js';

export interface RefusedChartProps {
  sentences?: readonly string[];
  reason?: string;
  /** A caution that leaves the chart without a curve and opens the driver editor. */
  caution?: string;
  phone?: boolean;
}

const driverFigureNames: Readonly<Record<string, string>> = {
  Fs_hz: 'Free-air resonance (Fs)',
  Vas_m3: 'Equivalent air volume (Vas)',
  Re_ohm: 'DC voice coil resistance (Re)',
  Sd_m2: 'Effective cone area (Sd)',
  Dd_m: 'Effective cone diameter (Dd)',
  Qes: 'Electrical quality factor (Qes)',
  Qms: 'Mechanical quality factor (Qms)',
  Qts: 'Total quality factor (Qts)',
  SPL_dB: '1 W sensitivity (SPL)',
  USPL_dB: 'Voltage sensitivity (USPL)',
  Mms_kg: 'Moving mass (Mms)',
  Cms_m_per_N: 'Suspension compliance (Cms)',
  Rms_kg_per_s: 'Suspension losses (Rms)',
  no: 'Driver efficiency (η0)',
};

function driverFigureName(key: string): string {
  const field = NumberField.BY_KEY.get(key);
  return driverFigureNames[key] ?? field?.description.split('\n', 1)[0] ?? key;
}

function fieldSymbol(key: string): string {
  if (key === 'no') return 'η0';
  if (key === 'SPLref_dB') return 'calculated reference SPL';
  return NumberField.BY_KEY.get(key)?.label ?? key;
}

interface ChartProblem {
  title: string;
  fieldName?: string;
  action?: string;
  open?: () => void;
  routes?: readonly string[];
  missing?: boolean;
  caution?: boolean;
}

function driverRow(entry: BarEntry, open: () => void): ChartProblem {
  if (!entry.missing || entry.boxId === null) return {title: entry.text, action: 'Show field', open};
  const key = entry.boxId.slice('de-in-'.length);
  const symbol = fieldSymbol(key);
  const routes = [...new Set((entry.guidance?.routes ?? []).map(({fields}) => {
    const symbols = fields.map(fieldSymbol);
    return symbols.length < 2 ? symbols.join('') : symbols.slice(0, -1).join(', ') + ' & ' + symbols.at(-1);
  }).filter(Boolean))];
  return {title: symbol + ' is missing', action: 'Enter ' + symbol, fieldName: driverFigureName(key), missing: true, routes, open};
}

export function useRefusedChart(props: RefusedChartProps) {
  const bar = useProblemBarApi();
  const problems = computed<ChartProblem[]>(() => {
    if (props.caution) return [{title: props.caution, caution: true, action: 'Open driver editor', open: () => bar?.goToPlace('DriverEditor')}];
    if (bar) {
      const rows = [
        ...refusedChartRows(bar.chartEntries.value).map(row => ({
          title: row.text, action: 'Show field', open: () => bar.open(row.entry),
        })),
        ...bar.driverChartEntries.value.map(entry => driverRow(entry, () => bar.open(entry))),
      ];
      if (rows.length) return rows;
    }
    return (props.sentences ?? []).map(title => ({title}));
  });
  const heading = computed(() => {
    const rows = problems.value;
    if (rows.length && rows.every(row => row.missing)) return rows.length === 1 ? '1 missing driver value' : rows.length + ' missing driver values';
    return 'Can’t draw this chart';
  });
  return {problems, heading};
}
