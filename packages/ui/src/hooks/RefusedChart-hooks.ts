/**
 * `RefusedChart.vue`'s hook: the rows a chart that cannot be drawn lists. They are the bottom bar's own
 * entries (so the two never disagree), each a button that does what the bar's click does. Without a bar around,
 * or with no sentence in it, `sentences` are listed as plain rows.
 */
import {computed} from 'vue';
import {useProblemBarApi} from './problemBar.js';
import {refusedChartRows, type RefusedRow} from '../logic/problemBar.js';

export interface RefusedChartProps {
  sentences?: readonly string[];
  reason?: string;
  phone?: boolean;
}

export function useRefusedChart(props: RefusedChartProps) {
  const bar = useProblemBarApi();
  const rows = computed<RefusedRow[]>(() => bar === null ? [] : refusedChartRows(bar.entries.value));
  const plain = computed<readonly string[]>(() => rows.value.length > 0 ? [] : props.sentences ?? []);
  const listed = computed(() => rows.value.length + plain.value.length > 0);
  return {rows, plain, listed, open: (row: RefusedRow): void => { bar?.open(row.entry); }};
}
