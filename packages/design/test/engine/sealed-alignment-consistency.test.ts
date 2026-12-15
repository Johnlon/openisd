import {describe, expect, it} from 'vitest';
import type {SolverField, SolverInput} from '../../engine/solverTypes.js';
import {createEngine} from '../../engine/Engine.js';
import {checkSealedAlignment, fakeSolverField, solveSealedAlignmentGroup} from './testSolver.js';

const engine = createEngine();
const NO_INPUT: SolverInput = Object.freeze({value: null, entered: false});

describe('solveSealedAlignmentGroup (a test-only bag wrapper over Engine.solveSealedAlignment)', () => {
  it('solves Vb from Qts, Vas, and a target Qtc', () => {
    const solved = solveSealedAlignmentGroup({ Qts: 0.4, Vas_m3: 0.03, Qtc: 0.707 });
    expect(solved.Vb_m3).not.toBeUndefined();
    expect(solved.Vb_m3!).toBeGreaterThan(0);
  });

  it('solves Qtc from Qts, Vas, and a stated Vb', () => {
    const solved = solveSealedAlignmentGroup({ Qts: 0.4, Vas_m3: 0.03, Vb_m3: 0.02 });
    expect(solved.Qtc).not.toBeUndefined();
    expect(solved.Qtc!).toBeGreaterThan(0.4);
  });

  it('does not overwrite an already-stated Vb even when Qtc is also stated', () => {
    const solved = solveSealedAlignmentGroup({ Qts: 0.4, Vas_m3: 0.03, Qtc: 0.707, Vb_m3: 0.099 });
    expect(solved.Vb_m3).toBe(0.099);
  });
});

describe('checkSealedAlignment (a test-only bag wrapper over Engine.solveSealedAlignment)', () => {
  it('returns no issues once Vb solves from a complete input set', () => {
    const solved = solveSealedAlignmentGroup({ Qts: 0.4, Vas_m3: 0.03, Qtc: 0.707 });
    expect(checkSealedAlignment(solved)).toEqual([]);
  });

  it('reports a missing-dependencies issue for Vb_m3 when Qtc is stated but Qts/Vas are not', () => {
    const solved = solveSealedAlignmentGroup({ Qtc: 0.707 });
    const issues = checkSealedAlignment(solved);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: 'missing-dependencies', target: 'Vb_m3' });
    if (issues[0].kind === 'missing-dependencies') {
      expect([...issues[0].routes[0].missing].sort()).toEqual(['Qts', 'Vas_m3']);
    }
  });

  it('reports a missing-dependencies issue for Qtc when Vb is stated but Qts/Vas are not', () => {
    const solved = solveSealedAlignmentGroup({ Vb_m3: 0.02 });
    const issues = checkSealedAlignment(solved);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: 'missing-dependencies', target: 'Qtc' });
  });

  it('reports no issue when neither Qtc nor Vb is stated — no target chosen yet', () => {
    const solved = solveSealedAlignmentGroup({});
    expect(checkSealedAlignment(solved)).toEqual([]);
  });
});

describe('Engine.solveSealedAlignment — handle solve, values written onto the params', () => {
  function params(p: { Qts?: number; Vas_m3?: number; Qtc?: number; Vb_m3?: number }): {
    Qts: SolverField; Vas_m3: SolverField; Fs_hz: SolverInput; Ql: SolverInput; Qa: SolverInput;
    Qtc: SolverField; Vb_m3: SolverField;
  } {
    return {
      Qts: fakeSolverField(p.Qts ?? null),
      Vas_m3: fakeSolverField(p.Vas_m3 ?? null),
      Fs_hz: NO_INPUT, Ql: NO_INPUT, Qa: NO_INPUT,
      Qtc: fakeSolverField(p.Qtc ?? null),
      Vb_m3: fakeSolverField(p.Vb_m3 ?? null),
    };
  }

  it('writes the derived Vb onto its handle when Qtc is stated and Qts/Vas are complete', () => {
    const p = params({ Qts: 0.4, Vas_m3: 0.03, Qtc: 0.707 });
    const issues = engine.sealed.solve(p);
    expect(p.Vb_m3.value).toBeGreaterThan(0);
    expect(p.Vb_m3.calculated).toBe(true);
    expect(issues).toEqual([]);
  });

  it('writes the derived Qtc onto its handle when Vb is stated', () => {
    const p = params({ Qts: 0.4, Vas_m3: 0.03, Vb_m3: 0.02 });
    const issues = engine.sealed.solve(p);
    expect(p.Qtc.value).toBeGreaterThan(0.4);
    expect(p.Qtc.calculated).toBe(true);
    expect(issues).toEqual([]);
  });

  it('never overwrites a stated value, even when the other member is also stated', () => {
    const p = params({ Qts: 0.4, Vas_m3: 0.03, Qtc: 0.707, Vb_m3: 0.099 });
    const issues = engine.sealed.solve(p);
    expect(p.Vb_m3.value).toBe(0.099);
    expect(p.Vb_m3.entered).toBe(true);
    expect(issues).toEqual([]);
  });

  it('leaves the blocked target not-available and reports the missing driver quantities', () => {
    const p = params({ Qtc: 0.707 });
    const issues = engine.sealed.solve(p);
    expect(p.Vb_m3.value).toBeNull();
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ kind: 'missing-dependencies', target: 'Vb_m3' });
  });

  it('reports no issue when no target is stated — no target chosen yet', () => {
    const p = params({ Qts: 0.4, Vas_m3: 0.03 });
    const issues = engine.sealed.solve(p);
    expect(p.Qtc.value).toBeNull();
    expect(p.Vb_m3.value).toBeNull();
    expect(issues).toEqual([]);
  });

  it('leaves Vb not-available when the stated Qtc is not reachable from Qts (Qtc <= Qts)', () => {
    const p = params({ Qts: 0.4, Vas_m3: 0.03, Qtc: 0.35 });
    const issues = engine.sealed.solve(p);
    expect(p.Vb_m3.value).toBeNull();
    expect(issues).toContainEqual(expect.objectContaining({kind: 'result-refused', target: 'Vb_m3'}));
  });

  it('leaves Qtc not-available when the stated Vb is non-positive (lossless route)', () => {
    const p = params({ Qts: 0.4, Vas_m3: 0.03, Vb_m3: 0 });
    const issues = engine.sealed.solve(p);
    expect(p.Qtc.value).toBeNull();
    expect(issues).toEqual([]);
  });
});

