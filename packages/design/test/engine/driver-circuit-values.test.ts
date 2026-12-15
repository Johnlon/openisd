import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {REFERENCE_AIR, REFERENCE_AIR_VALUES} from '../fixtures/referenceAir.js';
import type {TestSolverQuantities} from './testSolver.js';
import {sweepDriver} from './testSolver.js';

const engine = createEngine();

const STATED: TestSolverQuantities = {
  Fs_hz: 40, Vas_m3: 0.02, Sd_m2: 0.0132, Re_ohm: 6, Re_terminal_ohm: 6, Qes: 0.5, Qms: 4,
  Cms_m_per_N: 0.009, Mms_kg: 0.5, Rms_kg_per_s: 9, BL_Tm: 7.5, BL_terminal_Tm: 7.5,
};
describe('DriverEngine.winisdCircuitValues', () => {
  const {c, rho} = REFERENCE_AIR_VALUES;
  const winisdOf = (q: TestSolverQuantities) => engine.driver.winisdCircuitValues(sweepDriver(q).values, REFERENCE_AIR);

  it('derives Cms from Vas and Sd, then Mms from Fs plus Cms, then Rms from Qms with Fs and Mms, then BL using Qes, Re, Fs and Cms; stated values are ignored', () => {
    const v = winisdOf(STATED);
    const cms = 0.02 / (rho * c * c * 0.0132 ** 2);
    const mms = 1 / ((2 * Math.PI * 40) ** 2 * cms);
    expect(v.Cms_m_per_N).toBeCloseTo(cms, 12);
    expect(v.Mms_kg).toBeCloseTo(mms, 12);
    expect(v.Rms_kg_per_s).toBeCloseTo(2 * Math.PI * 40 * mms / 4, 12);
    expect(v.BL_terminal_Tm).toBeCloseTo(Math.sqrt(6 / (2 * Math.PI * 40 * 0.5 * cms)), 12);
  });

  it('keeps a stated value whose T/S inputs are missing: no Vas, so the stated Cms stands, and Mms and Rms follow from it', () => {
    const v = winisdOf({...STATED, Vas_m3: undefined});
    expect(v.Cms_m_per_N).toBe(0.009);
    expect(v.Mms_kg).toBeCloseTo(1 / ((2 * Math.PI * 40) ** 2 * 0.009), 12);
  });

  it('keeps the stated Mms and Rms when there is no Fs to work them out from', () => {
    const v = winisdOf({...STATED, Fs_hz: undefined});
    expect(v.Mms_kg).toBe(0.5);
    expect(v.Rms_kg_per_s).toBe(9);
  });

  it('with only Qts, takes Qes = Qms = 2·Qts and derives Rms and BL', () => {
    const v = winisdOf({...STATED, Qes: undefined, Qms: undefined, Qts: 0.4, Rms_kg_per_s: undefined, BL_terminal_Tm: undefined});
    const cms = 0.02 / (rho * c * c * 0.0132 ** 2);
    const mms = 1 / ((2 * Math.PI * 40) ** 2 * cms);
    expect(v.Qes).toBeCloseTo(0.8, 12);
    expect(v.Qms).toBeCloseTo(0.8, 12);
    expect(v.Rms_kg_per_s).toBeCloseTo(2 * Math.PI * 40 * mms / 0.8, 12);
    expect(v.BL_terminal_Tm).toBeCloseTo(Math.sqrt(6 / (2 * Math.PI * 40 * 0.8 * cms)), 12);
  });

  it('with Qts and Qes, leaves Qes intact and applies no even split', () => {
    const v = winisdOf({...STATED, Qms: undefined, Qts: 0.4});
    expect(v.Qes).toBe(0.5);
    expect(v.Qms).toBeNull();
  });
});
