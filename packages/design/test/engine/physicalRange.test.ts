import {describe, expect, it} from 'vitest';
import type {OutOfRangeIssue} from '../../engine/consistency.js';
import type {DriverIssue} from '../../engine/driver/DriverEngine.js';
import {createEngine} from '../../engine/Engine.js';
import {NumberField} from '../../fields/field.js';
import {checkConsistency, driverParams} from './testSolver.js';

const engine = createEngine();

/** `checkRange` (D5/O4) is private to `solver.ts`'s door — `Engine.solveDriver` is the one public
 *  path that runs it, alongside `checkConsistency` (S2-10: both checks are co-located inside
 *  `solveDriver`, same as every other node's solve+check pair). `checkConsistency` here is
 *  `testSolver.ts`'s own wrapper for that call (see its doc comment), matching
 *  `driver-solve.test.ts`'s own precedent for testing the driver solve's issue channel. */
/** The out-of-range issue `field`'s own band raises for `value`. */
function outOfRangeOf(field: string, value: number, side: 'below' | 'above'): OutOfRangeIssue {
  const {min, max} = NumberField.BY_KEY.get(field)!.plausible;
  return engine.issues.outOfRange(field, value, min, max, side);
}

function rangeIssues(d: Parameters<typeof driverParams>[0]): readonly OutOfRangeIssue[] {
  return checkConsistency(d).filter((i): i is OutOfRangeIssue => i.kind === 'out-of-range');
}

describe('checkRange (D5/O4)', () => {
  it('reports below when an entered field falls under its band', () => {
    expect(rangeIssues({ Qts: 0.001 })).toEqual([outOfRangeOf('Qts', 0.001, 'below')]);
  });

  it('reports above when an entered field rises over its band', () => {
    expect(rangeIssues({ Fs_hz: 9000 })).toEqual([outOfRangeOf('Fs_hz', 9000, 'above')]);
  });

  it('reports nothing for a value inside its band', () => {
    expect(rangeIssues({ Qts: 0.4, Fs_hz: 45 })).toEqual([]);
  });

  it('accepts basket readings across the hard band and warns above the normal band', () => {
    const field = NumberField.BASKET_M;
    expect(field.limits).toEqual({min: 0.01, max: 1});
    expect(field.plausible).toEqual({min: 0.01, max: 0.61});
    for (const value of [0.01, 0.61, 0.75, 1]) {
      expect(engine.driver.isPhysicallyPlausible(field.value, value)).toBe(true);
    }
    for (const value of [0, 0.009, 1.001, 2.38]) {
      expect(engine.driver.isPhysicallyPlausible(field.value, value)).toBe(false);
    }
    expect(engine.driver.rangeIssue(field.value, 0.61)).toBeUndefined();
    expect(engine.driver.rangeIssue(field.value, 0.75)).toMatchObject({lo: 0.01, hi: 0.61, side: 'above'});
  });

  it('accepts high finite electrical Q values without an arbitrary upper plausibility cap', () => {
    expect(NumberField.QES.limits.max).toBe(Number.MAX_VALUE);
    expect(NumberField.QES.plausible.max).toBe(Number.MAX_VALUE);
    expect(rangeIssues({Qes: 5.001})).toEqual([]);
    expect(rangeIssues({Qes: 7.91})).toEqual([]);
    expect(rangeIssues({Qes: 1000})).toEqual([]);
  });

  it('keeps the positive lower plausibility bound for Qes', () => {
    expect(rangeIssues({Qes: 0.009})).toEqual([outOfRangeOf('Qes', 0.009, 'below')]);
  });

  it('accepts a published sub-watt continuous power rating', () => {
    expect(rangeIssues({Pe_W: 0.3})).toEqual([]);
    expect(rangeIssues({Pe_W: 60})).toEqual([]);
  });

  // Every field states a band now: where nothing narrower than the entry band is known, the
  // entry band IS the plausible band, so there is no "checked against nothing" case left. A
  // field the scraper never researched is still held to what the input would accept.
  it('holds a field with no researched band to the one its input enforces', () => {
    expect(rangeIssues({ Gloss: -50 })).toEqual([outOfRangeOf('Gloss', -50, 'below')]);
  });

  // Bands the scraper's deleted `semantic_dq` held that openisd lacked
  // (winisd_tools BUG_20260823_f4-deleted-semantic-dq-range-calc-marks-no-longer-stamped).
  it('holds an entered speed of sound to 300 - 360 m/s', () => {
    expect(rangeIssues({ c_m_per_s: 250 })).toEqual([outOfRangeOf('c_m_per_s', 250, 'below')]);
  });

  it('holds an entered air density to 0.9 - 1.5 kg/m³', () => {
    expect(rangeIssues({ roo_kg_per_m3: 2 })).toEqual([outOfRangeOf('roo_kg_per_m3', 2, 'above')]);
  });

  it('holds an entered reference efficiency to a fraction no greater than 1', () => {
    expect(rangeIssues({ no: 3 })).toEqual([outOfRangeOf('no', 3, 'above')]);
  });

  it('skips zero — the .wdr not-present sentinel, never a real physical value', () => {
    expect(rangeIssues({ Hc_m: 0 })).toEqual([]);
  });

  it('reports one issue per out-of-band field, independently', () => {
    const issues = rangeIssues({ Qts: 0.001, Fs_hz: 9000 });
    expect(issues).toHaveLength(2);
    expect(issues.map(i => i.field).sort()).toEqual(['Fs_hz', 'Qts']);
  });

  it('skips a not-entered field even when the solve derives an out-of-band value for it', () => {
    // Sd from a huge Dd resolves Sd_m2 far past its own 0.3 m² band (Dd = 2·√(Sd/π)), but Sd_m2
    // itself was never entered — only Dd_m was — so it must not fire.
    const issues: readonly DriverIssue[] = checkConsistency({ Dd_m: 5 });
    expect(issues.filter(i => i.kind === 'out-of-range' && i.field === 'Sd_m2')).toEqual([]);
  });
});
