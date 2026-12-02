/**
 * The two checks that stand in for point-for-point group delay parity where WinISD's capture is rounding noise
 * (`../fixtures/winisdGroupDelayNoise.ts`) can fail: each is run here on made-up curves with a known answer.
 */
import {describe, expect, it} from 'vitest';
import type {ChartPoint, Quantity} from '../fixtures/winisdEditCapture.js';
import {assertCapturedGroupDelayIsNoise, assertGroupDelayIsPhaseSlope} from '../fixtures/winisdGroupDelayNoise.js';

/** A first-order low-pass at 50 Hz on the captures' grid: phase −atan(f/f0), group delay (1/(2π·f0)) / (1 + (f/f0)²). */
const F0_HZ = 50;
const STEPS = 2085;
const fs = Array.from({length: STEPS + 1}, (_, i) => 20000 ** (i / STEPS));
const phase = fs.map((f) => -Math.atan(f / F0_HZ));
const gd = fs.map((f) => 1000 / (2 * Math.PI * F0_HZ) / (1 + (f / F0_HZ) ** 2));

describe('the phase-slope check', () => {
  it('passes the exact group delay of a known phase', () => {
    expect(() => assertGroupDelayIsPhaseSlope({fs, phase, gd}, 200)).not.toThrow();
  });
  it('passes when the phase wraps by a full turn between sweep points', () => {
    const wrappedPhase = phase.map((p, i) => i % 2 === 0 ? p : p + 2 * Math.PI);
    expect(() => assertGroupDelayIsPhaseSlope({fs, phase: wrappedPhase, gd}, 200)).not.toThrow();
  });
  it('fails a group delay that is 1 part in 10 000 off the phase slope', () => {
    expect(() => assertGroupDelayIsPhaseSlope({fs, phase, gd: gd.map((v) => v * 1.0001)}, 200)).toThrow(/phase slope/);
  });
  it('fails when no sweep point lies in the range', () => {
    expect(() => assertGroupDelayIsPhaseSlope({fs, phase, gd}, 30000)).toThrow(/no sweep point/);
  });
});

describe('the captured-noise check', () => {
  const captured = (v: (smooth: number, k: number) => number): {run: string; charts: Map<Quantity, readonly ChartPoint[]>} => {
    const points = fs.flatMap((f, i): ChartPoint[] => i % 16 === 0 && f >= 200 ? [{i, f, v: gd[i] ?? NaN}] : []);
    return {run: 'made-up', charts: new Map([['groupdelay', points.map((p, k) => ({...p, v: v(p.v, k)}))]])};
  };
  const sign = (k: number): number => k % 2 === 0 ? 1 : -1;

  it('passes scatter of 0.01 ms about the smooth curve', () => {
    expect(() => assertCapturedGroupDelayIsNoise(captured((s, k) => s + 0.01 * sign(k)), gd, 200)).not.toThrow();
  });
  it('fails a capture that is the smooth curve', () => {
    expect(() => assertCapturedGroupDelayIsNoise(captured((s) => s), gd, 200)).toThrow(/turns round at only 0/);
  });
  it('fails a capture that is the smooth curve moved by 0.01 ms', () => {
    expect(() => assertCapturedGroupDelayIsNoise(captured((s) => s + 0.01), gd, 200)).toThrow(/turns round at only 0/);
  });
  it('fails scatter small enough to sit inside the 2e-3 ms parity bound', () => {
    expect(() => assertCapturedGroupDelayIsNoise(captured((s, k) => s + 0.0019 * sign(k)), gd, 200)).toThrow(/two points on the bound/);
  });
  it('fails scatter that is not centred on the curve', () => {
    expect(() => assertCapturedGroupDelayIsNoise(captured((s, k) => s + 0.02 + 0.01 * sign(k)), gd, 200)).toThrow(/three standard errors/);
  });
  it('fails when the curve it is held against is itself not smooth', () => {
    const rough = gd.map((v, i) => v + (i % 32 === 0 ? 0.01 : 0));
    expect(() => assertCapturedGroupDelayIsNoise(captured((s, k) => s + 0.01 * sign(k)), rough, 200)).toThrow(/OpenISD's group delay turns round/);
  });
});
