import {expect} from 'vitest';

/** A calculated number may differ from its expected value only in floating-point noise: agreement to 15 significant digits. */
export function expectClose(actual: number | null | undefined, expected: number): void {
  expect(actual, 'a number was expected').toBeTypeOf('number');
  const difference = Math.abs(actual! - expected);
  expect(difference, `${actual} differs from ${expected} by ${difference}`).toBeLessThanOrEqual(1e-15 * Math.max(1, Math.abs(expected)));
}
