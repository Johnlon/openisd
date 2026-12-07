/**
 * `RefusedChart.vue`'s hook: the rows a chart that cannot be drawn lists. They are the bottom bar's own
 * entries (so the two never disagree), each a button that does what the bar's click does. Without a bar around,
 * or with no sentence in it, `sentences` are listed as plain rows.
 */
import {computed} from 'vue';
import {useProblemBarApi} from './problemBar.js';
import {refusedChartRows, type BarEntry, type RefusedRow} from '../logic/problemBar.js';

export interface RefusedChartProps {
  sentences?: readonly string[];
  reason?: string;
  /** A caution that leaves the chart without a curve: one amber row that opens the driver editor, like the bar's driver-figure sentence. */
  caution?: string;
  phone?: boolean;
}

/**
 * How many driver problems the chart area lists before "and N more". Each blank figure lists its ways to put it right
 * one per line (up to seven lines, in two columns beside a desktop chart), and the 800 x 600 chart area, about 367 px high, holds one.
 */
export const REFUSED_CHART_PROBLEMS = 1;

export function useRefusedChart(props: RefusedChartProps) {
  const bar = useProblemBarApi();
  const rows = computed<RefusedRow[]>(() => bar === null || props.caution ? [] : refusedChartRows(bar.chartEntries.value));
  const driverProblem = computed(() => props.caution ? null : bar?.driverProblem.value ?? null);
  const driverEntries = computed<BarEntry[]>(() => driverProblem.value === null || bar === null ? [] : bar.entries.value.filter(entry => entry.boxId?.startsWith('de-in-')));
  const driverShown = computed(() => driverEntries.value.slice(0, REFUSED_CHART_PROBLEMS));
  const driverMore = computed(() => driverEntries.value.length - driverShown.value.length);
  const plain = computed<readonly string[]>(() => rows.value.length > 0 || props.caution || driverProblem.value !== null ? [] : props.sentences ?? []);
  const cautionRow = computed(() => props.caution ?? '');
  const listed = computed(() => rows.value.length + plain.value.length > 0 || cautionRow.value !== '' || driverProblem.value !== null);
  return {rows, plain, listed, cautionRow, driverProblem, driverShown, driverMore, openEntry: (entry: BarEntry): void => { bar?.open(entry); }, viewProblems: (): void => { if (driverProblem.value !== null) bar?.open(driverProblem.value); }, openCaution: (): void => { bar?.goToPlace('DriverEditor'); }, open: (row: RefusedRow): void => { bar?.open(row.entry); }};
}
