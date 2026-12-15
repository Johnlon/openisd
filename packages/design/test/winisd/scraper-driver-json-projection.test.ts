import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parse} from 'yaml';
import {DriverRecordConverter} from '../../domain/driverRecordConverter.js';
import {openISDDeviceJsonSchema} from '../../domain/openisdSchema.js';
import {createEngine} from '../../engine/Engine.js';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'scraper-driver-json');

const engine = createEngine();

/** Today's scraper record: no quality.missing, no quality.cross_source_only, driver_type.value an
 *  array, and a `printed` list. Copied from the read-only db (morel/tiw-634nd). */
const NEW_RECORD = readFileSync(join(FIXTURES, 'morel-tiw-634nd.driver.json'), 'utf8');
/** An older record: quality.missing and quality.cross_source_only present, driver_type.value a bare string. */
const OLD_RECORD = readFileSync(join(FIXTURES, 'bc-10bg76-8.driver.json'), 'utf8');

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function at(v: unknown, key: string): unknown {
  if (!isRecord(v)) throw new Error(`expected an object holding ${key}`);
  return v[key];
}

function project(text: string) {
  return new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(text);
}

function keysOf(text: string | null): string[] {
  assert.ok(text !== null, 'a projection was produced');
  const parsed: unknown = parse(text);
  assert.ok(typeof parsed === 'object' && parsed !== null, 'a record');
  return Object.keys(parsed);
}

describe('driver.json the scraper writes today', () => {
  it('today\'s record (no quality.missing, array driver_type, printed) projects without errors', () => {
    const result = project(NEW_RECORD);
    assert.deepEqual(result.errors.filter(e => e.level === 'error'), []);
    assert.ok(result.openisd !== null && result.wdr !== null);
  });

  it('an older record (quality.missing present, string driver_type) still projects without errors', () => {
    const result = project(OLD_RECORD);
    assert.deepEqual(result.errors.filter(e => e.level === 'error'), []);
    assert.ok(result.openisd !== null && result.wdr !== null);
  });

  it('keeps the catalogue credit with exported driver JSON without replacing its notes or source links', () => {
    const input: unknown = JSON.parse(NEW_RECORD);
    assert.ok(isRecord(input));
    input.comment = {value: 'Existing driver notes'};
    const result = project(JSON.stringify(input));
    assert.deepEqual(result.errors.filter(error => error.level === 'error'), []);
    const record = openISDDeviceJsonSchema.parse(JSON.parse(result.openisd ?? 'null'));
    const credit = 'Compiled from manufacturer specifications by OpenISD. If you share this record, please credit OpenISD: https://openisd.app/';
    assert.equal(record.comment?.value, 'Existing driver notes\n\n' + credit);
    assert.deepEqual(record.data_sources.value, at(input.data_sources, 'value'));
    assert.equal(result.wdr?.split(credit).length, 2);
    const again = project(JSON.stringify({...input, comment: record.comment}));
    const repeat = openISDDeviceJsonSchema.parse(JSON.parse(again.openisd ?? 'null'));
    assert.equal(repeat.comment?.value, record.comment?.value);
    assert.equal(again.wdr?.split(credit).length, 2);
  });

  it('openisd.json carries no printed key', () => {
    assert.ok(NEW_RECORD.includes('"printed"'), 'the fixture must carry printed, or this proves nothing');
    assert.ok(!keysOf(project(NEW_RECORD).openisd).includes('printed'));
  });

  it('the .wdr carries no printed text', () => {
    assert.ok(project(NEW_RECORD).wdr?.toLowerCase().includes('printed') === false);
  });

  it('the quality summary stays in driver.json: openisd.json (the slim model) carries none (QO395)', () => {
    const record: unknown = parse(project(NEW_RECORD).openisd ?? 'null');
    assert.ok(isRecord(record));
    assert.ok(!('quality' in record), 'openisd.json has no quality');
  });

  it('a string driver_type and a one-element array parse to the same list', () => {
    const rolesOf = (value: unknown): readonly string[] => {
      const record: unknown = parse(OLD_RECORD);
      const type = at(record, 'driver_type');
      if (!isRecord(type)) throw new Error('expected driver_type');
      type.value = value;
      const openisd = project(JSON.stringify(record)).openisd;
      return openISDDeviceJsonSchema.parse(parse(openisd ?? 'null')).driver_type.value;
    };
    assert.deepEqual(rolesOf('subwoofer'), ['subwoofer']);
    assert.deepEqual(rolesOf(['subwoofer']), ['subwoofer']);
  });
});

describe('records whose T/S values disagree (QO414: consistency warnings never refuse a record)', () => {
  // w137a-854-8 disagreed only while its published Re/BL were converted per coil (#512,
  // bugs/BUG_20261114_engine-per-coil-basis.md); as published it agrees, and its 3 coils with no
  // stated wiring are a warning of their own (QO909).
  it('bliesma w137a-854-8 (3 voice coils) projects as published with no disagreement, and warns the wiring is not stated', () => {
    const text = readFileSync(join(FIXTURES, 'bliesma-w137a-854-8.driver.json'), 'utf8');
    const result = project(text);
    assert.deepEqual(result.errors.filter(e => e.level === 'error'), []);
    assert.ok(result.openisd !== null && result.wdr !== null);
    assert.deepEqual(result.errors.filter(e => e.message.includes(' differs by ')).map(e => e.message), []);
    assert.ok(result.errors.some(e => e.level === 'warn' && e.field === 'VCCon' && /Measured wiring not stated/.test(e.message)));
  });

  for (const code of ['w137p-854-8']) {
    it(`bliesma ${code} (3 voice coils, printed T/S disagree) projects; the disagreement is a warning only`, () => {
      const text = readFileSync(join(FIXTURES, `bliesma-${code}.driver.json`), 'utf8');
      const result = project(text);
      assert.deepEqual(result.errors.filter(e => e.level === 'error'), []);
      assert.ok(result.openisd !== null && result.wdr !== null);
      assert.deepEqual(result.errors.filter(e => e.message.includes(' differs by ')), [
        {
          level: 'warn',
          field: 'Fs_hz',
          message: 'Fs differs by 0.8%. Using Mms and Cms gives 32.07 Hz. The box shows 31.80 Hz. '
            + 'Fix any incorrect value. To recalculate a value from the remaining inputs, empty its box.',
        },
        {
          level: 'warn',
          field: 'Rms_kg_per_s',
          message: 'Rms differs by 2.0%. Using Fs, Mms and Qms gives 0.73524 Ns/m. The box shows 0.75 Ns/m. '
            + 'Fix any incorrect value. To recalculate a value from the remaining inputs, empty its box.',
        },
      ]);
    });
  }
});
