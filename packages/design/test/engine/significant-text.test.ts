import {describe, expect, it} from 'vitest';
import {significantText} from '../../engine/issueText.js';

// The number an out-of-range sentence quotes: six significant figures, no padding zeros, as it read before the
// rounding moved into the engine (dupscan display-rounding, TASK-3742). Qts 3 reads "3", never "3.00".
describe('significantText', () => {
  it.each([
    [3, '3'],
    [0.5, '0.5'],
    [12.8, '12.8'],
    [1000000, '1000000'],
    [1234567, '1234570'],
    [-0.5, '-0.5'],
    [0.000012345678, '0.0000123457'],
    [2.857e-9, '2.857e-9'],
  ])('%s reads %s', (v, text) => {
    expect(significantText(v)).toBe(text);
  });
});
