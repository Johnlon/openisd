import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import '../../winisd/bridge.js';
import {WinISDDriver} from '../../winisd/winisdDriver.js';
import {driverDeviceJsonSchema} from '../../domain/openisdSchema.js';
import {parseBridgeProjectionResult} from './bridge-projection-result.js';

function project(text: string) {
  const result = parseBridgeProjectionResult(globalThis.driverYmlToOpenisdAndWdr(text));
  const refusals = result.errors.filter(error => error.level === 'error');
  assert.ok(result.openisd && result.wdr && refusals.length === 0, JSON.stringify(refusals));
  const {specs: {woofer}} = driverDeviceJsonSchema.parse(JSON.parse(Buffer.from(result.openisd, 'base64').toString('utf8')));
  assert.ok(woofer);
  return {woofer, notes: result.errors, wdr: result.wdr};
}

function driverWith(woofer: Record<string, unknown>): string {
  return JSON.stringify({
    uuid: {value: '00000000-0000-4000-8000-000000000000'},
    manufacturer: {value: 'Acme'},
    brand: {value: 'Acme'},
    model: {value: 'Widget'},
    sku: {value: 'acme-widget'},
    driver_type: {value: ['woofer']},
    data_sources: {value: {}},
    specs: {woofer},
  });
}

function reading(actual_reading: string, read_value: number) {
  return {actual_reading, read_value, read_precision: 0.0005};
}

describe('bridge excursion conventions', () => {
  it('keeps the winning printed value, precision and explicit convention', () => {
    const {woofer} = project(driverWith({Xlim_m: {readings: {
      manufacturer_datasheet: {...reading('15 mm (p-p)', 0.015), convention: 'peak-to-peak', convention_wording: '(p-p)'},
      manufacturer_product_page: {...reading('±15 mm', 0.015), convention: 'one-way', convention_wording: '±'},
    }}}));
    expect(woofer.Xlim_m).toEqual({state: 'E', value: 0.015, precision: 0.0005});
    expect(woofer.Xlim_convention).toEqual({state: 'E', value: 'peak-to-peak'});
  });

  it('takes the convention from an equal reading of the same field', () => {
    const {woofer} = project(driverWith({Xmax_m: {readings: {
      manufacturer_datasheet: reading('15 mm', 0.015),
      manufacturer_product_page: {...reading('±15.0 mm', 0.015), read_precision: 0.00005, convention: 'one-way'},
    }}}));
    expect(woofer.Xmax_m).toEqual({state: 'E', value: 0.015, precision: 0.0005});
    expect(woofer.Xmax_convention).toEqual({state: 'E', value: 'one-way'});
  });

  it('keeps printed Xmax in OpenISD and writes one-way Xmax to WinISD', () => {
    const {woofer, wdr} = project(driverWith({Xmax_m: {readings: {
      manufacturer_datasheet: {...reading('12 mm (p-p)', 0.012), convention: 'peak-to-peak'},
    }}}));
    expect(woofer.Xmax_m).toEqual({state: 'E', value: 0.012, precision: 0.0005});
    expect(woofer.Xmax_convention).toEqual({state: 'E', value: 'peak-to-peak'});
    expect(Number(WinISDDriver.fromWdrIni(Buffer.from(wdr, 'base64').toString('utf8')).cell('Xmax').value)).toBe(0.006);
  });

  it('stores an unknown convention with a field note when no source states one', () => {
    const {woofer, notes} = project(driverWith({Xmax_m: {
      definition: 'linear excursion limit as printed — stored in m, not mm; each reading states whether its source printed it one-way, peak-to-peak or without saying',
      readings: {manufacturer_datasheet: reading('15 mm', 0.015)},
    }}));
    expect(woofer.Xmax_m).toEqual({state: 'E', value: 0.015, precision: 0.0005});
    expect(woofer.Xmax_convention).toEqual({state: 'N'});
    expect(notes).toContainEqual({level: 'warn', field: 'woofer.Xmax_m', message: 'excursion convention is unknown'});
  });

  describe.each([
    {field: 'Xmax_m', conventionField: 'Xmax_convention'},
    {field: 'Xlim_m', conventionField: 'Xlim_convention'},
  ] as const)('$field scraped alongside a source with no stated convention', ({field, conventionField}) => {
    it.each(['one-way', 'peak-to-peak', 'not-stated', 'absent'] as const)('projects a primary reading with convention %s', convention => {
      const stated = convention === 'one-way' || convention === 'peak-to-peak';
      const primary = {
        actual_reading: stated ? `5.63 mm (${convention})` : '5.63 mm',
        read_value: 0.00563,
        read_precision: 0.000005,
        ...(convention === 'absent' ? {} : {convention, convention_wording: stated ? convention : 'Excursion limit'}),
      };
      const {woofer, notes} = project(driverWith({[field]: {readings: {
        manufacturer_datasheet: primary,
        manufacturer_product_page: {
          actual_reading: '5.63 mm', read_value: 0.00563, read_precision: 0.000005,
          convention: 'not-stated', convention_wording: 'Excursion limit',
        },
      }}}));
      expect(woofer[field]).toEqual({state: 'E', value: 0.00563, precision: 0.000005});
      expect(woofer[conventionField]).toEqual(stated ? {state: 'E', value: convention} : {state: 'N'});
      expect(notes.some(note =>
        note.level === 'warn' && note.field === `woofer.${field}` && note.message === 'excursion convention is unknown'
      )).toBe(!stated);
    });
  });

  it.each([[0.008, 0.004], [0.004, 0.008]])(
    'uses a factor-of-two reading only for review (%s and %s)',
    (chosen, alternate) => {
      const {woofer, notes} = project(driverWith({Xmax_m: {readings: {
        manufacturer_datasheet: reading(`${chosen * 1000} mm`, chosen),
        manufacturer_product_page: {...reading(`±${alternate * 1000} mm`, alternate), convention: 'one-way'},
      }}}));
      expect(woofer.Xmax_m).toEqual({state: 'E', value: chosen, precision: 0.0005});
      expect(woofer.Xmax_convention).toEqual({state: 'N'});
      expect(notes).toContainEqual({level: 'warn', field: 'woofer.Xmax_m', message: 'excursion convention is unknown'});
      const review = notes.find(note => note.level === 'warn' && note.field === 'woofer.Xmax_m' &&
        /factor of two.*review/.test(note.message));
      expect(review).toBeDefined();
    },
  );

  it('continues to project an older excursion reading as before', () => {
    const {woofer, notes} = project(driverWith({Xmax_m: {
      definition: 'one-way linear excursion limit — stored in m, not mm',
      readings: {manufacturer_datasheet: reading('15 mm', 0.015)},
    }}));
    expect(woofer.Xmax_m).toEqual({state: 'E', value: 0.015, precision: 0.0005});
    expect(woofer.Xmax_convention).toBeUndefined();
    expect(notes.some(note => note.field === 'woofer.Xmax_m')).toBe(false);
  });

  it('projects the Jensen 10 Blackbird 100-16 file', () => {
    const file = new URL('../fixtures/excursion/10-blackbird-100-16.json', import.meta.url);
    const {woofer} = project(readFileSync(file, 'utf8'));
    expect(woofer.Xmax_m).toEqual({state: 'E', value: 0.001, precision: 0.0005});
    expect(woofer.Xmax_convention).toEqual({state: 'E', value: 'one-way'});
  });
});