describe('Engine.solveSealedAlignment — loss-aware Vb→Qtc route', () => {
  const Qts = 0.4, Vas_m3 = 0.03, Fs_hz = 30, Vb_m3 = 0.02, Ql = 10, Qa = 100;

  it('a caller stating Fs_hz/Ql/Qa gets the SAME Qtc the Box tab readout ' +
     '(engine.sealedResonance) computes for the identical inputs — the wiring this test proves', () => {
    const p = {
      Qts: fakeSolverField(Qts), Vas_m3: fakeSolverField(Vas_m3),
      Fs_hz: { value: Fs_hz, entered: true }, Ql: { value: Ql, entered: true },
      Qa: { value: Qa, entered: true },
      Qtc: fakeSolverField<number>(null), Vb_m3: fakeSolverField(Vb_m3),
    };
    engine.sealed.solve(p);
    const want = engine.sealed.resonance({ Fs: Fs_hz, Vas: Vas_m3, Qts, Vb: Vb_m3, Ql, Qa }).Qtc;
    expect(p.Qtc.value).toBeCloseTo(want, 12);
    expect(p.Qtc.calculated).toBe(true);
  });

  it('a caller leaving Fs_hz not-entered keeps the lossless ratio, even with Ql/Qa stated', () => {
    const p = {
      Qts: fakeSolverField(Qts), Vas_m3: fakeSolverField(Vas_m3),
      Fs_hz: NO_INPUT, Ql: { value: Ql, entered: true }, Qa: { value: Qa, entered: true },
      Qtc: fakeSolverField<number>(null), Vb_m3: fakeSolverField(Vb_m3),
    };
    engine.sealed.solve(p);
    const lossless = Qts * Math.sqrt(1 + Vas_m3 / Vb_m3);
    expect(p.Qtc.value).toBeCloseTo(lossless, 12);
  });

  it('a caller stating Fs_hz but leaving Ql/Qa not-entered gets the lossless-limit (Ql=Qa=Infinity) readout', () => {
    const p = {
      Qts: fakeSolverField(Qts), Vas_m3: fakeSolverField(Vas_m3),
      Fs_hz: { value: Fs_hz, entered: true }, Ql: NO_INPUT, Qa: NO_INPUT,
      Qtc: fakeSolverField<number>(null), Vb_m3: fakeSolverField(Vb_m3),
    };
    engine.sealed.solve(p);
    const want = engine.sealed.resonance(
      { Fs: Fs_hz, Vas: Vas_m3, Qts, Vb: Vb_m3, Ql: Infinity, Qa: Infinity }).Qtc;
    expect(p.Qtc.value).toBeCloseTo(want, 12);
  });
});

describe('Engine.solveSealedAlignment — the Qtc→Vb route is the inverse of the Vb→Qtc route (T929)', () => {
  const Qts = 0.5012, Vas_m3 = 0.00485, Fs_hz = 48.5, Ql = 10, Qa = 100;
  const entered = (value: number): SolverInput => ({ value, entered: true });

  it('a Qtc typed with Fs_hz/Ql/Qa stated gives the volume whose own Qtc is that Qtc', () => {
    const forward = {
      Qts: fakeSolverField(Qts), Vas_m3: fakeSolverField(Vas_m3),
      Fs_hz: entered(Fs_hz), Ql: entered(Ql), Qa: entered(Qa),
      Qtc: fakeSolverField(0.8), Vb_m3: fakeSolverField<number>(null),
    };
    engine.sealed.solve(forward);
    const back = {
      Qts: fakeSolverField(Qts), Vas_m3: fakeSolverField(Vas_m3),
      Fs_hz: entered(Fs_hz), Ql: entered(Ql), Qa: entered(Qa),
      Qtc: fakeSolverField<number>(null), Vb_m3: fakeSolverField(forward.Vb_m3.value),
    };
    engine.sealed.solve(back);
    expect(back.Qtc.value).toBeCloseTo(0.8, 9);
  });
});

describe('Engine.sealed.volumeForQtc — no volume without a usable Qts and Vas (T929)', () => {
  it('a Vas or Qts of 0 (the .wdr not-present value) gives no volume', () => {
    expect(engine.sealed.volumeForQtc(0.4, 0, 0.707)).toBeNull();
    expect(engine.sealed.volumeForQtc(0, 0.03, 0.707)).toBeNull();
  });

  it('the handle solve leaves Vb not-available instead of writing a calculated 0', () => {
    for (const [Qts, Vas_m3] of [[0.4, 0], [0, 0.03]]) {
      const p = {
        Qts: fakeSolverField(Qts), Vas_m3: fakeSolverField(Vas_m3),
        Fs_hz: NO_INPUT, Ql: NO_INPUT, Qa: NO_INPUT,
        Qtc: fakeSolverField(0.707), Vb_m3: fakeSolverField<number>(null),
      };
      engine.sealed.solve(p);
      expect(p.Vb_m3.value).toBeNull();
      expect(p.Vb_m3.calculated).toBe(false);
    }
  });
});
