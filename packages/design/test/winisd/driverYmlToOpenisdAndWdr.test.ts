import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {parse, stringify as stringifyYaml} from 'yaml';
import {DriverRecordConverter} from '../../domain/driverRecordConverter.js';
import {OpenISDDriver} from '../../domain/driver/openISDDriver.js';
import {OpenISDPassiveRadiatorStandalone} from '../../domain/passiveRadiator/openISDPassiveRadiatorStandalone.js';
import {createEngine} from '../../engine/Engine.js';
import {WinISDDriver} from '@openisd/design/winisd';
import {winISDDriverToOpenISDDeviceJson} from '../../domain/winIsdDriverImport.js';
import {checkOpenisdRoundTrip} from '../../../../scripts/roundTripGate.mjs';
import {withNamedWiringReadings} from '../fixtures/scraperWiringShape.js';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** Walks a parsed YAML/JSON `unknown` value one key/index at a time, throwing the moment a step
 *  does not match the shape expected — this file's only way to read into fixture-parsed data,
 *  never a cast. */
function at(v: unknown, ...path: (string | number)[]): unknown {
  let cur = v;
  for (const key of path) {
    if (typeof key === 'number') {
      if (!Array.isArray(cur)) throw new Error(`expected an array at [${key}], got ${typeof cur}`);
      cur = cur[key];
    } else {
      if (!isRecord(cur)) throw new Error(`expected an object at .${key}, got ${typeof cur}`);
      cur = cur[key];
    }
  }
  return cur;
}

function asString(v: unknown): string {
  if (typeof v !== 'string') throw new Error(`expected a string, got ${typeof v}`);
  return v;
}

/** The engine every projection in this file uses — factory settings, as the bridge's own. */
const engine = createEngine();

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'corpus');

/** A real `driver.yml`: Dayton CE28N-4, a woofer-section record carrying `scraper_meta`, in the
 *  scraper's QO914 VCCon shape (`withNamedWiringReadings`). */
function daytonDriverYml(): string {
  return withNamedWiringReadings(readFileSync(join(FIXTURES, 'dayton-ce28n-4.driver.yml'), 'utf8'));
}

/** A vendored driver.json, in the scraper's QO914 VCCon shape. */
function scraperTupleFixture(name: string): string {
  return withNamedWiringReadings(readFileSync(join(FIXTURES, name), 'utf8'));
}


