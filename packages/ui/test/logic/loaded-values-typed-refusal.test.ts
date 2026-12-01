/** Numeric band diagnostics for the conditions the shared input keeps as entered. */
import {describe, expect, it} from 'vitest';
import {NumberField, entryRefusal, type EntryBounds} from '@openisd/design/fields';

function boundsOf(field: NumberField, allowOutOfRange: boolean): EntryBounds {
  const bounds: EntryBounds = {
    label: field.label, unit: '', floor: field.floor, min: field.limits.min, max: field.limits.max,
    minimumReason: field.minimumReason, show: si => String(si),
  };
  return allowOutOfRange ? {...bounds, min: -Infinity, max: undefined} : bounds;
}

describe('numeric diagnostics describe impossible values', () => {
  const cases: ReadonlyArray<readonly [NumberField, number, boolean]> = [
    [NumberField.DRIVER_NDRIVERS, 0, false],
    [NumberField.SIGNAL_RS_OHM, -2, false],
    [NumberField.ADV_TEMP_K, 0, true],
    [NumberField.ADV_PRESSURE_KPA, 0, true],
    [NumberField.ADV_SOUNDVELOCITY_M_PER_S, 0, true],
    [NumberField.ADV_AIRDENSITY_KG_PER_M3, 0, true],
    [NumberField.ADV_HUMIDITY_PCT, 150, false],
  ];
  for (const [field, typed, allowOutOfRange] of cases) {
    it(`${field.label} ${typed} is flagged with a note`, () => {
      expect(entryRefusal(boundsOf(field, allowOutOfRange), {kind: 'number', si: typed})).not.toBe('');
    });
  }
});
