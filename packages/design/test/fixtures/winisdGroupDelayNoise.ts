/**
 * WinISD's 4th-order bandpass group delay from about 200 Hz up is rounding noise, not a curve
 * (winisd_research/archive/findings/FINDING_20261019_bp4-group-delay-is-rounding-noise-from-200-hz.md): over the 20 captured runs the
 * last clean point is 204 Hz and the first one off the 2e-3 ms bound is 220 Hz. Point-for-point parity is therefore held below 200 Hz
 * only. From 200 Hz up two things are asserted instead: OpenISD's group delay is the slope of its own phase, and the capture is noise
 * scattered about that curve.
 */
import assert from 'node:assert/strict';
import {GROUP_DELAY_BOUND_MS} from './winisdEditCapture.js';
import type {Capture, ChartPoint, Swept} from './winisdEditCapture.js';

export const GD_NOISE_FROM_HZ = 200;

const TURN = 2 * Math.PI;
const wrapped = (rad: number): number => rad - TURN * Math.round(rad / TURN);

function at(series: readonly number[], i: number, what: string): number {
  const v = series[i];
  assert.ok(v !== undefined, `${what}: no point ${i}`);
  return v;
}

/** The capture with its group delay cut to the points below `GD_NOISE_FROM_HZ`. */
export function groupDelayBelowNoise(capture: Capture): Capture {
  const points = capture.charts.get('groupdelay') ?? [];
  return {...capture, charts: new Map([['groupdelay', points.filter((p) => p.f < GD_NOISE_FROM_HZ)]])};
}

/**
 * OpenISD's plotted group delay is −dφ/dω of OpenISD's own plotted phase, at every sweep point from `from_hz` up.
 *
 * The independent value is the central difference of the swept phase over the two neighbouring sweep points, taken in u = ln f
 * (the sweep is evenly spaced in u, step h): τ = −(φ(u+h) − φ(u−h)) / (2h) / (2πf). A central difference is off by (h²/6)·φ‴(u),
 * so relative to τ it is off by (h²/6)·|φ‴/φ′|. The tolerance is h²·|τ|: it allows |φ‴| up to 6·|φ′|. (A response past its last
 * corner has φ′ ∝ 1/f, where |φ‴| = |φ′| exactly; on these boxes the worst ratio is 3.5, at 200 Hz.) With the captures' 2085-step
 * sweep of 1 Hz to 20 kHz, h = ln(20000)/2085 = 4.75e-3 and the tolerance is 2.26e-5 of the value.
 */
export function assertGroupDelayIsPhaseSlope(sweep: Pick<Swept['sw'], 'fs' | 'phase' | 'gd'>, from_hz: number): void {
  const {fs, phase, gd} = sweep;
  let checked = 0;
  for (let i = 1; i < fs.length - 1; i++) {
    const f = at(fs, i, 'frequency');
    if (f < from_hz) continue;
    const span = Math.log(at(fs, i + 1, 'frequency') / at(fs, i - 1, 'frequency'));
    const h = span / 2;
    const slope_ms = -wrapped(at(phase, i + 1, 'phase') - at(phase, i - 1, 'phase')) / span / (TURN * f) * 1000;
    const got_ms = at(gd, i, 'group delay');
    assert.ok(Math.abs(got_ms - slope_ms) <= h * h * Math.abs(slope_ms),
      `group delay at ${f} Hz: ${got_ms} ms, the phase slope gives ${slope_ms} ms (allowed ${h * h} of it)`);
    checked++;
  }
  assert.ok(checked > 0, `no sweep point from ${from_hz} Hz up`);
}

/** How often a series turns round: the neighbouring pairs of steps that go opposite ways. */
function reversals(values: readonly number[]): number {
  let n = 0;
  for (let k = 2; k < values.length; k++) {
    const a = at(values, k - 1, 'value') - at(values, k - 2, 'value');
    const b = at(values, k, 'value') - at(values, k - 1, 'value');
    if (a * b < 0) n++;
  }
  return n;
}

/**
 * WinISD's captured group delay from `from_hz` up is noise scattered about OpenISD's curve:
 *  - OpenISD's curve falls steadily over the captured points (it turns round nowhere), while WinISD's turns round at more than a
 *    quarter of them (36 % to 66 % over the 20 runs; independent noise on a slow trend gives up to two thirds);
 *  - one WinISD step between neighbouring captured points differs from OpenISD's step between the same two points by more than
 *    twice the parity bound (2 × 2e-3 ms; the smallest over the 20 runs is 0.0135 ms). Two points each within the bound of a curve
 *    cannot do that, so no curve as smooth as OpenISD's fits the capture. The capture prints full doubles (17 figures), so its
 *    printed precision, about 1e-18 ms here, is far below this;
 *  - the scatter has no offset: the mean of WinISD − OpenISD is within three standard errors of zero (3·rms/√n).
 */
export function assertCapturedGroupDelayIsNoise(capture: Pick<Capture, 'run' | 'charts'>, openisdGroupDelay_ms: readonly number[], from_hz: number): void {
  const points: readonly ChartPoint[] = (capture.charts.get('groupdelay') ?? []).filter((p) => p.f >= from_hz);
  const n = points.length;
  assert.ok(n >= 3, `${capture.run}: ${n} group delay points from ${from_hz} Hz up`);
  const winisd = points.map((p) => p.v);
  const openisd = points.map((p) => at(openisdGroupDelay_ms, p.i, 'group delay'));

  assert.equal(reversals(openisd), 0, `${capture.run}: OpenISD's group delay turns round`);
  const turns = reversals(winisd);
  assert.ok(turns > (n - 2) / 4, `${capture.run}: WinISD's group delay turns round at only ${turns} of ${n - 2} points`);

  let worstStepDifference_ms = 0;
  for (let k = 1; k < n; k++) {
    const winisdStep = at(winisd, k, 'WinISD') - at(winisd, k - 1, 'WinISD');
    const openisdStep = at(openisd, k, 'OpenISD') - at(openisd, k - 1, 'OpenISD');
    worstStepDifference_ms = Math.max(worstStepDifference_ms, Math.abs(winisdStep - openisdStep));
  }
  assert.ok(worstStepDifference_ms > 2 * GROUP_DELAY_BOUND_MS,
    `${capture.run}: WinISD's steps stay within ${worstStepDifference_ms} ms of OpenISD's, no more than two points on the bound would`);

  const differences = winisd.map((v, k) => v - at(openisd, k, 'OpenISD'));
  const mean_ms = differences.reduce((sum, d) => sum + d, 0) / n;
  const rms_ms = Math.sqrt(differences.reduce((sum, d) => sum + d * d, 0) / n);
  assert.ok(Math.abs(mean_ms) <= 3 * rms_ms / Math.sqrt(n),
    `${capture.run}: WinISD − OpenISD averages ${mean_ms} ms, over three standard errors (rms ${rms_ms} ms, ${n} points)`);
}
