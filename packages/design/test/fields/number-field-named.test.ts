/** `NumberField.BY_KEY.get(key)`: the first member claiming a record key, or `undefined`. */
import {describe, expect, it} from 'vitest';
import {NumberField} from '../../fields/field.js';

describe('NumberField.BY_KEY', () => {
  it('answers every member\'s key with the first member that claims it', () => {
    expect(NumberField.ALL.length).toBeGreaterThan(0);
    for (const field of NumberField.ALL) {
      expect(NumberField.BY_KEY.get(field.value)).toBe(NumberField.ALL.find(f => f.value === field.value));
    }
  });

  it('answers undefined for a key no field claims', () => {
    expect(NumberField.BY_KEY.get('no_such_field')).toBeUndefined();
  });
});
