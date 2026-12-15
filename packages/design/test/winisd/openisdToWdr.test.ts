/**
 * `openisd.json` → `winisd.wdr` projection — the entry point `winisd_tools` calls in-process
 * (embedded V8) to generate the `.wdr` it stores in `winisd_drivers`.
 *
 * Seam under test: `new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(driverYmlText)`, the ONE entry the V8 bridge calls
 * (`packages/design/winisd/driverRecordConverter.ts`). It returns both derived files; only the
 * `.wdr` half is the oracle's business.
 * `WinISDDriver` (the OpenISD target migration plan Step 8, ARCHITECTURE.md §3
 * "WinISDDriver is solely a serialisation device") stays internal to that composition.
 *
 * 🔒 ORACLE RULE (SPEC_ENGINE §4.7): the ONLY oracle is `drivers/mysamples/winisd/`, prepared by
 * johnl out of WinISD itself. An oracle `.wdr` is one WinISD ITSELF wrote; a third-party
 * database's export of driver data into `.wdr` shape is NOT an oracle however plausible it
 * looks, because its key set, precision and ParState are one program's guess at the format
 * and will happily agree with a bug in our writer. `winisd_drivers/…/winisd.wdr` is
 * Python-produced and non-conformant (16 fields short). Neither may supply an expected value.
 *
 * `probe-all-defaults.wdr` is driver-editor → New → Save with nothing typed, so it defines the
 * field set, the order and every default. That is a FORMAT oracle, which is what it can
 * honestly prove. End-to-end VALUE parity needs a driver carrying both an `openisd.json` and a
 * johnl-prepared save of the same driver; none exists yet, so no test here claims it.
 */
import {describe, expect, it, vi} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {createEngine} from '../../engine/Engine.js';
import type {DriverError} from '@openisd/design/engine';
import {WINISD_NEWLINE_SENTINEL} from '../../winisd/winisdBytes.js';
import {DriverRecordConverter} from '../../domain/driverRecordConverter.js';
import {OpenISDDriver} from '../../domain/driver/openISDDriver.js';
const engine = createEngine();

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const ORACLE = join(ROOT, 'drivers', 'myprobes', 'per_field_and_misc', 'probe-all-defaults.wdr');
const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'openisd');

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** Walks a parsed JSON `unknown` value one key at a time, throwing the moment a step does not
 *  match the shape expected — this file's only way to read into a parsed fixture, never a cast. */
function at(v: unknown, ...path: string[]): unknown {
  let cur = v;
  for (const key of path) {
    if (!isRecord(cur)) throw new Error(`expected an object at .${key}, got ${typeof cur}`);
    cur = cur[key];
  }
  return cur;
}

/** Ordered `.wdr` keys of a file — the format fingerprint. */
function keysOf(wdr: string): string[] {
  return wdr.split(/\r?\n/)
    .map(l => /^([A-Za-z][A-Za-z0-9]*)=/.exec(l)?.[1])
    .filter((k): k is string => k != null);
}

