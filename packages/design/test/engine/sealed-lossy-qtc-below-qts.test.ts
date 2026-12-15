import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';

const engine = createEngine();
// Fs 45 Hz, Vas 20 L, Qes 0.57, Qms 3.56 (Qts 0.4913), Ql 10, Qa 5, Rg 0: a 100 L box reads Qtc 0.486.
const Qts = 1 / (1 / 0.57 + 1 / 3.56);
const DRIVER = {Fs: 45, Vas: 0.02, Qts, Ql: 10, Qa: 5};

describe('sealed volume for a Qtc below the driver Qts', () => {
  it('the lossy model reaches a Qtc under Qts, so its own readout can be typed back', () => {
    const shown = engine.sealed.resonance({...DRIVER, Vb: 0.1}).Qtc;
    expect(shown).toBeLessThan(Qts);
    const vb = engine.sealed.volumeForLossyQtc(DRIVER, Number(shown.toFixed(3)));
    expect(vb).not.toBeNull();
    expect(vb ?? 0).toBeGreaterThan(0.099);
    expect(vb ?? 0).toBeLessThan(0.101);
  });

  it('is still null when no volume reaches the target', () => {
    expect(engine.sealed.volumeForLossyQtc(DRIVER, 0.01)).toBeNull();
  });
});
