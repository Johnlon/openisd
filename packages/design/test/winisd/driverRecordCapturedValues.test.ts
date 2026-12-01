import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parse, stringify as stringifyYaml} from 'yaml';
import {DriverRecordConverter} from '../../domain/driverRecordConverter.js';
import {createEngine} from '../../engine/Engine.js';
import {withNamedWiringReadings} from '../fixtures/scraperWiringShape.js';

const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'corpus', 'dayton-ce28n-4.driver.yml');

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

describe('a printed nominal size in a scraper record', () => {
  it('reaches openisd.json', () => {
    const record: unknown = parse(withNamedWiringReadings(readFileSync(FIXTURE, 'utf8')));
    assert.ok(isRecord(record));
    const sized = stringifyYaml({...record, nominal_size_cm: {value: 20.32, origin: 'manufacturer_product_page'}});
    const converted = new DriverRecordConverter(createEngine()).driverYmlToOpenisdAndWdr(sized);
    assert.deepEqual(converted.errors.filter(e => e.level === 'error'), []);
    assert.ok(converted.openisd !== null);
    const file: unknown = JSON.parse(converted.openisd);
    assert.ok(isRecord(file));
    assert.deepEqual(file.nominal_size_cm, {value: 20.32});
  });
});
