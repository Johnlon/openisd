import {NumberField} from '@openisd/design/fields';
import {computed} from 'vue';
import {useProblemBarApi} from './problemBar.js';
import {refusedChartRows, type BarEntry, type RefusedRow} from '../logic/problemBar.js';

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
  const field = NumberField.named(key);
  return driverFigureNames[key] ?? field?.description.split('\n', 1)[0] ?? key;
}

function fieldSymbol(key: string): string {
  if (key === 'no') return 'η0';
  if (key === 'SPLref_dB') return 'calculated reference SPL';
  return NumberField.named(key)?.label ?? key;
}

function driverRow(entry: BarEntry) {
  if (!entry.missing || entry.boxId === null) return {entry, title: entry.text, fieldName: '', routes: []};
  const key = entry.boxId.slice('de-in-'.length);
  const routes = [...new Set((entry.guidance?.routes ?? []).map(({fields}) => {
    const symbols = fields.map(fieldSymbol);
    return symbols.length < 2 ? symbols.join('') : symbols.slice(0, -1).join(', ') + ' & ' + symbols.at(-1);
  }).filter(Boolean))];
  const title = 'Enter ' + fieldSymbol(key) + (routes.length === 0 ? '' : ' or enter values it can be calculated from');
  return {entry, title, fieldName: driverFigureName(key), routes};
}

export function useRefusedChart(props: RefusedChartProps) {
  const bar = useProblemBarApi();
  const rows = computed<RefusedRow[]>(() => bar === null || props.caution ? [] : refusedChartRows(bar.chartEntries.value));
  const driverRows = computed(() => props.caution ? [] : (bar?.driverChartEntries.value ?? []).map(driverRow));
  const driverIntro = computed(() => {
    const missing = driverRows.value.filter(row => row.entry.missing).length;
    if (missing === 0) return '';
    return missing === 1 ? '1 missing driver value' : missing + ' missing driver values';
  });
  const plain = computed<readonly string[]>(() => rows.value.length > 0 || props.caution || driverRows.value.length > 0 ? [] : props.sentences ?? []);
  const cautionRow = computed(() => props.caution ?? '');
  const listed = computed(() => rows.value.length + plain.value.length + driverRows.value.length > 0 || cautionRow.value !== '');
  return {
    rows, plain, listed, cautionRow, driverRows, driverIntro,
    openEntry: (entry: BarEntry): void => { bar?.open(entry); },
    openCaution: (): void => { bar?.goToPlace('DriverEditor'); },
    open: (row: RefusedRow): void => { bar?.open(row.entry); },
  };
}
