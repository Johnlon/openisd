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

function inSentence(name: string): string {
  // Lower only the initial letter of a phrase, so the field symbols still match the editor.
  return name.length > 1 && /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
}

function driverRow(entry: BarEntry) {
  if (!entry.missing || entry.boxId === null) return {entry, title: entry.text, detail: ''};
  const name = driverFigureName(entry.boxId.slice('de-in-'.length));
  const value = inSentence(name.replace(/ \([^()]+\)$/, ''));
  // The editor retains the full set of calculation routes. In the chart, give one short route in readable field names.
  const inputs = entry.guidance?.routes[0]?.fields.map(field => inSentence(driverFigureName(field))) ?? [];
  const last = inputs.at(-1);
  const values = inputs.length > 1 ? inputs.slice(0, -1).join(', ') + ' and ' + last : last;
  const instruction = 'Enter the ' + value + ' from the datasheet.';
  const alternative = values === undefined ? '' : ' OpenISD can also calculate it from ' + values + '.';
  return {entry, title: name + ' is missing.', detail: instruction + alternative};
}

export function useRefusedChart(props: RefusedChartProps) {
  const bar = useProblemBarApi();
  const rows = computed<RefusedRow[]>(() => bar === null || props.caution ? [] : refusedChartRows(bar.chartEntries.value));
  const driverRows = computed(() => props.caution ? [] : (bar?.driverChartEntries.value ?? []).map(driverRow));
  const driverIntro = computed(() => {
    const missing = driverRows.value.filter(row => row.entry.missing).length;
    if (missing === 0) return '';
    return missing === 1 ? '1 missing driver value. Select it to open the Driver Editor.'
      : missing + ' missing driver values. Select one to open the Driver Editor.';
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
