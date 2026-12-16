import type {SweepResult} from '../engine/index.js';
import {formatFixed, ReadoutFormat} from '../fields/index.js';
import type {PlotData} from './types.js';
import {disambiguateNames} from './disambiguateNames.js';

/** Characters a file name cannot hold on Windows, macOS or Linux. */
const NOT_IN_FILE_NAME = /[\\/:*?"<>|]+/g;

/** A curve value as the table states it: the cursor readout's three decimals, and for a value under
 *  1 as many more as three significant figures take (0.0123, not 0.012; 0.0000286, not 0.000). */
function levelCell(y: number): string {
  const a = Math.abs(y);
  const text = ReadoutFormat.CURSOR_LEVEL.text(y, '');
  if (a >= 1 || a < 1e-12) return text;
  return formatFixed(y, Math.max(ReadoutFormat.CURSOR_LEVEL.decimals, 2 - Math.floor(Math.log10(a))));
}

/** The frequencies as the cursor readout states them (two decimals); when two samples would then read the
 *  same, every cell gets one more decimal, until the cells differ, so each row stays identifiable. */
function distinctFrequencyCells(frequencies: readonly number[]): string[] {
  const cells = frequencies.map(f => ReadoutFormat.CURSOR_FREQUENCY_HZ.text(f, ''));
  if (new Set(cells).size === cells.length) return cells;
  for (let decimals = ReadoutFormat.CURSOR_FREQUENCY_HZ.decimals + 1; decimals <= 12; decimals++) {
    const finer = frequencies.map(f => formatFixed(f, decimals));
    if (new Set(finer).size === finer.length) return finer;
  }
  return frequencies.map(f => String(f));
}

/**
 * A chart's plotted curves as a text table: frequency, then one column per curve, units in the
 * headers. Reference levels (0 dB, F3, a limit) and legend-only entries are not curves and are
 * left out. Curves sampled at different frequencies share one sorted frequency column; a curve
 * with no finite value at a frequency has a blank cell there.
 */
export class ChartData {
  private constructor(
    readonly chartName: string,
    readonly headers: readonly string[],
    readonly rows: readonly (readonly string[])[],
  ) {}

  static of(chartName: string, plot: PlotData): ChartData {
    const curves = plot.series.filter(s => !s.reference && !s.phantom);
    const unit = plot.unit === '' ? '' : ` (${plot.unit})`;
    const headers = ['Frequency (Hz)', ...disambiguateNames(curves.map(s => s.name)).map(name => name + unit)];
    const byCurve = curves.map(s => new Map(s.xs.map((x, i) => [x, s.ys[i]])));
    const frequencies = [...new Set(curves.flatMap(s => s.xs))].sort((a, b) => a - b);
    const frequencyCells = distinctFrequencyCells(frequencies);
    const rows = frequencies.map((f, i) => [
      frequencyCells[i]!,
      ...byCurve.map(values => {
        const y = values.get(f);
        return y !== undefined && Number.isFinite(y) ? levelCell(y) : '';
      }),
    ]);
    return new ChartData(chartName, headers, rows);
  }

  /** Comma separated, a cell with a comma, quote or line break quoted, CRLF line ends. */
  csv(): string {
    const cell = (c: string): string => /[",\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c;
    return [this.headers, ...this.rows].map(r => r.map(cell).join(',') + '\r\n').join('');
  }

  /** Tab separated, for pasting into a spreadsheet. */
  text(): string {
    return [this.headers, ...this.rows].map(r => r.join('\t') + '\n').join('');
  }

  /** "<project> - <chart>.csv". */
  fileName(projectName: string): string {
    return ChartData.safeFileName(`${projectName} - ${this.chartName}.csv`);
  }

  /** A file name with the characters no file system holds replaced by "_". */
  static safeFileName(name: string): string {
    return name.replace(NOT_IN_FILE_NAME, '_');
  }
}

/** A simulated response in the frequency, magnitude and phase format used by FRD and ZMA files. */
export function acousticCurveText(sweep: Pick<SweepResult, 'fs' | 'spl' | 'zmag' | 'phase' | 'zph'>, kind: 'frd' | 'zma'): string {
  const level = kind === 'frd' ? sweep.spl : sweep.zmag;
  const phase = kind === 'frd' ? sweep.phase : sweep.zph;
  const rows = sweep.fs.flatMap((frequency, index) => {
    const magnitude = level[index];
    const angle = phase[index];
    if (![frequency, magnitude, angle].every(Number.isFinite)) return [];
    return [[frequency.toPrecision(8), magnitude.toFixed(5), (angle * 180 / Math.PI).toFixed(5)].join(' ')];
  });
  return rows.length ? rows.join('\n') + '\n' : '';
}
