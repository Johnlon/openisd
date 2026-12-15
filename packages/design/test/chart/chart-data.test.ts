import {describe, it, expect} from 'vitest';
import {ChartData} from '../../chart/chartData.js';
import {ChartLayout} from '../../chart/layout.js';
import {FrequencyAxis, LevelAxis} from '../../chart/axis.js';
import type {PlotData, Series} from '../../chart/types.js';

function plot(series: Series[], unit = 'dB'): PlotData {
  return {
    series, ymin: -40, ymax: 10, logy: false, unit, fmin: 10, fmax: 1000,
    freqAxis: new FrequencyAxis(10, 1000), levelAxis: new LevelAxis(-40, 10, false),
    rolloffs: [], layout: ChartLayout.CHART,
  };
}

describe('ChartData — a chart\'s plotted curves as a text table', () => {
  const sub: Series = {xs: [10, 20.5, 40], ys: [-12.34567, -3, 0.5], color: '#000', name: 'Sub'};
  const zeroDb: Series = {xs: [10, 20.5, 40], ys: [0, 0, 0], color: '#000', name: '0 dB', dash: true, reference: true};
  const legendOnly: Series = {xs: [], ys: [], color: '#000', name: 'Xmax limit', phantom: true};

  it('has frequency then one column per curve, units in the headers, values formatted', () => {
    const data = ChartData.of('Transfer function magnitude', plot([sub]));
    expect(data.headers).toEqual(['Frequency (Hz)', 'Sub (dB)']);
    expect(data.rows).toEqual([
      ['10.00', '-12.346'],
      ['20.50', '-3.000'],
      ['40.00', '0.500'],
    ]);
  });

  it('a value under 1 keeps three significant figures instead of rounding to 0.000', () => {
    const va: Series = {xs: [10, 20, 40, 80], ys: [0.0123456, 0.00002857, 0, -0.004], color: '#000', name: 'VA'};
    expect(ChartData.of('VA', plot([va], 'W')).rows.map(r => r[1])).toEqual(['0.0123', '0.0000286', '0.000', '-0.00400']);
  });

  it('leaves out reference levels and legend-only entries but keeps a dashed data curve', () => {
    const unlimited: Series = {...sub, name: 'Unlimited', dash: true};
    const data = ChartData.of('SPL', plot([sub, unlimited, zeroDb, legendOnly]));
    expect(data.headers).toEqual(['Frequency (Hz)', 'Sub (dB)', 'Unlimited (dB)']);
  });

  it('gives repeated curve names distinct column headings', () => {
    const duplicate: Series = {...sub, ys: [1, 2, 3]};
    const data = ChartData.of('SPL', plot([sub, duplicate]));
    expect(data.headers).toEqual(['Frequency (Hz)', 'Sub (dB)', 'Sub (2) (dB)']);
    expect(data.rows[0]).toEqual(['10.00', '-12.346', '1.000']);
  });

  it('a unitless chart has no unit in its headers', () => {
    expect(ChartData.of('X', plot([sub], '')).headers).toEqual(['Frequency (Hz)', 'Sub']);
  });

  it('curves on different frequencies share one sorted frequency column; a missing or non-finite value is blank', () => {
    const other: Series = {xs: [15, 40], ys: [Number.NaN, 2], color: '#000', name: 'Other'};
    const data = ChartData.of('SPL', plot([sub, other]));
    expect(data.rows).toEqual([
      ['10.00', '-12.346', ''],
      ['15.00', '', ''],
      ['20.50', '-3.000', ''],
      ['40.00', '0.500', '2.000'],
    ]);
  });

  it('CSV quotes a cell holding a comma or a quote, one line per row', () => {
    const named: Series = {...sub, name: 'Sub, "big"'};
    expect(ChartData.of('SPL', plot([named])).csv()).toBe(
      'Frequency (Hz),"Sub, ""big"" (dB)"\r\n10.00,-12.346\r\n20.50,-3.000\r\n40.00,0.500\r\n');
  });

  it('text is tab separated, for pasting into a spreadsheet', () => {
    expect(ChartData.of('SPL', plot([sub])).text()).toBe(
      'Frequency (Hz)\tSub (dB)\n10.00\t-12.346\n20.50\t-3.000\n40.00\t0.500\n');
  });

  it('the file is named after the project and the chart, with characters a file name cannot hold replaced', () => {
    const data = ChartData.of('Rear port - Air velocity', plot([sub]));
    expect(data.fileName('My sub')).toBe('My sub - Rear port - Air velocity.csv');
    expect(data.fileName('a/b:c')).toBe('a_b_c - Rear port - Air velocity.csv');
  });
});

describe('ChartData — frequencies stay distinguishable in the exported table', () => {
  it('a narrow sweep keeps one distinct frequency cell per sample', () => {
    const xs = Array.from({length: 401}, (_, i) => 40 * (41 / 40) ** (i / 400));
    const narrow: Series = {xs, ys: xs.map((_, i) => 71 + i / 1000), color: '#000', name: 'SPL'};
    const data = ChartData.of('SPL', plot([narrow]));
    expect(new Set(data.rows.map(r => r[0])).size).toBe(401);
    expect(data.rows.map(r => Number(r[0]))).toEqual([...data.rows.map(r => Number(r[0]))].sort((a, b) => a - b));
    // The value in each row is the one sampled at that row's frequency.
    expect(data.rows[1]![1]).toBe('71.001');
  });

  it('an ordinary sweep keeps its two decimal frequencies', () => {
    const xs = [10, 20.5, 40];
    expect(ChartData.of('SPL', plot([{xs, ys: [1, 2, 3], color: '#000', name: 'S'}])).rows.map(r => r[0])).toEqual(['10.00', '20.50', '40.00']);
  });
});