/** Parse `.wdr` text to key→raw-string. */
function fieldsOf(wdr: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of wdr.split(/\r?\n/)) {
    const i = line.indexOf('=');
    if (i > 0 && line[0] !== '[') out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

/** `Comment=`'s full text, including any `[DQ]` lines appended to it (ARCHITECTURE.md §3),
 *  with the format's newline sentinel decoded so assertions can be written with real `\n`.
 *  `Comment=` is ONE physical line — a newline inside it is the single byte `0xA4`, which
 *  `winisdBytesToText` presents as `WINISD_NEWLINE_SENTINEL`. */
function commentBlockOf(wdr: string): string {
  const line = wdr.split(/\r?\n/).find(l => l.startsWith('Comment='));
  return (line ?? '').slice('Comment='.length).replaceAll(WINISD_NEWLINE_SENTINEL, '\n');
}

const oracleText = readFileSync(ORACLE, 'utf8');

/** A record carrying the metadata every openisd record must state, plus whatever `specs` block the
 *  test supplies. Structural plumbing only — every DOMAIN value a test depends on is in the specs
 *  it passes in, so an `it()` block still reads top to bottom. */
function recordWith(specs: string, extra = ''): string {
  return `
uuid: {value: 00000000-0000-4000-8000-000000000000}
quality: {confirmed_fields: [], fields_with_issues: [], missing: [], invalid: [], parse_errors: [], cross_source_only: []}
manufacturer: {value: Acme, origin: entered}
brand: {value: Acme, origin: entered}
model: {value: Widget, origin: entered}
sku: {value: acme-widget, grounds: [{origin: entered, reading: acme-widget}]}
driver_type: {value: [woofer], origin: entered}
data_sources: {value: {}}
provided_by: {value: '', origin: entered}
comment: {value: '', origin: entered}
added: {value: '2026-09-01', origin: entered}
${extra}specs:
${specs}`;
}


/** Minimal record: enough to identify a driver, no T/S values at all — which is exactly what the
 *  oracle is: WinISD's driver editor, New → Save, nothing typed. Every field the record model
 *  requires is present and every one is marked `entered`, because a person typed them. */
const EMPTY_RECORD = `
uuid: {value: 00000000-0000-4000-8000-000000000000}
quality: {confirmed_fields: [], fields_with_issues: [], missing: [], invalid: [], parse_errors: [], cross_source_only: []}
manufacturer: {value: Acme, origin: entered}
brand: {value: Acme, origin: entered}
model: {value: Widget, origin: entered}
sku: {value: acme-widget, grounds: [{origin: entered, reading: acme-widget}]}
driver_type: {value: [woofer], origin: entered}
data_sources: {value: {}}
provided_by: {value: '', origin: entered}
comment: {value: '', origin: entered}
added: {value: '2026-09-01', origin: entered}
specs: {woofer: {}}
`;

/** The bridge, in the shape these assertions were written against. `driverYmlToOpenisdAndWdr`
 *  returns BOTH derived files; the oracle only concerns the `.wdr`, so the yaml half is dropped
 *  here rather than in every assertion below. */
const wdrOf = (text: string) => {
  const { wdr, errors } = new DriverRecordConverter(engine).driverYmlToOpenisdAndWdr(text);
  return { value: wdr, errors };
};

const credit = 'Compiled from manufacturer specifications by OpenISD. If you share this record, please credit OpenISD: https://openisd.app/';

describe('openisd.json → winisd.wdr — format conformance (oracle: drivers/mysamples/winisd/)', () => {
  it('emits exactly the oracle field set, in the oracle order', () => {
    const { value, errors } = wdrOf(EMPTY_RECORD);
    assert.deepEqual(errors.filter((e: DriverError) => e.level === 'error'), []);
    assert.notEqual(value, null);
    assert.deepEqual(keysOf(value!), keysOf(oracleText));
  });

  it('writes SPL as a key — it is in the fixed set, never omitted', () => {
    const { value } = wdrOf(EMPTY_RECORD);
    assert.equal(keysOf(value!).includes('SPL'), true);
  });

  it('uses the oracle defaults for every unsupplied numeric field', () => {
    const got = fieldsOf(wdrOf(EMPTY_RECORD).value!);
    const want = fieldsOf(oracleText);
    // Everything the oracle defaults, except the header identity fields (which carry the
    // record's own values) and ParState (asserted separately).
    const HEADER = new Set(['Brand', 'Model', 'Manufacturer', 'ProvidedBy', 'Comment',
      'DateAdded', 'DateModified', 'ParState']);
    // c/roo: openisd computes both live from WinISD's air model at the reference
    // environment (packages/design/engine/air.ts) rather than holding WinISD's stored literal —
    // there is no frozen constant anywhere (AGENTS.md 'Calculation logic — permission gate'
    // sign-off 2026-08-19). Bounded agreement instead of byte equality.
    const LIVE_COMPUTED_REL_TOL: Record<string, number> = { c: 5e-6, roo: 9e-6 };
    for (const k of keysOf(oracleText)) {
      if (HEADER.has(k)) continue;
      if (k in LIVE_COMPUTED_REL_TOL) {
        const g = Number(got[k]), w = Number(want[k]);
        assert.ok(Math.abs(g - w) <= LIVE_COMPUTED_REL_TOL[k] * Math.abs(w),
          `default for ${k}: got ${g}, oracle ${w} (tol ${LIVE_COMPUTED_REL_TOL[k]})`);
        continue;
      }
      assert.equal(got[k], want[k], `default for ${k}`);
    }
  });

  it('emits a 49-character ParState', () => {
    const got = fieldsOf(wdrOf(EMPTY_RECORD).value!);
    assert.equal(got.ParState.length, 49);
  });

  it('marks numVC C and c/roo C on an empty record — the 1 is ours, not the record\'s', () => {
    // A record stating no coil count is not a record stating one coil: OpenISD DERIVES the 1, so
    // slot 23 is C. WinISD's own New -> Save writes E there from a hardcoded store in its
    // blank-driver init, which claims a reading nobody supplied — the one slot where this writer
    // deliberately parts company with the oracle.
    const got = fieldsOf(wdrOf(EMPTY_RECORD).value!);
    const oracle = fieldsOf(oracleText).ParState;

    assert.equal(got.ParState[23], 'C', 'numVC, POS_TO_WDRKEY index 23');
    assert.equal(oracle[23], 'E', 'the oracle claims E');
    assert.equal(got.numVC, '1');

    // Slot 46 `VCCon` is C when the record states no wiring (QO900 R1), where WinISD writes N; see `wdrVCCon`.
    assert.equal(got.ParState[46], 'C', 'VCCon, C when the wiring is unknown');
    assert.equal(oracle[46], 'N', 'WinISD leaves slot 46 N');

    // Every other slot matches WinISD byte for byte.
    const mask = (p: string) => p.slice(0, 23) + p.slice(24, 46) + p.slice(47);
    assert.equal(mask(got.ParState), mask(oracle));
  });

  it('a frozen pre-B10 openisd.json snapshot (e150he-44) converts to the pinned .wdr values', () => {
    // A REAL corpus record, copied from `winisd_drivers/db/datasheets/dayton-audio/e150he-44/`.
    // The assertion below reads a key straight out of it before converting anything: if the
    // record shape moves on, this fails here rather than letting the fixture drift into a shape
    // the app no longer produces. `Vcd` is the voice coil diameter — 38 mm, stored SI as 0.038 m,
    // and NOT to be confused with `Dia` or `Dd` (WINISD_SCHEMA.md §3.6).
    const rawJson = readFileSync(join(FIXTURES, 'e150he-44.openisd.json'), 'utf8');
    const parsedRecord: unknown = JSON.parse(rawJson);
    const vcdReadValue = at(parsedRecord, 'specs', 'woofer', 'Vcd_m', 'readings', 'manufacturer_datasheet', 'read_value');
    assert.equal(vcdReadValue, 0.038);

    const { value, errors } = wdrOf(rawJson);
    assert.deepEqual(errors.filter((e: DriverError) => e.level === 'error'), []);
    assert.notEqual(value, null);
    const f = fieldsOf(value!);
    assert.deepEqual(keysOf(value!), keysOf(oracleText));
    // Entered, straight from the record.
    assert.equal(f.Fs, '40');
    // Derived — Dd = 2·√(Sd/π), Sd = 0.009503 m² (WINISD_SCHEMA.md rel-6).
    assert.equal(f.Dd, String(2 * Math.sqrt(0.009503 / Math.PI)));
    // `Dia` is NOT that field and is never computed. It is the diaphragm-diameter field WinISD
    // RENAMED to `Dd` in 0.50alpha3 (2002, changelog: "'dia' replaced by Dd"); its editor control
    // `eddia` is Visible=False, so nobody can enter one and nothing derives one. Every
    // WinISD-authored file writes 0 with slot 21 unmarked (WINISD_SCHEMA.md §3.6.1), and so do we.
    assert.equal(f.Dia, '0');
    // The full 49-slot ParState, pinned — the field-by-field E/C/N mix a real datasheet record
    // produces, distinct from the all-defaults EMPTY_RECORD case above. Three slots differ from
    // what the pre-bridge writer produced, and each difference is the writer being corrected:
    //
    //   slot 20 `Dia`  N, was C — WinISD computes `Dia` in NO version; it is `Dd`'s renamed
    //                  predecessor with a hidden editor control (WINISD_SCHEMA.md §3.6.1), so a
    //                  computed value here was ours alone and would not survive a WinISD save.
    //   slot 44 `Vcd`  E, was N — this record STATES the voice coil diameter (38 mm). The old
    //                  fixture held it under the pre-B10 key `voice_coil_dia_mm`, which nothing
    //                  read, so the value was silently absent from the file.
    //   slot 46 `VCCon` C — this record (numVC 2) does not state its wiring, so the wiring is
    //                  unknown and written 1 marked C (QO900 R1; was E under the 5 Oct 2026
    //                  "always E" ruling). The reader reads a C row as unknown, so it round-trips.
    //   slot 3 `SPL`   C, was E; slot 28 `USPL` E, was C — the record prints its sensitivity at 2.83 V/1 m
    //                  ("83.3 dB @ 2.83V/1m"), which is the USPL as printed; the engine works the 1 W SPL out from it
    //                  and Re (QO962: the printed 2.83 V figure is kept and the engine works out the
    //                  1 W one; this changes how drivers are stored).
    assert.equal(f.ParState, 'EEECEENNEENEEEECEECENCCENNCCENNNCCCCNCNNNNNNENCCC');
  });
});

describe('openisd.json → winisd.wdr — calculation ', () => {
  const real = readFileSync(join(FIXTURES, 'w5-1138smf.openisd.json'), 'utf8');

  it('calculates every derivable field rather than leaving it at its default', () => {
    const { value, errors } = wdrOf(real);
    assert.deepEqual(errors.filter((e: DriverError) => e.level === 'error'), []);
    const f = fieldsOf(value!);
    // Entered, straight from the record.
    assert.equal(Number(f.Fs), 45);
    assert.equal(Number(f.Re), 3.4);
    // Derived — none of these is in the record; all must be computed, not 0.
    // `Dia` is deliberately absent from this list — see the note on it above: WinISD computes it
    // in no version, so a value here would be ours alone and would not survive a WinISD save.
    for (const k of ['Vd', 'Dd', 'no', 'EBP', 'Rms']) {
      assert.notEqual(Number(f[k]), 0, `${k} was left at its default — not calculated`);
      assert.equal(Number.isFinite(Number(f[k])), true, `${k} is not finite`);
    }
    // Vd = Sd·Xmax, independently: 0.0094 × 0.00925.
    assert.ok(Math.abs(Number(f.Vd) - 0.0094 * 0.00925) < 1e-12);
    // EBP = Fs/Qes, independently: 45 / 0.57.
    assert.ok(Math.abs(Number(f.EBP) - 45 / 0.57) < 1e-9);
  });

  it('carries Hg and Vcd through to WinISD unchanged — both are SI on both sides', () => {
    const f = fieldsOf(wdrOf(real).value!);
    assert.equal(Number(f.Hg), 0.005);
    assert.equal(Number(f.Vcd), 0.032);
  });
});

describe('openisd.json → winisd.wdr — Result contract (never throws)', () => {
  it('reports malformed YAML as an error, does not throw', () => {
    const { value, errors } = wdrOf('specs: [this is: not, valid: yaml\n  ::');
    assert.equal(value, null);
    assert.equal(errors.some((e: DriverError) => e.level === 'error'), true);
  });

  it('reports YAML that is not an OpenISD record as an error, does not throw', () => {
    const { value, errors } = wdrOf('hello: world\n');
    assert.equal(value, null);
    assert.equal(errors.some((e: DriverError) => e.level === 'error'), true);
  });

  // Regression for bugs/archive/BUG_20260822*.md
  it('reports a record whose specs interior is not the SpecEntry shape as an error, does not throw', () => {
    const { value, errors } = wdrOf('specs: {woofer: {fs: 12}}\n');
    assert.equal(value, null);
    assert.equal(errors.some((e: DriverError) => e.level === 'error'), true);
  });
});

/**
 * Xlim crosses into a `.wdr` as its ParState MARK and nothing else.
 *
 * `.wdr` has no key for Xlim and no extension mechanism to add one. Probe evidence:
 * `s-fs.wdr` (Fs typed into WinISD, saved) writes `Fs=123` AND sets slot 1 to `E`;
 * `s-xlim.wdr` (Xlim typed in, saved) writes NO key — every numeric line is still `0` — and
 * sets only slot 10. So WinISD keeps the mark and discards the number.
 */
describe('openisd.json → winisd.wdr — Xlim is a ParState mark, never a key', () => {
  /** Slot 10 of the ParState this record projects to. */
  const slot10 = (wdr: string): string =>
    wdr.split(/\r?\n/).find(l => l.startsWith('ParState='))!.slice('ParState='.length)[10];

  it('no record ever produces an Xlim= line — WinISD writes none, so neither do we', () => {
    for (const [what, src] of [['no Xlim', EMPTY_RECORD], ['an entered Xlim', WITH_XLIM]] as const) {
      const { value } = wdrOf(src);
      assert.notEqual(value, null, `${what}: must project`);
      assert.equal(keysOf(value!).includes('Xlim'), false,
        `${what}: an Xlim= line is a key WinISD cannot read — it is dropped on WinISD's next ` +
        `save while slot 10 goes on claiming a value was entered`);
    }
  });

  it('a record with no Xlim leaves slot 10 at N', () => {
    assert.equal(slot10(wdrOf(EMPTY_RECORD).value!), 'N');
  });

  it('a record with an entered Xlim marks slot 10 E', () => {
    assert.equal(slot10(wdrOf(WITH_XLIM).value!), 'E');
  });

  it('a record with a calculated Xlim marks slot 10 C', () => {
    const calculatedXlim = recordWith(`  woofer:
    Xlim_m: {state: C, value: 12.5}
`);
    assert.equal(slot10(wdrOf(calculatedXlim).value!), 'C');
  });
});

const WITH_XLIM = recordWith(`  woofer:
    Xlim_m:
      readings: {manual: {read_value: 0.0125}}
`);

describe('openisd.json → winisd.wdr — DQ marks never travel into Comment= (QO414)', () => {
  it('a coaxial\'s tweeter marks are not written into Comment=', () => {
    const coax = recordWith(`  woofer: {}
  tweeter:
    Fs_hz:
      origin: entered
      readings: {entered: {read_value: 2000}}
      dq_scraper:
        - {kind: range, severity: error, rule: range-above-max, params: {field: Fs, value: 2000, limit: 1000, unit: Hz}, detail: 'Fs=2000 above max 1000 Hz'}
`);
    const { value } = wdrOf(coax);
    assert.equal(commentBlockOf(value!), credit);
  });

  it('a spec key holding no entry writes no DQ line', () => {
    const original = OpenISDDriver.prototype.toOpenIsdDeviceJson;
    const exported = vi.spyOn(OpenISDDriver.prototype, 'toOpenIsdDeviceJson').mockImplementation(function (this: OpenISDDriver) {
      const json = original.call(this);
      return {...json, specs: {...json.specs, woofer: {...json.specs.woofer, Qes: undefined}}};
    });
    try {
      const { value } = wdrOf(EMPTY_RECORD);
      expect(exported).toHaveBeenCalled();
      assert.equal(commentBlockOf(value!), credit);
    } finally {
      exported.mockRestore();
    }
  });

  it('a record with no DQ marks writes only the catalogue credit', () => {
    const { value } = wdrOf(EMPTY_RECORD);
    assert.equal(commentBlockOf(value!), credit);
  });

  it('a record with marks produces no [DQ] lines: the driver note precedes the credit', () => {
    const withDq = recordWith(`  woofer:
    Qts:
      readings: {manual: {read_value: 1.5}}
      dq_scraper:
        - {kind: range, severity: error, rule: range-above-max, params: {field: Qts, value: 1.5, limit: 0.8, unit: ''}, detail: 'Qts=1.5 above max 0.8'}
    Vas_m3:
      readings: {manual: {read_value: 0.14}}
`).replace("comment: {value: '', origin: entered}", "comment: {value: 'a driver', origin: entered}");
    const { value } = wdrOf(withDq);
    assert.equal(commentBlockOf(value!), 'a driver\n\n' + credit);
  });
});
