import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {sweepDriver, solveConsistencyGroup} from './testSolver.js';
import type {SweepParams} from '../../engine/types.js';
import {createEngine} from '../../engine/Engine.js';
import {REFERENCE_AIR} from '../fixtures/referenceAir.js';

const engine = createEngine();
const DRV = sweepDriver(solveConsistencyGroup({
  Fs_hz: 37, Qts: 0.38, Qes: 0.40, Qms: 7.0, Vas_m3: 0.030, Sd_m2: 0.0133,
  Re_ohm: 5.6, Xmax_m: 0.005, Pe_W: 60, Znom_ohm: 8,
}));
const BASE: SweepParams = {Vb: 0.03, Ql: 1e6, eg: 1, fmin: 10, fmax: 1000, N: 12, air: REFERENCE_AIR, winisdVaModel: false};

describe('conventional amplifier power with force flat response', () => {
  it('rises by the squared force-flat gain at every point, as an explicit gain filter does', () => {
    const off = engine.simulation.sweep(DRV, 0.7e-3, 'sealed', BASE).values!;
    const on = engine.simulation.sweep(DRV, 0.7e-3, 'sealed',
      {...BASE, forceFlatResponse: true, winisdFlatModel: false, flatMaxBoostDb: 12}).values!;
    let boosted = 0;
    for (let i = 0; i < off.fs.length; i++) {
      const gainDb = on.spl[i] - off.spl[i];
      if (gainDb > 1) boosted++;
      assert.ok(Math.abs(on.va[i] / (off.va[i] * 10 ** (gainDb / 10)) - 1) < 1e-9,
        `VA at ${off.fs[i]} Hz: ${on.va[i]} vs ${off.va[i] * 10 ** (gainDb / 10)}`);
    }
    assert.ok(boosted > 0);
  });
  it('WinISD model leaves VA unchanged by force flat', () => {
    const off = engine.simulation.sweep(DRV, 0.7e-3, 'sealed', {...BASE, winisdVaModel: true}).values!;
    const on = engine.simulation.sweep(DRV, 0.7e-3, 'sealed',
      {...BASE, winisdVaModel: true, forceFlatResponse: true, winisdFlatModel: false, flatMaxBoostDb: 12}).values!;
    assert.deepEqual(on.va, off.va);
  });
});
