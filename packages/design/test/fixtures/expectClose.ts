import {expect} from 'vitest';

/**
 * A calculated number may differ from its expected value only in floating-point noise: agreement to 15 significant
 * digits, with noise allowed in the 16th (relative difference at most 5e-15). An expected 0 needs an actual within 1e-300.
 */
export function expectClose(actual: number | null | undefined, expected: number): void {
  expect(actual, 'a number was expected').toBeTypeOf('number');
  const difference = Math.abs(actual! - expected);
  const allowed = expected === 0 ? 1e-300 : 5e-15 * Math.abs(expected);
  expect(difference, `${actual} differs from ${expected} by ${difference}`).toBeLessThanOrEqual(allowed);
}
