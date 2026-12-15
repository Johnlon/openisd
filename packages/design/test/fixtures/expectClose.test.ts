import {describe, expect, it} from 'vitest';
import {expectClose} from './expectClose.js';

describe('expectClose', () => {
  it('passes floating-point noise: a pair that agrees to 15 significant digits', () => {
    expectClose(0.020496855186507887, 0.02049685518650786);
    expectClose(5, 5);
  });

  it('fails a pair that differs by 1e-13 relative', () => {
    expect(() => expectClose(0.02049685518650786 * (1 + 1e-13), 0.02049685518650786)).toThrow();
  });

  it('is exact for an expected 0', () => {
    expectClose(0, 0);
    expect(() => expectClose(1e-20, 0)).toThrow();
  });

  it('fails a missing number', () => {
    expect(() => expectClose(null, 1)).toThrow();
    expect(() => expectClose(undefined, 1)).toThrow();
  });
});
