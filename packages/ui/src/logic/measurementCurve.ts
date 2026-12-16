import type {ChartId} from '@openisd/design/engine';
import type {Series} from '@openisd/design/chart';

export interface Measurement {
  kind: 'SPL' | 'Zmag';
  series: Series;
  phase: number[];
}

export function readMeasurement(name: string, text: string): Measurement {
  const points = new Map<number, [number, number]>();
  for (const line of text.split(/\r?\n/)) {
    const [frequency, value, phase = NaN] = line.trim().split(/[\s,;]+/).map(Number);
    if (frequency > 0 && Number.isFinite(frequency) && Number.isFinite(value)) points.set(frequency, [value, phase]);
  }
  const xs = [...points.keys()].sort((a, b) => a - b);
  if (xs.length < 2) throw new Error('A measurement needs at least two rows of frequency and value.');
  const values = xs.map(x => points.get(x)!);
  return {
    kind: /\.zma$/i.test(name) ? 'Zmag' : 'SPL',
    series: {name, xs, ys: values.map(([y]) => y), color: '#985993', dash: true},
    phase: values.map(([, phase]) => phase),
  };
}

export function measurementSeries(measurements: readonly Measurement[], chart: ChartId): Series[] {
  return measurements.flatMap(({kind, series, phase}) => {
    if (chart === kind) return [series];
    const phaseChart = kind === 'SPL' ? 'Phase' : 'Zph';
    return chart === phaseChart && phase.some(Number.isFinite) ? [{...series, ys: phase}] : [];
  });
}
