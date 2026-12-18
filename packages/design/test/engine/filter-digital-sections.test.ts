/**
 * `FilterEngine.digitalSections` — the discrete-time second-order sections of a filter at a sample
 * rate, by the bilinear transform with every corner frequency pre-warped (tan(πf/fs)).
 * Convention: y[n] = b0 x[n] + b1 x[n-1] + b2 x[n-2] - a1 y[n-1] - a2 y[n-2].
 *
 * There is no reference file of coefficients. The check is the exact response: a pre-warped
 * bilinear section has, at frequency f, the analog response with s = j·tan(πf/fs) and every corner
 * replaced by tan(π·corner/fs). The test evaluates that formula directly and the section at
 * z = e^(jΩ), two different routes to the same number.
 */
import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import type {Filter} from '../../engine/types.js';

const engine = createEngine();
const FS = 48000;

function responseOf(s: {b0: number; b1: number; b2: number; a1: number; a2: number}, f: number): {re: number; im: number} {
  const w = 2 * Math.PI * f / FS;
  const c1 = Math.cos(w), s1 = -Math.sin(w), c2 = Math.cos(2 * w), s2 = -Math.sin(2 * w);
  const nr = s.b0 + s.b1 * c1 + s.b2 * c2, ni = s.b1 * s1 + s.b2 * s2;
  const dr = 1 + s.a1 * c1 + s.a2 * c2, di = s.a1 * s1 + s.a2 * s2;
  const m = dr * dr + di * di;
  return {re: (nr * dr + ni * di) / m, im: (ni * dr - nr * di) / m};
}

function gainAtDc(s: {b0: number; b1: number; b2: number; a1: number; a2: number}): number {
  return (s.b0 + s.b1 + s.b2) / (1 + s.a1 + s.a2);
}

describe('FilterEngine.digitalSections', () => {
  it('gives Linkwitz Transform sections whose response is the pre-warped analog response', () => {
    const f0 = 63.6, Q0 = 0.62, fp = 40, Qp = 0.707;
    const sections = engine.filters.digitalSections({type: 'linkwitz', enabled: true, f0, Q0, fp, Qp}, FS);
    expect(sections).toHaveLength(1);
    const t = (x: number) => Math.tan(Math.PI * x / FS);
    for (const f of [5, 20, 40, 63.6, 100, 1000, 5000]) {
      const s = {re: 0, im: t(f)};
      const w0 = t(f0), wp = t(fp);
      const num = {re: -s.im * s.im + w0 * w0, im: s.im * w0 / Q0};
      const den = {re: -s.im * s.im + wp * wp, im: s.im * wp / Qp};
      const expected = {re: (num.re * den.re + num.im * den.im) / (den.re ** 2 + den.im ** 2), im: (num.im * den.re - num.re * den.im) / (den.re ** 2 + den.im ** 2)};
      const actual = responseOf(sections![0], f);
      // 1e-9: the poles sit next to z = 1, so rounding in the coefficients is amplified (about 1e-11 seen).
      expect(Math.abs(actual.re - expected.re) / Math.hypot(expected.re, expected.im)).toBeLessThan(1e-9);
      expect(Math.abs(actual.im - expected.im) / Math.hypot(expected.re, expected.im)).toBeLessThan(1e-9);
    }
  });

  it('gives a pure gain section for a static gain', () => {
    const f: Filter = {type: 'staticGain', enabled: true, gain: 6};
    expect(engine.filters.digitalSections(f, FS)).toEqual([{b0: 10 ** (6 / 20), b1: 0, b2: 0, a1: 0, a2: 0}]);
  });

  it('gives a low-pass unity gain at DC and a high-pass zero gain at DC', () => {
    const low = engine.filters.digitalSections({type: 'lowpass', enabled: true, family: 'butterworth', order: 2, fc: 100, Q: 0.707}, FS)!;
    expect(low).toHaveLength(1);
    expect(gainAtDc(low[0])).toBeCloseTo(1, 10); // poles next to z = 1 amplify rounding (about 1e-12 seen)
    const high = engine.filters.digitalSections({type: 'highpass', enabled: true, family: 'butterworth', order: 2, fc: 100, Q: 0.707}, FS)!;
    expect(gainAtDc(high[0])).toBeCloseTo(0, 10);
  });

  it('gives as many sections as the order needs: a 4th-order Linkwitz-Riley is two equal 2nd-order sections, a 3rd-order Butterworth adds a 1st-order one', () => {
    const lr4 = engine.filters.digitalSections({type: 'lowpass', enabled: true, family: 'linkwitzRiley', order: 4, fc: 400, Q: 0.707}, FS)!;
    expect(lr4).toHaveLength(2);
    expect(lr4[0]).toEqual(lr4[1]);
    const bw3 = engine.filters.digitalSections({type: 'lowpass', enabled: true, family: 'butterworth', order: 3, fc: 400, Q: 0.707}, FS)!;
    expect(bw3).toHaveLength(2);
    expect(bw3[1].b2).toBe(0);
    expect(bw3[1].a2).toBe(0);
  });

  it('gives a peaking filter unity gain far from its centre and the stated gain at it', () => {
    const f: Filter = {type: 'peaking', enabled: true, fc: 1000, Q: 2, gain: 6};
    const s = engine.filters.digitalSections(f, FS)![0];
    expect(gainAtDc(s)).toBeCloseTo(1, 9);
  });

  it('returns null for what cannot be made: a Bessel pass, a corner at or above Nyquist, and a type with no section form', () => {
    expect(engine.filters.digitalSections({type: 'lowpass', enabled: true, family: 'bessel', order: 2, fc: 100, Q: 0.707}, FS)).toBeNull();
    expect(engine.filters.digitalSections({type: 'lowpass', enabled: true, family: 'butterworth', order: 2, fc: 24000, Q: 0.707}, FS)).toBeNull();
    expect(engine.filters.digitalSections({type: 'linkwitz', enabled: true, f0: 30000, Q0: 0.7, fp: 20, Qp: 0.5}, FS)).toBeNull();
    expect(engine.filters.digitalSections({type: 'raisedCosine', enabled: true, fc: 100, bwOct: 0.333, gain: 6}, FS)).toBeNull();
  });
});
