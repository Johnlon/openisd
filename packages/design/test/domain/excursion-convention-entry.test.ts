import {describe, expect, it} from 'vitest';
import type {SimpleField} from '../../domain/cell.js';
import type {PassiveRadiatorSpecsSection} from '../../domain/openisdSchema.js';
import {excursionConventionOf, setExcursionConventionOf} from '../../domain/excursionConventionEntry.js';

// The one place a driver's and a passive radiator's spec sections read and write how Xmax and Xlim were measured.
function holder(value: PassiveRadiatorSpecsSection): SimpleField<PassiveRadiatorSpecsSection> {
  const box = {value, set(v: PassiveRadiatorSpecsSection) { box.value = v; }};
  return box;
}

describe('excursion convention entry', () => {
  it('stores an entered convention on its own figure and leaves the other figure and the rest as they were', () => {
    const section = holder({Xmax_m: {state: 'E', value: 0.01}, Xlim_convention: {state: 'C', value: 'one-way'}});
    const before = section.value;
    setExcursionConventionOf(section, 'Xmax', 'peak-to-peak');
    expect(excursionConventionOf(section, 'Xmax')).toEqual({state: 'E', value: 'peak-to-peak'});
    expect(excursionConventionOf(section, 'Xlim')).toEqual({state: 'C', value: 'one-way'});
    expect(section.value.Xmax_m).toEqual({state: 'E', value: 0.01});
    expect(before).not.toHaveProperty('Xmax_convention');   // a new section object, the old one untouched
  });

  it('clearing removes the key rather than leaving it undefined', () => {
    const section = holder({Xmax_convention: {state: 'E', value: 'one-way'}});
    setExcursionConventionOf(section, 'Xmax', null);
    expect(excursionConventionOf(section, 'Xmax')).toBeUndefined();
    expect(Object.keys(section.value)).not.toContain('Xmax_convention');
  });
});