describe('driverYmlToOpenisdAndWdr', () => {
  describe('driverYmlToOpenisdAndWdr — one call, both derived files, one error array', () => {
    it('accepts the scraper\'s new driver.json shape: discontinued present, no quality.invalid, issue or cross_references; drops discontinued (QO395)', () => {
      const record: unknown = parse(daytonDriverYml());
      if (!isRecord(record) || !isRecord(record.quality) || !isRecord(record.scraper_meta)) throw new Error('fixture shape');
      const {invalid: _invalid, issue: _issue, cross_references: _cross, ...quality} = record.quality;
      const {pdf_corroboration: _pdf, datasheet_fallback: _fallback, manufacturer_datasheet: _datasheet, ...scraperMeta} = record.scraper_meta;
      const newShape = {...record, discontinued: false, quality, scraper_meta: scraperMeta};
      const result = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(JSON.stringify(newShape));
      assert.deepEqual(result.errors.filter(e => e.level === 'error'), []);
      assert.ok(result.openisd !== null && result.wdr !== null);
      assert.equal('discontinued' in JSON.parse(result.openisd), false, 'the slim model carries no discontinued');
    });

    it('still accepts an old record that carries quality.cross_references and the old scraper_meta keys', () => {
      const record: unknown = parse(daytonDriverYml());
      if (!isRecord(record) || !isRecord(record.quality)) throw new Error('fixture shape');
      const old = {...record, quality: {...record.quality, cross_references: []}};
      const result = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(JSON.stringify(old));
      assert.deepEqual(result.errors.filter(e => e.level === 'error'), []);
      assert.ok(result.openisd !== null);
    });

    // BL as driver.json states it (QO900 R1); Re printed per coil ("2 x 2.4 Ω") is stored for the
    // measured wiring, series here: 2 · 2.4 = 4.8 Ω, marked E (QO915, QO919).
    it('projects BL as stated and the per-coil Re for the series wiring into the app record and the WDR', () => {
      const source = scraperTupleFixture('sb-acoustics-sw26dac76-3-dv.driver.json');
      const {openisd, wdr, errors} = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(source);
      assert.ok(openisd !== null, `fixture projects; errors: ${JSON.stringify(errors)}`);
      assert.ok(wdr !== null, `fixture writes WDR; errors: ${JSON.stringify(errors)}`);

      const app: unknown = parse(openisd);
      assert.ok(Math.abs(Number(at(app, 'specs', 'woofer', 'Re_ohm', 'value')) - 4.8) < 1e-12);
      assert.equal(at(app, 'specs', 'woofer', 'BL_Tm', 'value'), 19.4);
      assert.equal(at(app, 'specs', 'woofer', 'Re_basis'), undefined);
      assert.equal(at(app, 'specs', 'woofer', 'BL_basis'), undefined);
      assert.equal(at(app, 'specs', 'woofer', 'numVC', 'value'), 2);
      assert.deepEqual(at(app, 'specs', 'woofer', 'VCCon'), {state: 'E', value: 'series'}, 'the app record names the wiring (QO914)');
      assert.equal(at(app, 'specs', 'woofer', 'BL_Tm', 'readings'), undefined,
        'the raw source readings stay in driver.json');

      const winisd = WinISDDriver.fromWdrIni(wdr);
      assert.equal(winisd.cell('Re').value, '4.8');
      assert.equal(winisd.cell('BL').value, '19.4');
      assert.deepEqual(errors.filter(error => error.level === 'error'), []);
    });

    it('a single-coil sheet leaves values unchanged and produces no warnings about basis', () => {
      const source = daytonDriverYml();
      const {openisd, errors} = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(source);
      assert.ok(openisd !== null);
      const app: unknown = parse(openisd);
      // dayton-ce28n-4 prints Re 3.79 Ω, numVC 1, VCCon "1" (parallel): one coil, so nothing is derived.
      assert.equal(at(app, 'specs', 'woofer', 'Re_ohm', 'value'), 3.79);
      assert.equal(at(app, 'specs', 'woofer', 'numVC', 'value'), 1);
      assert.equal(at(app, 'specs', 'woofer', 'VCCon', 'value'), 'parallel');
      assert.equal(at(app, 'specs', 'woofer', 'Re_basis'), undefined);
      assert.equal(at(app, 'specs', 'woofer', 'BL_basis'), undefined);
      assert.ok(!errors.some(e => e.message.toLowerCase().includes('basis')));
    });

    it('rejects a section containing voice_coil naming the key', () => {
      const record = {
        uuid: {value: '00000000-0000-4000-8000-000000000001'},
        manufacturer: {value: 'Acme'},
        brand: {value: 'Acme'},
        model: {value: 'Test'},
        driver_type: {value: ['woofer']},
        data_sources: {value: {}},
        specs: {
          woofer: {
            Fs_hz: {readings: {manual: {actual_reading: '30', read_value: 30}}},
            voice_coil: {
              BL_Tm: {readings: {manual: {actual_reading: '10', read_value: 10}}},
            },
          },
        },
      };
      const {errors} = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
      // The converter passes the unknown key on for the record schema to refuse: the error names it.
      assert.ok(errors.some(error => error.level === 'error' && error.message.includes('voice_coil')),
        `errors should name the voice_coil key; got: ${JSON.stringify(errors)}`);
    });

    it('returns openisd.yml text, wdr text, and an errors array', () => {
      const result = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(daytonDriverYml());

      assert.equal(typeof result.openisd, 'string', 'openisd.yml text');
      assert.equal(typeof result.wdr, 'string', '.wdr text');
      assert.ok(Array.isArray(result.errors), 'errors is always an array, never null');
    });

    it('drops scraper_meta from the emitted openisd.yml', () => {
      const source = daytonDriverYml();
      assert.ok(source.includes('scraper_meta'), 'the fixture must carry scraper_meta, or this proves nothing');

      const { openisd } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(source);

      assert.ok(openisd !== null, 'a readable record produces openisd.yml');
      assert.ok(!openisd.includes('scraper_meta'), 'scraper_meta must not survive into openisd.yml');
    });

    it('emits openisd.json keys sorted alphabetically — deterministic bytes, not driver.yml order', () => {
      // The JSON emitter sorts keys A→Z so the emitted TEXT is canonical. Two
      // records that CARRIED the same data in different insertion orders now produce byte-identical
      // files, and `JSON.parse(text)` → `JSON.stringify` reproduces the very bytes. The old
      // invariant (openisd followed driver.yml's order, per 2026-08-31) is replaced by sorted order.
      const source = daytonDriverYml();
      const { openisd } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(source);
      assert.ok(openisd !== null, 'a readable record produces openisd.json');

      const parsedOpenisd: unknown = parse(openisd);
      if (!isRecord(parsedOpenisd)) throw new Error('expected an object');
      const emitted = Object.keys(parsedOpenisd);
      assert.deepEqual(emitted, [...emitted].sort(),
        'top-level keys are alphabetical');
    });

    it('a rejected reading beside a usable one: the value is the usable one and the readings stay in driver.json (QO177, QO395)', () => {
      // Synthetic Re entry: one usable reading, one source that printed N/A.
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer');
      woofer.Re_ohm = {
        readings: {
          manufacturer_listing_page: {actual_reading: '3.1 Ω', read_value: 3.1},
          manufacturer_datasheet: {actual_reading: 'N/A', rejected: 'no-numeric-value'},
        },
      };
      const { openisd, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
      assert.ok(openisd !== null, `a readable record produces openisd.yml; errors: ${JSON.stringify(errors)}`);

      assert.equal(at(parse(openisd), 'specs', 'woofer', 'Re_ohm', 'readings'), undefined);
      assert.equal(at(parse(openisd), 'specs', 'woofer', 'Re_ohm', 'value'), 3.1);
    });

    it('loading a .wdr text cell never makes a rejected reading and is never NaN', () => {
      const wdr = WinISDDriver.fromWdrIni(
        readFileSync(join(FIXTURES, '..', '..', '..', '..', '..', 'drivers', 'myprobes', 'inconsistencies', 'inconsistency-test-qts-C.wdr'), 'utf8')
          .replace('Fs=38', 'Fs=N/A'));
      const { record, warnings } = winISDDriverToOpenISDDeviceJson(wdr);
      assert.equal(at(record, 'specs', 'woofer', 'Fs_hz'), undefined, 'text cell is not imported as an entry');
      assert.ok(warnings.some(w => w.field === 'Fs' && w.message.includes('not a number')), 'warning emitted for unparsable cell');
    });

    it('writing a driver with a rejected reading writes state N, value 0 to .wdr, and printed text in comment', () => {
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer');
      woofer.Xlim_m = {readings: {manufacturer_datasheet: {actual_reading: 'banana', rejected: 'no-numeric-value'}}};
      const { wdr, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
      assert.ok(wdr !== null, `wdr produced; errors: ${JSON.stringify(errors)}`);
      const parsedWdr = WinISDDriver.fromWdrIni(wdr);
      assert.equal(parsedWdr.cell('Xlim').state, 'not-available');
      const commentLine = wdr.split(/\r?\n/).find(l => l.startsWith('Comment='));
      assert.ok(commentLine !== undefined && commentLine.includes('Xlim_m: manufacturer_datasheet banana - no-numeric-value'), `comment contains Xlim_m: manufacturer_datasheet banana — no-numeric-value, got: ${commentLine}`);
    });

    it('a reading rejected as unit-not-recognised keeps its printed text in the comment, with no unknown-reason warning', () => {
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer');
      woofer.Xlim_m = {readings: {manufacturer_datasheet: {actual_reading: '0.06 ft.³', rejected: 'unit-not-recognised'}}};
      const { wdr, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
      assert.ok(wdr !== null, `wdr produced; errors: ${JSON.stringify(errors)}`);
      assert.deepEqual(errors.filter(e => e.message.includes('unrecognised rejection reason')), []);
      const commentLine = wdr.split(/\r?\n/).find(l => l.startsWith('Comment='));
      assert.ok(commentLine?.includes('Xlim_m: manufacturer_datasheet 0.06 ft.³ - unit-not-recognised'), `got: ${commentLine}`);
    });

    it('a multiple-values refusal is known, preserved, and not warned as an unknown reason', () => {
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer');
      woofer.Basket_m = {readings: {
        manufacturer_product_page: {
          actual_reading: '63/60 mm (Installation front/rear)',
          rejected: 'multiple-values',
        },
      }};
      const {openisd, wdr, errors} = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
      assert.ok(openisd !== null && wdr !== null, `projection produced; errors: ${JSON.stringify(errors)}`);
      assert.deepEqual(at(parse(openisd), 'specs', 'woofer', 'Basket_m', 'readings', 'manufacturer_product_page'), {
        actual_reading: '63/60 mm (Installation front/rear)', rejected: 'multiple-values',
      });
      assert.deepEqual(errors.filter(error => error.message.includes('unrecognised rejection reason')), []);
    });

    it('writing a rejected reading on a numeric field writes value 0, state N, and printed text in comment', () => {
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer');
      woofer.Hg_m = {readings: {manufacturer_datasheet: {actual_reading: '143c cm²', rejected: 'no-numeric-value'}}};
      const { wdr } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
      assert.ok(wdr !== null);
      const parsedWdr = WinISDDriver.fromWdrIni(wdr);
      assert.equal(parsedWdr.cell('Hg').value, '0');
      assert.equal(parsedWdr.cell('Hg').state, 'not-available');
      const commentLine = wdr.split(/\r?\n/).find(l => l.startsWith('Comment='));
      assert.ok(commentLine !== undefined && commentLine.includes('Hg_m: manufacturer_datasheet 143c cm² - no-numeric-value'), `comment contains Hg_m: manufacturer_datasheet 143c cm² — no-numeric-value, got: ${commentLine}`);
    });

    it('a scraper entry with every reading rejected is not available and keeps the text', () => {
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer');
      woofer.Xlim_m = {readings: {manufacturer_datasheet: {actual_reading: 'banana', rejected: 'no-numeric-value'}}};
      const { openisd, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
      assert.ok(openisd !== null, `errors: ${JSON.stringify(errors)}`);
      const re = at(parse(openisd), 'specs', 'woofer', 'Xlim_m');
      assert.equal(at(re, 'state'), 'N');
      assert.equal(at(re, 'value'), undefined);
      assert.equal(at(re, 'readings', 'manufacturer_datasheet', 'actual_reading'), 'banana');
    });

    // The scraper refuses a reading that parses outside the field's usual band (QO934/QO935):
    // wavecor/tw030wa21 Fs printed "750 kHz" on the sheet and "750 Hz" on the page.
    it('a reading refused as out-of-physical-range is a known reason: kept, no unknown-reason warning, the other source wins', () => {
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer');
      const refused = {actual_reading: '750 kHz', read_value: 750000, read_precision: 500, rejected: 'out-of-physical-range'};
      woofer.Fs_hz = {readings: {
        manufacturer_datasheet: refused,
        manufacturer_product_page: {actual_reading: '750 Hz', read_value: 750, read_precision: 0.5},
      }};
      const {openisd, errors} = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
      assert.ok(openisd !== null, `errors: ${JSON.stringify(errors)}`);
      assert.deepEqual(errors.filter(e => e.message.includes('unrecognised rejection reason')), []);
      assert.deepEqual(errors.filter(e => e.message.includes('usual range') && e.field.endsWith('Fs_hz')), []);
      const fs = at(parse(openisd), 'specs', 'woofer', 'Fs_hz');
      assert.equal(at(fs, 'state'), 'E');
      assert.equal(at(fs, 'value'), 750);
    });

    it('a field whose only reading was refused as out-of-physical-range is not available and the comment says why', () => {
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer');
      woofer.Xlim_m = {readings: {manufacturer_datasheet:
        {actual_reading: '750 kHz', read_value: 750000, read_precision: 500, rejected: 'out-of-physical-range'}}};
      const {openisd, wdr, errors} = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
      assert.ok(openisd !== null && wdr !== null, `errors: ${JSON.stringify(errors)}`);
      assert.deepEqual(errors.filter(e => e.message.includes('unrecognised rejection reason')), []);
      const re = at(parse(openisd), 'specs', 'woofer', 'Xlim_m');
      assert.equal(at(re, 'state'), 'N');
      assert.equal(at(re, 'readings', 'manufacturer_datasheet', 'rejected'), 'out-of-physical-range');
      const commentLine = wdr.split(/\r?\n/).find(l => l.startsWith('Comment='));
      assert.ok(commentLine?.includes('Xlim_m: manufacturer_datasheet 750 kHz - out-of-physical-range'), `got: ${commentLine}`);
    });

    it('an unknown rejection reason loads and raises one named warning', () => {
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer');
      woofer.Re_ohm = {readings: {
        manufacturer_listing_page: {actual_reading: '3.1 Ω', read_value: 3.1},
        manufacturer_datasheet: {actual_reading: 'tbd', rejected: 'synthetic-new-reason'},
      }};
      const { openisd, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
      assert.ok(openisd !== null, `errors: ${JSON.stringify(errors)}`);
      const named = errors.filter(e => e.message.includes('unrecognised rejection reason'));
      assert.equal(named.length, 1);
      assert.ok(named[0].message.includes('synthetic-new-reason'));
    });

    it('emits a .wdr whose [Driver] section carries the record brand and model', () => {
      const source = daytonDriverYml();
      const record: unknown = parse(source);
      const brandValue = asString(at(record, 'brand', 'value'));
      const modelValue = asString(at(record, 'model', 'value'));

      const { wdr } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(source);

      assert.ok(wdr!.startsWith('[Driver]'), '.wdr opens its [Driver] section');
      assert.ok(wdr!.includes('Brand=' + brandValue), 'Brand row carries the record brand');
      assert.ok(wdr!.includes('Model=' + modelValue), 'Model row carries the record model');
    });

    it('writes the TRUE wiring in the mandatory VCCon row — parallel=1, series=2 — not WinISD\'s save-bug value', () => {
      // `1` = parallel, `2` = series — docs/design/WINISD_SCHEMA.md §3.2, ParState slot 47,
      // verified against WinISD 2026-06-26. VCCon is mandatory, so a record that states no wiring
      // still gets the row.
      //
      // The series case is the one that matters: WinISD's own writer always emits VCCon=1 on save
      // whatever the UI shows (§3.2), so a series driver saved by WinISD is indistinguishable from a
      // parallel one. OpenISD writes the true value instead (OpenISD must not
      // have the same bug). Asserting 2 here is what stops someone reconciling this function against
      // the oracle file s-connection-serial-2vc.wdr, which carries the bug.
      const stated = (vccon: 'series' | 'parallel' | null) => {
        const record: unknown = parse(daytonDriverYml());
        const woofer = at(record, 'specs', 'woofer');
        if (!isRecord(woofer)) throw new Error('expected specs.woofer to be an object');
        if (vccon === null) delete woofer.VCCon;
        else woofer.VCCon = {
          readings: { manufacturer_datasheet: { actual_reading: `wired in ${vccon}`, read_value: vccon } },
        };
        const { wdr } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(stringifyYaml(record));
        return wdr!.split(/\r?\n/).find(l => l.startsWith('VCCon='));
      };

      assert.equal(stated('series'), 'VCCon=2', 'a series-wired record writes 2');
      assert.equal(stated('parallel'), 'VCCon=1', 'a parallel-wired record writes 1');
      assert.equal(stated(null), 'VCCon=1', 'the row is present even when the record states no wiring');
    });

    // QO914 (#514): the scraper's VCCon reading names the wiring, `read_value: "series"|"parallel"`,
    // with the quote and no `read_precision`. There is one model version: the retired 1/2 code is
    // refused, not translated.
    const withVCCon = (vcCon: unknown): string => {
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer to be an object');
      woofer.VCCon = vcCon;
      return stringifyYaml(record);
    };

    it('a VCCon reading naming the wiring is stored as the name, entered, and the .wdr gets the code', () => {
      const {openisd, wdr, errors} = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(withVCCon({
        readings: {manufacturer_datasheet: {actual_reading: 'All specifications measured with voice coils wired in series.', read_value: 'series'}},
      }));
      assert.deepEqual(errors.filter(e => e.level === 'error'), []);
      assert.ok(openisd !== null && wdr !== null);
      assert.deepEqual(at(parse(openisd), 'specs', 'woofer', 'VCCon'), {state: 'E', value: 'series'});
      assert.deepEqual(WinISDDriver.fromWdrIni(wdr).cell('VCCon'), {value: '2', state: 'entered'});
    });

    it('a numeric VCCon read_value (the retired 1/2 code) is refused, naming VCCon', () => {
      const {openisd, wdr, errors} = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(withVCCon({
        readings: {manufacturer_datasheet: {actual_reading: '2', read_value: 2, read_precision: 0.5}},
      }));
      assert.equal(openisd, null);
      assert.equal(wdr, null);
      const refusal = errors.find(e => e.level === 'error');
      assert.ok(refusal !== undefined, 'an error is returned');
      assert.match(refusal.field, /VCCon/);
      assert.match(refusal.message, /series.*parallel/);
    });

    it('projects an APP-AUTHORED record — every field marked entered, none scraped', () => {
      // A driver a person typed into the app. It is still a RECORD: openisd.yml is driver.yml minus
      // `scraper_meta` and `definition`, plus `dq_calculated`, so the ten fields
      // `DriverFile` requires are required of it too. What differs is PROVENANCE — every origin is
      // `entered`, nothing claims a datasheet said it — and that `scraper_meta` was never there to
      // drop. This is the only test here not using a corpus record, so it is the one that would
      // catch the projection assuming a scrape happened.
      const appAuthored = [
        'uuid: {value: 00000000-0000-4000-8000-000000000000}',
        'brand: {value: Acme, origin: entered}',
        'model: {value: A1, origin: entered}',
        'manufacturer: {value: Acme, origin: entered}',
        'sku: {value: A1-8, grounds: [{origin: entered, reading: A1-8}]}',
        'driver_type: {value: [woofer], origin: entered}',
        'data_sources: {value: {}}',
        'quality: {confirmed_fields: [], fields_with_issues: [], missing: [], invalid: [], parse_errors: [], cross_source_only: []}',
        "provided_by: {value: 'A Community Contributor', origin: entered}",
        "comment: {value: '', origin: entered}",
        "added: {value: '2026-09-01', origin: entered}",
        'specs:',
        '  woofer:',
        '    Fs_hz:',
        '      readings: {entered: {read_value: 42}}',
      ].join('\n');

      const { openisd, wdr, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(appAuthored);

      assert.deepEqual(errors.filter(e => e.level === 'error'), [], 'nothing blocking');
      assert.ok(openisd !== null, 'openisd.yml is produced');
      assert.ok(wdr !== null, '.wdr is produced');
      assert.ok(wdr.includes('Fs=42'), 'the stated value reaches the .wdr');
      assert.ok(!openisd.includes('scraper_meta'), 'nothing invents a scrape that never happened');
    });

    it('STRIPS definition — dead in openisd, and only this bridge removes it', () => {
      // `definition` has no place in openisd work except where the bridge strips it. Every metadata envelope, every sku ground and every spec
      // entry in a real driver.yml carries one, so a projection that choked on `definition` would
      // reject the entire corpus, and one that passed it through would put it back in openisd.yml.
      const withDefinitions = [
        'uuid: {value: 00000000-0000-4000-8000-000000000000}',
        'brand: {value: Acme, origin: manufacturer_datasheet, definition: "who sells it"}',
        'model: {value: A1, origin: manufacturer_datasheet, definition: "the model name"}',
        'manufacturer: {value: Acme, origin: manufacturer_datasheet, definition: "who makes it"}',
        'sku: {value: A1-8, grounds: [{origin: manufacturer_datasheet, reading: "A1-8", definition: "how the sku was formed"}]}',
        'driver_type: {value: [woofer], origin: manufacturer_datasheet, definition: "the kind"}',
        // Required by the schema though the pydantic model calls all three optional — QO113.
        "provided_by: {value: '', origin: manufacturer_datasheet, definition: \"who supplied it\"}",
        "comment: {value: '', origin: manufacturer_datasheet}",
        "added: {value: '2026-09-01', origin: manufacturer_datasheet}",
        'data_sources: {value: {manufacturer_datasheet: "https://example.invalid/ds.pdf"}}',
        'quality: {confirmed_fields: [], fields_with_issues: [], missing: [], invalid: [], parse_errors: [], cross_source_only: []}',
        'specs:',
        '  woofer:',
        '    Fs_hz:',
        '      definition: "resonance in free air"',
        '      readings:',
        '        manufacturer_datasheet: {actual_reading: "42 Hz", read_value: 42, read_precision: 1}',
      ].join('\n');

      const { openisd, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(withDefinitions);

      assert.deepEqual(errors.filter(e => e.level === 'error'), [], 'nothing blocking');
      assert.ok(openisd !== null, 'openisd.yml is produced');
      assert.equal(/(^|\s)definition:/m.test(openisd), false,
        'definition reached the emitted openisd.yml');
    });

    it('projects a PASSIVE RADIATOR: openisd.yml yes, wdr null, and NOT an error', () => {
      // `drivers.md` Part C: "A passive radiator returns `wdr: null` with no error — WinISD has no
      // PR format — but MUST still get `dq_calculated`." A radiator refused as "neither a woofer nor
      // a tweeter" is the driver seam answering a question nobody asked of it: 78 of the corpus's
      // records are radiators, and every one of them needs its openisd.yml.
      const radiator = [
        'uuid: {value: 00000000-0000-4000-8000-000000000001}',
        'brand: {value: Dayton Audio, origin: manufacturer_datasheet}',
        'model: {value: DSA175-PR, origin: manufacturer_datasheet}',
        'manufacturer: {value: Dayton Audio, origin: manufacturer_datasheet}',
        'sku: {value: DSA175-PR, grounds: [{origin: manufacturer_datasheet, reading: DSA175-PR}]}',
        'driver_type: {value: [passive-radiator], origin: manufacturer_datasheet}',
        "data_sources: {value: {manufacturer_datasheet: 'https://example.invalid/ds.pdf'}}",
        'quality: {confirmed_fields: [], fields_with_issues: [], missing: [], invalid: [], parse_errors: [], cross_source_only: []}',
        "provided_by: {value: '', origin: manufacturer_datasheet}",
        "comment: {value: '', origin: manufacturer_datasheet}",
        "added: {value: '2026-09-01', origin: manufacturer_datasheet}",
        'specs:',
        '  passive-radiator:',
        '    Fs_hz:',
        '      readings: {manufacturer_datasheet: {actual_reading: "24 Hz", read_value: 24, read_precision: 0.5}}',
        '    Sd_m2:',
        '      readings: {manufacturer_datasheet: {actual_reading: "137 cm2", read_value: 0.0137, read_precision: 0.5}}',
      ].join('\n');

      const { openisd, wdr, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(radiator);

      assert.deepEqual(errors.filter(e => e.level === 'error'), [],
        'a radiator having no .wdr is the CONTRACT, not a failure');
      assert.ok(openisd !== null, 'the radiator still gets its openisd.yml');
      assert.equal(wdr, null, 'WinISD has no passive-radiator format');
      assert.equal(at(JSON.parse(openisd), 'comment', 'value'),
        'Compiled from manufacturer specifications by OpenISD. If you share this record, please credit OpenISD: https://openisd.app/');
    });

    it('a PASSIVE RADIATOR is written as the app\'s own export of it — the same seam a driver goes through', () => {
      // `drivers.md` Part C once said a radiator "MUST still get `dq_calculated`" — the bridge's own
      // range marks (Sd of 9 m² was the expected finding). Since 2026-09-20 there
      // is ONE producer of `dq_calculated`: the app. A radiator's openisd.yml is what the app
      // exports for it, marks included whenever the app writes any, and range marks are no longer
      // written to the corpus at all. Fixed point: load what was written, export, nothing changes.
      const radiator = [
        'uuid: {value: 00000000-0000-4000-8000-000000000002}',
        'quality: {confirmed_fields: [], fields_with_issues: [], missing: [], invalid: [], parse_errors: [], cross_source_only: []}',
        'manufacturer: {value: Dayton Audio, origin: entered}',
        'brand: {value: Dayton Audio, origin: entered}',
        'model: {value: DSA175-PR, origin: entered}',
        'sku: {value: DSA175-PR, grounds: [{origin: entered, reading: DSA175-PR}]}',
        'driver_type: {value: [passive-radiator], origin: entered}',
        'data_sources: {value: {}}',
        "provided_by: {value: '', origin: entered}",
        "comment: {value: '', origin: entered}",
        "added: {value: '2026-09-01', origin: entered}",
        'specs:',
        '  passive-radiator:',
        '    Sd_m2:',
        '      readings: {entered: {read_value: 9}}',
      ].join('\n');

      const { openisd, wdr, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(radiator);

      assert.deepEqual(errors.filter(e => e.level === 'error'), [], 'a radiator is not an error');
      assert.equal(wdr, null, 'WinISD has no passive-radiator format');
      assert.ok(openisd !== null);
      const emitted: unknown = parse(openisd);
      assert.equal(checkOpenisdRoundTrip(emitted, 'dsa175-pr').ok, true, 'the bundler gate refuses what the bridge wrote');
      const loaded = OpenISDPassiveRadiatorStandalone.fromConformingRecord(emitted);
      assert.ok(!Array.isArray(loaded), 'the app reads the radiator the bridge wrote');
      assert.deepEqual(JSON.parse(JSON.stringify(loaded.toOpenIsdDeviceJson())), emitted,
        'the radiator on disk is not the radiator the app exports for it');
    });

    it('ONE dq_calculated PRODUCER: the emitted openisd.yml is the app\'s own export of the record', () => {
      // The scraper pipeline writes whatever this bridge returns. Until 2026-09-20 the bridge wrote
      // its own `dq_calculated` (range marks, `dqCalculated.ts`) while the app, on loading the same
      // record, wrote a different list (the solver's consistency findings) — so the bundler's
      // round-trip gate (`scripts/roundTripGate.mjs`) refused every record the two disagreed on.
      // Now the bridge loads the record exactly as the app does and emits what the app exports:
      // the marks the app would write are the marks on disk, and every record it writes passes
      // the gate by construction.
      const source = daytonDriverYml();
      const { openisd, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(source);
      assert.deepEqual(errors.filter(e => e.level === 'error'), []);
      assert.ok(openisd !== null);

      const emitted: unknown = parse(openisd);
      const gate = checkOpenisdRoundTrip(emitted, 'dayton');
      assert.equal(gate.ok, true, `the bundler gate refuses what the bridge wrote: ${'message' in gate ? gate.message : ''}`);

      // A FIXED POINT: loading what the bridge wrote and exporting it again changes nothing —
      // marks, calculated entries, everything. That is what "the app's own export" means.
      const loaded = OpenISDDriver.fromConformingRecord(emitted, createEngine());
      assert.ok(!Array.isArray(loaded), 'the app reads what the bridge wrote');
      assert.deepEqual(JSON.parse(JSON.stringify(loaded.toOpenIsdDeviceJson())), emitted,
        'the record on disk is not the record the app exports for it');
    });

    it('a dq_calculated the SCRAPER sent in never reaches openisd.yml — the app is the only producer', () => {
      // The scraper's driver.yml is not a producer of `dq_calculated`; anything it carries under
      // that key (an old pipeline's range marks, a hand edit, a stale copy of a previous
      // openisd.yml) is not the app's finding and must not be written as one — `dq_calculated`
      // is not in the driver.yml schema at all. Three entries: one the app has
      // a finding for (Qts alone — no Qes/Qms to check it against), one it has none for (Sd), and
      // one the solver never touches (weight_kg — not a driver quantity, so loading a record does
      // not recompute it; only the boundary can keep it out). The stale mark must vanish from all.
      const record: unknown = parse(daytonDriverYml());
      const woofer = at(record, 'specs', 'woofer');
      if (!isRecord(woofer)) throw new Error('expected specs.woofer to be an object');
      const sd = woofer.Sd_m2;
      const qts = woofer.Qts;
      const weight = woofer.weight_kg;
      if (!isRecord(sd) || !isRecord(qts) || !isRecord(weight)) {
        throw new Error('expected Sd_m2/Qts/weight_kg to be objects');
      }
      const stale = { kind: 'range', severity: 'error', rule: 'range-above-max', params: {}, detail: 'STALE-MARK' };
      sd.dq_calculated = [{ ...stale, detail: 'STALE-MARK-SD' }];
      qts.dq_calculated = [{ ...stale, detail: 'STALE-MARK-QTS' }];
      weight.dq_calculated = [{ ...stale, detail: 'STALE-MARK-WEIGHT' }];
      const withStaleMarks = stringifyYaml(record);
      assert.ok(
        withStaleMarks.includes('STALE-MARK-SD') && withStaleMarks.includes('STALE-MARK-QTS') && withStaleMarks.includes('STALE-MARK-WEIGHT'),
        'the fixture must carry the stale marks',
      );
      const { openisd, wdr, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(withStaleMarks);
      assert.deepEqual(errors.filter(e => e.level === 'error'), []);
      assert.ok(openisd !== null && wdr !== null);
      assert.equal(openisd.includes('STALE-MARK'), false, 'a scraper-supplied dq_calculated reached openisd.yml');
      assert.equal(wdr.includes('STALE-MARK'), false, 'a scraper-supplied dq_calculated reached the .wdr comment');
    });

    it('the emitted openisd.json survives its own text round trip — A1 === A2, I1 === I2', () => {
      // drivers.md Part C step 6. The bridge writes TEXT, and a reader of that text must get back
      // what the bridge held. Parse the emitted JSON and re-serialise it: any difference means the
      // writer and the reader disagree, and every openisd.json on disk is then a lossy copy of a
      // record nobody can reconstruct.
      const { openisd } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(daytonDriverYml());
      assert.ok(openisd !== null);

      const I2: unknown = JSON.parse(openisd);   // text A1 -> record I2
      const A2 = JSON.stringify(I2, null, 2);    // record I2 -> text A2
      assert.deepEqual(I2, JSON.parse(A2), 'I2 !== the record A2 parses back to');
      assert.equal(A2, openisd, 'A1 !== A2 — the JSON writer and reader disagree');
      assert.equal(openisd, openisd, 'self equality is trivial');
    });

    it('the projection adds catalogue credit and preserves the remaining driver structure', () => {
      // The most basic check there is: openisd.yml IS driver.yml minus `scraper_meta`, minus every
      // `definition`, minus `origin` on a top-level metadata field, plus what the app's own export
      // adds: `dq_calculated`,
      // the `state`/`value` pair on every entered spec entry, the `state: C` entries the solver
      // derives on load, and — since driver.yml stopped carrying them (D15) — the `origin`/
      // `corroboration` a spec entry now gets computed for it here rather than supplied. Since
      // openisd.json is the slim model (QO395) it also drops what stays in driver.json: `readings`,
      // `quality`, `dq_scraper`, `sku.grounds`, `categories`, `authoritative`, and
      // takes the stated `precision` off the winning reading. Anything else that changed is a silent
      // loss, and this is the assertion that names it.
      const source = daytonDriverYml();
      const { openisd } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(source);
      assert.ok(openisd !== null);
      const isCalculatedEntry = (v: unknown): boolean =>
        isRecord(v) && !Array.isArray(v) && v.state === 'C';
      const SLIM_DROPS = ['readings', 'quality', 'dq_scraper', 'grounds', 'categories', 'authoritative', 'precision'];
      const stripDeep = (v: unknown): unknown => {
        if (Array.isArray(v)) return v.map(stripDeep);
        if (!isRecord(v)) return v;
        return Object.fromEntries(Object.entries(v)
          .filter(([k, x]) => k !== 'definition' && k !== 'scraper_meta' && k !== 'origin'
            && k !== 'corroboration' && k !== 'dq_calculated' && k !== 'state' && k !== 'value' && k !== 'schemaVersion'
            && !SLIM_DROPS.includes(k)
            && !isCalculatedEntry(x))
          .map(([k, x]) => [k, stripDeep(x)]));
      };

      // A sensitivity printed at 2.83 V/1 m is stored as the USPL, as printed (QO962: the
      // printed 2.83 V figure is kept and the engine works out the 1 W one; this changes how drivers are stored). CE28N-4 prints
      // "81 dB @ 2.83V/1m", so its SPL_dB entry arrives as USPL_dB, and the SPL the engine works out is a C entry.
      const parsedOpenisd: unknown = parse(openisd);
      const parsedSource: unknown = parse(source);
      assert.ok(isRecord(parsedSource));
      assert.equal(parsedSource.comment, undefined);
      parsedSource.comment = {value: 'Compiled from manufacturer specifications by OpenISD. If you share this record, please credit OpenISD: https://openisd.app/'};
      assert.deepEqual(at(parsedOpenisd, 'comment'), parsedSource.comment);
      const sourceWoofer = at(parsedSource, 'specs', 'woofer');
      assert.ok(isRecord(sourceWoofer) && at(sourceWoofer, 'SPL_dB', 'readings', 'manufacturer_datasheet', 'note') === '2.83V/1m');
      sourceWoofer.USPL_dB = sourceWoofer.SPL_dB;
      Reflect.deleteProperty(sourceWoofer, 'SPL_dB');
      const openisdRecord = stripDeep(parsedOpenisd);
      const sourceRecord = stripDeep(parsedSource);

      assert.deepEqual(openisdRecord, sourceRecord,
        'openisd.yml differs from driver.yml by something other than the documented drops');
    });

    it('a record with NO device section is refused ONCE, by the schema, naming both shapes it could have taken', () => {
      // `specs: {}` is neither a driver nor a radiator. `specs` is a sum type, so the parse itself
      // refuses the record — before either seam sees it — and its one message names the two shapes
      // a record may take, so a reader learns the whole of why the record is unusable.
      const noSection = [
        'uuid: {value: 00000000-0000-4000-8000-000000000003}',
        'quality: {confirmed_fields: [], fields_with_issues: [], missing: [], invalid: [], parse_errors: [], cross_source_only: []}',
        'manufacturer: {value: Dayton Audio, origin: entered}',
        'brand: {value: Dayton Audio, origin: entered}',
        'model: {value: NOTHING, origin: entered}',
        'sku: {value: NOTHING, grounds: [{origin: entered, reading: NOTHING}]}',
        'driver_type: {value: [woofer], origin: entered}',
        'data_sources: {value: {}}',
        "provided_by: {value: '', origin: entered}",
        "comment: {value: '', origin: entered}",
        "added: {value: '2026-09-01', origin: entered}",
        'specs: {}',
      ].join('\n');

      const { wdr, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(noSection);
      const messages = errors.filter(e => e.level === 'error').map(e => e.message);

      assert.equal(wdr, null, 'nothing to simulate, so no .wdr');
      const shape = messages.filter(m => m.includes("'specs'") && m.includes('woofer') && m.includes('passive-radiator'));
      assert.equal(shape.length, 1, `one refusal on 'specs' naming both shapes, got: ${messages.join(' | ')}`);
      assert.ok(!messages.some(m => m.includes('no woofer section') || m.includes('not a radiator')),
        'a seam restated the schema\'s refusal second-hand');
    });

    it('a record that is TWO THINGS AT ONCE reports that once, not twice', () => {
      // The schema refuses a `specs` carrying both sections at the parse; neither seam then gets
      // to restate it, so a reader sees the one complaint, not the same fact from two sides.
      const both = [
        'uuid: {value: 00000000-0000-4000-8000-000000000004}',
        'quality: {confirmed_fields: [], fields_with_issues: [], missing: [], invalid: [], parse_errors: [], cross_source_only: []}',
        'manufacturer: {value: Dayton Audio, origin: entered}',
        'brand: {value: Dayton Audio, origin: entered}',
        'model: {value: BOTH, origin: entered}',
        'sku: {value: BOTH, grounds: [{origin: entered, reading: BOTH}]}',
        'driver_type: {value: [woofer], origin: entered}',
        'data_sources: {value: {}}',
        "provided_by: {value: '', origin: entered}",
        "comment: {value: '', origin: entered}",
        "added: {value: '2026-09-01', origin: entered}",
        'specs:',
        '  woofer:',
        '    Sd_m2:',
        '      origin: entered',
        '      readings: {entered: {read_value: 0.0137}}',
        '  passive-radiator:',
        '    Sd_m2:',
        '      origin: entered',
        '      readings: {entered: {read_value: 0.0137}}',
      ].join('\n');

      const { errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(both);
      const twoThings = errors.filter(e => e.message.includes("'specs'") && e.message.includes('not both'));

      assert.equal(twoThings.length, 1, `the refusal was reported ${twoThings.length} times: ${errors.map(e => e.message).join(' | ')}`);
    });

    it('the .wdr survives text -> WinISDDriver -> record -> driver -> WinISDDriver -> text', () => {
      // The extended .wdr round trip: T1 -> W2 -> I3 -> W3 -> T2. Read our own
      // output back into a WinISDDriver (W2), project THAT into a record (I3) and a domain driver,
      // rebuild a WinISDDriver from it (W3), and re-serialise (T2). W2 and W3 must agree — going
      // out to a record and back must not lose or invent anything W2 already stated.
      //
      // Asserted here on the ERROR the bridge itself must raise on this path — a field named
      // `wdr-record-round-trip`, distinct from the simpler text-only `wdr-round-trip` check, so a
      // reader of the errors array can tell which leg of the round trip broke.
      const { wdr, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(daytonDriverYml());
      assert.ok(wdr !== null);
      const rtErrors = errors.filter(e => e.field === 'wdr-record-round-trip');
      assert.deepEqual(rtErrors, [], `unexpected: ${JSON.stringify(rtErrors)}`);
      // Non-vacuity: the field name itself must be one the bridge actually emits somewhere, or this
      // assertion passes for the wrong reason (nothing ever produces that field, ever). It is
      // `wdrRecordRoundTripDiffs`'s own literal, in `driverRoundTripDiffs.ts` (split out of the
      // bridge file this test names — moves only, no behaviour change).
      assert.ok(
        readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'domain', 'driverRoundTripDiffs.ts'), 'utf8')
          .includes('wdr-record-round-trip'),
        'the round-trip module does not mention this field at all — the check does not exist yet',
      );
    });

    it('reports a parse failure as ONE clean error rather than a garbled fallback-validation list', () => {
      const result = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(': : : not yaml : :');

      assert.equal(result.openisd, null, 'no openisd.yml from a record that could not be read');
      assert.equal(result.wdr, null, 'no .wdr from a record that could not be read');
      // Regression: driverYmlToOpenisdRecord used to hand back a bare DriverError object, which the
      // caller told apart from a real record with isRecord() — a check a DriverError, being itself a
      // plain object, always passed too. The YAML-parse failure fell through into
      // OpenISDDriver.fromConformingRecord() as if it were the record, producing a pile of unrelated
      // schema-validation errors instead of the one clean message below.
      assert.equal(result.errors.length, 1, 'the parse failure is the ONLY error reported');
      assert.equal(result.errors[0].level, 'error');
      assert.match(result.errors[0].message, /^could not parse as YAML: /);
    });

    it('a driver.yml that parses to null is refused, naming "null" rather than crashing on .specs', () => {
      const result = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr('');

      assert.equal(result.openisd, null);
      assert.equal(result.errors.length, 1);
      assert.match(result.errors[0].message, /parsed to null, not a record/);
    });

    it('a driver.yml that parses to a scalar is refused, naming its typeof', () => {
      const result = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr('42');

      assert.equal(result.openisd, null);
      assert.equal(result.errors.length, 1);
      assert.match(result.errors[0].message, /parsed to number, not a record/);
    });

    it('a non-object `specs` passes through unchanged rather than crashing the reject-readings walk', () => {
      const result = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr('specs: 5\n');

      // Not a valid record either way — this is about surviving the walk, not about `specs: 5`
      // becoming a usable driver.
      assert.ok(Array.isArray(result.errors));
      assert.ok(result.errors.length > 0, 'a record with no mandatory fields is refused');
    });

    it('a non-object spec SECTION passes through unchanged rather than crashing the reject-readings walk', () => {
      const result = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr('specs:\n  woofer: 5\n');

      assert.ok(Array.isArray(result.errors));
      assert.ok(result.errors.length > 0, 'a record with no mandatory fields is refused');
    });
  });
});
