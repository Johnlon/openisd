import type {MaxCurvesResult, SweepResult} from '../engine/index.js';
import {rangeStatsOf} from './series.js';
import {interpolatedY} from './sample.js';

/** A bandpass needs both edges. Match the lower edge's first in-band sample rule. */
export function upperBandEdge(sweep: SweepResult, peak: number): number | null {
  const last = sweep.fs.length - 1;
  if (last < 1 || sweep.spl[last] >= peak - 3) return null;
  for (let i = last - 1; i >= 0; i--) {
    if (sweep.spl[i] >= peak - 3) return sweep.fs[i];
  }
  return null;
}

/** Read the active sweep without extrapolating outside its frequency limits. */
export function designSummary(sweep: SweepResult, maximum: MaxCurvesResult | null, limited: boolean) {
  const {fs} = sweep;
  const low = fs[0], high = fs[fs.length - 1];
  const stats = (ys: number[], from = low, to = high) => low <= from && high >= to
    ? rangeStatsOf({xs:fs, ys, name:'', color:''}, from, to) : null;
  const spl = limited ? sweep.splXlimCurve : sweep.spl;
  const at = (xs: number[], ys: number[], frequency: number) => {
    if (!xs.length || frequency < xs[0] || frequency > xs[xs.length - 1]) return null;
    const value = interpolatedY(xs, ys, frequency);
    return Number.isFinite(value) ? value : null;
  };
  const speeds = [sweep.pv, sweep.pvRear, sweep.pvIntra].flatMap(values => {
    const peak = values && stats(values)?.peak;
    return peak == null ? [] : [peak];
  });
  return {
    spl30: at(fs, spl, 30), spl50: at(fs, spl, 50),
    max50: maximum ? at(maximum.fs, maximum.maxspl, 50) : null,
    peakSpl: stats(spl)?.peak, cone: stats(sweep.exc)?.peak,
    radiator: stats(sweep.excPR)?.peak, speed: speeds.length ? Math.max(...speeds) : null,
    minimumZ: stats(sweep.zmag)?.trough, peakVA: stats(sweep.va)?.peak,
    ripple: stats(spl, 40, 100)?.ripple, delay: at(fs, sweep.gd, 50),
  };
}
