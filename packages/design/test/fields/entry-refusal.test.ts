/** The refusal sentence a number box shows: it names the range the box accepts. */
import {describe, expect, it} from 'vitest';
import {entryRefusal, type EntryBounds} from '../../fields/entryRefusal.js';
import {NumberField} from '../../fields/field.js';

function boundsOf(field: NumberField): EntryBounds {
  return {
    label: field.label, unit: field.unitLabel(), floor: field.floor, ...field.limits,
    minimumReason: field.minimumReason, show: si => field.format(si),
  };
}

describe('entryRefusal', () => {
  it('a field with no real ceiling (Qes) names only its floor, not the largest number a double holds', () => {
    const text = entryRefusal(boundsOf(NumberField.QES), {kind: 'number', si: 0});
    expect(text).toBe('Qes must be greater than 0 — enter a value above 0.');
    expect(entryRefusal(boundsOf(NumberField.QES), {kind: 'not-a-number'})).toBe('Qes is not a number — enter a value above 0.');
  });

  it('a field with a ceiling still names it', () => {
    expect(entryRefusal(boundsOf(NumberField.PR_QMS), {kind: 'number', si: 1000})).toMatch(/up to 100\b|and 100\b/);
  });
});
