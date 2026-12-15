/**
 * Stacked steep high-pass filters: the filter-chain group delay must stay finite and
 * agree with an independent phase-difference calculation, so the regular curves are
 * not discarded. Three 20th-order Butterworth high-pass filters at 10 kHz leave a
 * gain of about 1e-180 at 10 Hz; the delay there must not become NaN.
 */
import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import type {Filter, SweepParams} from '../../engine/types.js';
import {createEngine} from '../../engine/Engine.js';
import {REFERENCE_AIR} from '../fixtures/referenceAir.js';
import type {TestSolverQuantities} from './testSolver.js';
import {sweepDriver, solveConsistencyGroup} from './testSolver.js';

const engine = createEngine();
const RAW: TestSolverQuantities = {
  Fs_hz: 37, Qts: 0.378, Qes: 0.40, Qms: 7.0, Vas_m3: 0.0300,
  Sd_m2: 0.0133, Re_ohm: 5.6, Le_H: 0.70e-3, Xmax_m: 0.0050, Pe_W: 60, Znom_ohm: 8};
const DRV = solveConsistencyGroup(RAW);
const SWEEP: SweepParams = {Vb: 0.030, eg: 2.83, fmin: 10, fmax: 10, N: 0, air: REFERENCE_AIR};
const hp = (): Filter => ({type: 'highpass', family: 'butterworth', order: 20, fc: 10000, Q: Math.SQRT1_2, enabled: true});

describe('stacked steep high-pass filters', () => {
  for (const count of [2, 3, 4]) {
    it(`${count} order-20 high-pass filters at 10 kHz keep finite curves at 10 Hz`, () => {
      const filters = Array.from({length: count}, hp);
      const r = engine.simulation.sweep(sweepDriver(DRV), 0.70e-3, 'sealed', {...SWEEP, filters});
      assert.ok(r.values !== null, `sweep discarded: ${JSON.stringify(r.issues)}`);
      assert.ok(Number.isFinite(r.values.fltGd[0]), `fltGd is ${r.values.fltGd[0]}`);
      assert.ok(Number.isFinite(r.values.spl[0]), `spl is ${r.values.spl[0]}`);
    });
  }

  it('the 3-filter delay at 10 Hz matches the independent phase-difference value (0.608553 ms)', () => {
    const filters = Array.from({length: 3}, hp);
    const r = engine.simulation.sweep(sweepDriver(DRV), 0.70e-3, 'sealed', {...SWEEP, filters});
    assert.ok(r.values !== null);
    assert.ok(Math.abs(r.values.fltGd[0] - 0.608553) < 1e-3, `fltGd is ${r.values.fltGd[0]} ms`);
  });
});
