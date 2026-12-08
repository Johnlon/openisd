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

describe('one-way Xmax worked out where no source states a convention', () => {
  const from = (role: string, values: Record<string, number>) => Object.fromEntries(Object.entries(values)
    .map(([field, value]) => [field, {readings: {[role]: {
      ...reading(`${value}`, value), ...(field === 'Xmax_m' ? {convention: 'not-stated'} : {})}}}]));
  const sheet = (values: Record<string, number>) => from('manufacturer_datasheet', values);
  const workedOut = {state: 'C', value: 'one-way'};
  const unknown = {level: 'warn', field: 'woofer.Xmax_m', message: 'excursion convention is unknown'};

  it('takes it from the same source\'s displacement volume, and keeps the printed number', () => {
    const {woofer, notes} = project(driverWith(sheet({Xmax_m: 0.003, Sd_m2: 0.03447, Vd_m3: 0.000103})));
    expect(woofer.Xmax_m).toEqual({state: 'E', value: 0.003, precision: 0.0005});
    expect(woofer.Xmax_convention).toEqual(workedOut);
    expect(notes).not.toContainEqual(unknown);
  });

  it('takes it from the voice coil and gap heights', () => {
    const {woofer} = project(driverWith(sheet({Xmax_m: 0.0096, Hc_m: 0.025, Hg_m: 0.0115})));
    expect(woofer.Xmax_convention).toEqual(workedOut);
  });

  it.each([
    ['the heights fit peak-to-peak while the volume fits one-way',
      sheet({Xmax_m: 0.008, Hc_m: 0.014, Hg_m: 0.006, Sd_m2: 0.033, Vd_m3: 0.000264})],
    ['the heights fit both and there is no volume', sheet({Xmax_m: 0.004, Hc_m: 0.010, Hg_m: 0.006})],
    ['the volume comes from another source',
      {...sheet({Xmax_m: 0.003, Sd_m2: 0.03447}), ...from('manufacturer_product_page', {Vd_m3: 0.000103})}],
    ['the volume does not match', sheet({Xmax_m: 0.003, Sd_m2: 0.03447, Vd_m3: 0.000207})],
  ])('leaves it unknown when %s', (_case, specs) => {
    const {woofer, notes} = project(driverWith(specs));
    expect(woofer.Xmax_convention).toEqual({state: 'N'});
    expect(notes).toContainEqual(unknown);
  });

  it('takes it from any one source that prints the same Xmax with its own Sd and Vd', () => {
    const page = from('manufacturer_product_page', {Xmax_m: 0.003, Sd_m2: 0.03447, Vd_m3: 0.000103});
    const specs = {...page, Xmax_m: {readings: {
      ...sheet({Xmax_m: 0.003}).Xmax_m!.readings, ...page.Xmax_m!.readings}}};
    expect(project(driverWith(specs)).woofer.Xmax_convention).toEqual(workedOut);
  });

  it.each(['SEAS', 'Dayton Audio', 'GRS'])('takes it from the volume for %s like any other maker', maker => {
    const text = driverWith(sheet({Xmax_m: 0.003, Sd_m2: 0.03447, Vd_m3: 0.000103})).replaceAll('Acme', maker);
    expect(project(text).woofer.Xmax_convention).toEqual(workedOut);
  });

  it('keeps a stated peak-to-peak although the volume matches', () => {
    const specs = sheet({Xmax_m: 0.003, Sd_m2: 0.03447, Vd_m3: 0.000103});
    const stated = {...specs, Xmax_m: {readings: {manufacturer_datasheet: {
      ...reading('0.003', 0.003), convention: 'peak-to-peak', convention_wording: 'peak to peak'}}}};
    expect(project(driverWith(stated)).woofer.Xmax_convention).toEqual({state: 'E', value: 'peak-to-peak'});
  });
});
