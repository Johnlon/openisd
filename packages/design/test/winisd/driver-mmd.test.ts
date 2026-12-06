import {describe, expect, it} from 'vitest';
import {DriverRecordConverter} from '../../domain/driverRecordConverter.js';
import {createEngine} from '../../engine/Engine.js';

const datasheet = 'https://audiotechnology.dk/files/datasheet/10_a_77_25_10_flexunits_woofer.pdf';

function reading(actual_reading: string, read_value: number, read_precision: number) {
  return {readings: {manufacturer_datasheet: {actual_reading, read_value, read_precision}}};
}

// AudioTechnology Flexunits 10 A 77 25 10, with the printed Mms omitted to exercise derivation.
function convert(woofer: Record<string, ReturnType<typeof reading>>) {
  return new DriverRecordConverter(createEngine()).driverYmlToOpenisdAndWdr(JSON.stringify({
    uuid: {value: 'ccd7768b-19b5-4595-920f-1eacb79783f9'},
    brand: {value: 'AudioTechnology'},
    manufacturer: {value: 'AudioTechnology'},
    model: {value: '10 A 77 25 10'},
    sku: {value: '10-a-77-25-10'},
    driver_type: {value: ['woofer']},
    data_sources: {value: {manufacturer_datasheet: datasheet}},
    specs: {woofer},
  }));
}

const flexunits = {
  Mmd_kg: reading('39,7 g', 0.0397, 0.00005),
  Sd_m2: reading('326 cm²', 0.0326, 0.00005),
  Re_ohm: reading('5,5 Ω', 5.5, 0.05),
  Fs_hz: reading('25 Hz', 25, 0.5),
  Qes: reading('0,29', 0.29, 0.005),
  Qms: reading('2,32', 2.32, 0.005),
  Vas_m3: reading('140 Liter', 0.14, 0.0005),
};

describe('Mmd in driver files', () => {
  it('projects the datasheet reading with its precision and record source, and exports the Mms derived with air load', () => {
    const {openisd, wdr, errors} = convert(flexunits);
    expect(errors.filter(error => error.level === 'error')).toEqual([]);
    expect(JSON.parse(openisd ?? '{}')).toMatchObject({
      data_sources: {value: {manufacturer_datasheet: datasheet}},
      specs: {woofer: {Mmd_kg: {
        state: 'E', value: 0.0397, precision: 0.00005,
      }}},
    });
    const mass = /^Mms=(.+)$/m.exec(wdr ?? '')?.[1];
    expect(Number(mass)).toBeCloseTo(0.04647, 5);
    expect(wdr).not.toMatch(/^Mmd=/m);
  });

  it('keeps the printed Mms and reports a disagreement with the Mmd and Sd readings', () => {
    const {wdr, errors} = convert({...flexunits, Mms_kg: reading('43 g', 0.043, 0.0005)});
    expect(wdr).toMatch(/^Mms=0\.043$/m);
    expect(errors.some(error => error.field === 'Mms_kg' && /Mms differs.*Using Mmd and Sd/.test(error.message))).toBe(true);
  });

  it('accepts a rounded Mms inside the precision of the readings', () => {
    const {wdr, errors} = convert({...flexunits, Mms_kg: reading('46 g', 0.046, 0.0005)});
    expect(wdr).toMatch(/^Mms=0\.046$/m);
    expect(errors.some(error => error.field === 'Mms_kg' && /Using Mmd and Sd/.test(error.message))).toBe(false);
  });

  it('loads and exports a record with no Mmd, saving the calculated Mmd marked C', () => {
    const {Mmd_kg: _mmd, ...withoutMmd} = flexunits;
    const {openisd, wdr, errors} = convert({...withoutMmd, Mms_kg: reading('43 g', 0.043, 0.0005)});
    expect(errors.filter(error => error.level === 'error')).toEqual([]);
    expect(openisd).toMatch(/"Mmd_kg": \{[^}]*"state": "C"/);
    expect(openisd).toMatch(/"Mms_kg": \{[^}]*"state": "E",\s*"value": 0\.043/);
    expect(wdr).toMatch(/^Mms=0\.043$/m);
  });
});
