import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';

const engine = createEngine();
// A low-Qts driver: Fs 40 Hz, Vas 50 L, Qts 0.20. A Qtc of 0.707 needs a box smaller than a tenth of Vas
// (lossless: Vas / ((0.707/0.20)² − 1) = Vas / 11.496).
const LOW_QTS = {Fs: 40, Vas: 0.05, Qts: 0.2};
const TARGET = 0.707;

/** The bisection's own stopping tolerance: 100 halvings of a 5 % step leave the volume exact to the last bits,
 *  so the Qtc at the answer matches the target to well inside 1e-12 of its value. */
const SEARCH_TOLERANCE = 1e-12;

describe('sealed volume for a Qtc that needs a box smaller than a tenth of Vas', () => {
  it('lossless: finds the volume the closed form gives', () => {
    const vb = engine.sealed.volumeForLossyQtc({...LOW_QTS, Ql: Infinity, Qa: Infinity}, TARGET);
    const exact = LOW_QTS.Vas / ((TARGET / LOW_QTS.Qts) ** 2 - 1);
    expect(vb).not.toBeNull();
    expect(Math.abs((vb ?? 0) - exact) / exact).toBeLessThan(SEARCH_TOLERANCE);
  });

  it('with box losses: finds the smallest volume whose lossy Qtc is the target', () => {
    const driver = {...LOW_QTS, Ql: 10, Qa: 5};
    const vb = engine.sealed.volumeForLossyQtc(driver, TARGET);
    expect(vb).not.toBeNull();
    const at = engine.sealed.resonance({...driver, Vb: vb ?? 0}).Qtc;
    expect(Math.abs(at - TARGET) / TARGET).toBeLessThan(SEARCH_TOLERANCE);
    expect(vb ?? 0).toBeLessThan(LOW_QTS.Vas / 10);
    // Smallest: a box 0.1 % smaller still has a Qtc above the target.
    expect(engine.sealed.resonance({...driver, Vb: (vb ?? 0) * 0.999}).Qtc).toBeGreaterThan(TARGET);
  });
});
