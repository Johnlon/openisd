/**
 * Mass converter: g, kg, oz, lb. The factors are the exact international ones:
 * 1 lb = 0.45359237 kg and 1 oz = 0.028349523125 kg.
 */
import {describe, expect, it} from 'vitest';
import {toDisplay, toSI, unitFor, UNIT_GROUPS} from '../../fields/dimensions.js';

describe('mass unit group', () => {
  it('offers g, kg, oz, lb in that order', () => {
    expect(UNIT_GROUPS.mass.map(u => u.token)).toEqual(['g', 'kg', 'oz', 'lb']);
  });

  it('1 kg is exactly 2.2046226218487757 lb and 35.27396194958041 oz', () => {
    expect(toDisplay(unitFor('mass', 'lb'), 1)).toBe(2.2046226218487757);
    expect(toDisplay(unitFor('mass', 'oz'), 1)).toBe(35.27396194958041);
  });

  it('1 kg converts to lb and back to exactly 1 kg', () => {
    const lb = unitFor('mass', 'lb');
    expect(toSI(lb, toDisplay(lb, 1))).toBe(1);
  });

  it('1 kg converts to oz and back to exactly 1 kg', () => {
    const oz = unitFor('mass', 'oz');
    expect(toSI(oz, toDisplay(oz, 1))).toBe(1);
  });
});
