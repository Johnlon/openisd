/**
 * The bundled driver repo.
 *
 * `createBundledRepo` with the driver data: which index file, which shape reader, which domain
 * seam. The mechanism is proven in bundledRepo.test.ts; what these pin is the data — the URLs
 * are built on the app base the composition root hands in, the index goes through the driver
 * reader, and `load()` yields an OpenISDDriver from a real record.
 *
 * `drivers-index.json` is a build artifact: its shape is checked on the way in. The reader
 * answers either the rows or every problem, each naming the row and the field, so a bundler
 * that drifts from the declared row is caught at the app's door.
 */
import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import type {CatalogueBundle} from '../src/repos/catalogueBundle.js';
import {createBundledDriverRepo, readBundledDriverIndex} from '../src/repos/bundledDriverRepo.js';
import {OpenISDDriver} from '@openisd/design';
import {createEngine} from '@openisd/design/engine';

const engine = createEngine();

const driverRecord = OpenISDDriver.empty(engine).toOpenIsdDeviceJson();

const driverRow = {
  uuid: '04500ae1-56fb-488c-9bef-11482bafeb94',
  path: 'tang-band/w5-1138smf/openisd.yml',
  name: 'Tang Band W5-1138SMF',
  dq: false,
  discontinued: false,
  datasheet: 'https://example.test/w5.pdf',
  productPage: null,
  listingPage: null,
  chips: ['woofer', 'sub'],
  canonical: 'Subwoofer',
  Fs_hz: 45,
  Sd_m2: 0.0075,
  Xmax_m: 0.0093,
  Vd_m3: null,
  Znom_ohm: 4,
  freq_low_hz: 30,
  freq_high_hz: null,
  sizeFromSd_in: 8,
};

const radiatorRow = {
  uuid: '1a2b3c4d-0000-4000-8000-000000000001',
  path: 'dayton-audio/nd140-pr/openisd.yml',
  name: 'Dayton Audio ND140-PR',
  dq: false,
  discontinued: false,
  datasheet: null,
  productPage: 'https://example.test/nd140-pr',
  listingPage: null,
  Fs_hz: 44.2,
  Sd_m2: 0.00866,
  Xmax_m: null,
  Vd_m3: null,
  Mms_kg: 0.0164,
  Cms_m_per_N: null,
  Vas_m3: 0.0084,
  Qms: 4.02,
};

/** A bundle source holding the given rows and records. */
function bundleOf(driverRows: unknown, drivers: Record<string, unknown>): () => Promise<CatalogueBundle> {
  return async () => ({ url: '/catalogue.json', build: 'b-test', driverRows, passiveRadiatorRows: [], drivers, passiveRadiators: {} });
}

describe('createBundledDriverRepo', () => {
  it('reads the driver rows of the catalogue file and loads a driver record as an OpenISDDriver', async () => {
    const uuid = driverRecord.uuid.value;
    const repo = createBundledDriverRepo({
      bundle: bundleOf([{ ...driverRow, uuid, path: 'brand/drv' }], { [uuid]: driverRecord }), engine, maxAge_ms: 60_000, now: () => 0,
    });
    const rows = await repo.index();
    assert.equal(rows[0].uuid, uuid);
    const driver = await repo.load(uuid);
    assert.ok(driver instanceof OpenISDDriver);
    assert.equal(driver.uuid(), uuid);
  });

  it('refuses a radiator-shaped index through the driver reader, naming the missing column', async () => {
    const repo = createBundledDriverRepo({ bundle: bundleOf([radiatorRow], {}), engine, maxAge_ms: 60_000, now: () => 0 });
    await assert.rejects(repo.index(), (e: Error) => e.message.includes('[0].chips'));
  });
});

describe('readBundledDriverIndex', () => {
  it('returns the rows of a well-formed index, every field carried through', () => {
    const out = readBundledDriverIndex([driverRow]);
    assert.ok('rows' in out);
    assert.deepEqual(out.rows, [driverRow]);
  });

  it('carries a printed nominal size when the row states one; a row without the key states none', () => {
    const out = readBundledDriverIndex([{ ...driverRow, nominalSize_cm: 20.32 }, driverRow]);
    assert.ok('rows' in out);
    assert.equal(out.rows[0].nominalSize_cm, 20.32);
    assert.equal('nominalSize_cm' in out.rows[1], false);
    const bad = readBundledDriverIndex([{ ...driverRow, nominalSize_cm: 'eight' }]);
    assert.ok('problems' in bad);
    assert.ok(bad.problems.some(p => p.includes('[0].nominalSize_cm')));
  });

  it('refuses a payload that is not an array', () => {
    const out = readBundledDriverIndex({ files: [] });
    assert.ok('problems' in out);
    assert.match(out.problems[0], /expected an array/);
  });

  it('names the row and the field for every problem, and reports them all', () => {
    const out = readBundledDriverIndex([
      { ...driverRow, uuid: 7 },
      { ...driverRow, Fs_hz: 'forty-five', chips: 'woofer' },
    ]);
    assert.ok('problems' in out);
    assert.ok(out.problems.some(p => p.includes('[0].uuid')), out.problems.join('\n'));
    assert.ok(out.problems.some(p => p.includes('[1].Fs_hz')), out.problems.join('\n'));
    assert.ok(out.problems.some(p => p.includes('[1].chips')), out.problems.join('\n'));
  });

  it('refuses a missing nullable field — absent is not null', () => {
    const { Vd_m3: _dropped, ...withoutVd } = driverRow;
    void _dropped;
    const out = readBundledDriverIndex([withoutVd]);
    assert.ok('problems' in out);
    assert.ok(out.problems.some(p => p.includes('[0].Vd_m3')));
  });

  it('refuses a driver row missing a driver-only column', () => {
    const out = readBundledDriverIndex([radiatorRow]);
    assert.ok('problems' in out);
    assert.ok(out.problems.some(p => p.includes('[0].chips')));
  });
});
