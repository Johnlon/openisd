/**
 * The V8-loadable bridge artifact (`winisd_tools/DESIGN.md` §12.5/§12.6) — the single-file
 * IIFE `winisd_tools` embeds into mini-racer's V8 to call `driverYmlToOpenisdAndWdr` in-process, with
 * no filesystem, no module loader and no Node/browser globals.
 *
 * This test BUILDS the bundle itself (via `vite build --config
 * packages/winisd/vite.bridge.config.ts`, the same config `npm run build:bridge` uses) into
 * `build/bridge-test/` — the repo's gitignored scratch space (`.gitignore:5`) — rather than
 * reading a pre-built `dist/` artifact, so the test is self-contained and always checks the
 * bundle the current source tree actually produces.
 *
 * Contract asserted here, mechanically, not by grepping prose:
 *  1. the artifact exists and is a single file;
 *  2. no `import `/`require(`/dynamic `import(` survives in the output;
 *  3. the RUNNING bundle never reads a global mini-racer 0.14.1's V8 lacks — each one is
 *     installed as an accessor that throws, and the bundle is then driven end to end, so a name
 *     that merely appears in the text (a bundled library's own local `process`, an error string
 *     naming `Buffer`) cannot trip it and needs no exception (`console` and `setTimeout` are NOT
 *     in that set — mini-racer has both; that the bundle must not CALL them is checked below);
 *  4. BEHAVIOURAL — evaluated in a `node:vm` context whose available globals are made to match
 *     mini-racer 0.14.1's measured set exactly (`MEASURED_PRESENT`/`MEASURED_ABSENT` below),
 *     `globalThis.driverYmlToOpenisdAndWdr(realYamlFixture)` returns the pinned JSON-string contract
 *     for a clean record, a blocking-error record and a warn-alongside-a-good-record case;
 *  5. exactly the two scraper boundary functions are added to the sandbox —
 *     `driverYmlToOpenisdAndWdr` and `driverYmlToDqWarnings` — alongside the two names zod keeps
 *     on globalThis, which are named in the assertion so nothing else can slip in.
 */
import {afterAll, beforeAll, describe, it} from 'vitest';
import assert from 'node:assert/strict';
import * as vm from 'node:vm';
import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readdirSync, readFileSync, rmSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {tmpdir} from 'node:os';

// This file lives at packages/design/test/winisd/, so the package root is two levels up and the
// repo root is four.
const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const DESIGN_PKG_ROOT = join(TEST_DIR, '..', '..');
const REPO_ROOT = join(DESIGN_PKG_ROOT, '..', '..');
const BRIDGE_CONFIG = join(DESIGN_PKG_ROOT, 'vite.bridge.config.ts');
// Vendored, pinned copy of a corpus record (scripts/sync-driver-snapshot.sh refreshes it).
const REAL_DRIVER_JSON = join(TEST_DIR, '..', 'fixtures', 'driver-snapshot', 'accuton', 'bd90-6-727', 'driver.json');

/** A minimal conforming record whose comment runs to two lines — the one thing that puts a
 *  newline INSIDE a .wdr value, which is what the 0xA4 marker byte exists for. */
const multiLineCommentRecord = `
uuid: {value: 00000000-0000-4000-8000-000000000000}
quality: {confirmed_fields: [], fields_with_issues: [], missing: [], invalid: [], parse_errors: [], cross_source_only: []}
manufacturer: {value: Acme, origin: manufacturer_datasheet, definition: d}
brand: {value: Acme, origin: manufacturer_datasheet, definition: d}
model: {value: Widget, origin: manufacturer_datasheet, definition: d}
sku: {value: acme-widget, grounds: [{origin: manufacturer_datasheet, reading: acme-widget}]}
driver_type: {value: [woofer], origin: manufacturer_datasheet, definition: d}
data_sources: {value: {manufacturer_datasheet: 'https://example.invalid/ds.pdf'}}
provided_by: {value: '', origin: manufacturer_datasheet}
comment: {value: "first line\\nsecond line", origin: manufacturer_datasheet}
added: {value: '2026-09-01', origin: manufacturer_datasheet}
specs:
  woofer:
    Re_ohm:
      definition: DC voice coil resistance
      readings:
        manufacturer_datasheet: {actual_reading: '5.6 Ohm', read_value: 5.6, read_precision: 0.05}
`;

let outDir: string;
let bundlePath: string;
let bundleSource: string;

// ── Typed reads off the vm sandbox and the bridge's own JSON contract ──────────────────────────
// `vm.Context` (Node's own type) is `NodeJS.Dict<any>`, and `vm.runInContext(...)` returns `any`
// — both by design, since a sandbox can hold anything. Every read below narrows through one of
// these guards instead of a cast, so the `any` never travels past the point it enters at.

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === 'string')) {
    throw new Error(`expected a string[] value, got ${JSON.stringify(v)}`);
  }
  return v;
}

/** Runs `code` in `ctx` and narrows the vm's `any` result to `string`. */
function runString(code: string, ctx: vm.Context): string {
  const result: unknown = vm.runInContext(code, ctx);
  if (typeof result !== 'string') throw new Error(`expected a string, got ${typeof result}`);
  return result;
}

/** One entry of the bridge's `errors` array. */
interface BridgeError {
  level: string;
  field: string;
  message: string;
}

function isBridgeError(v: unknown): v is BridgeError {
  return isRecord(v) && typeof v.level === 'string' && typeof v.field === 'string' && typeof v.message === 'string';
}

/** The bridge's whole JSON envelope — `{openisd, wdr, errors}`, QT69.1's one-call contract. */
interface BridgeResult {
  openisd: string | null;
  wdr: string | null;
  errors: BridgeError[];
}

/** Parses and validates a raw string the bridge returned, against `BridgeResult` — the one point
 *  `JSON.parse`'s `any` is narrowed for every test below. */
function parseBridgeResult(raw: string): BridgeResult {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed)) throw new Error('expected an object');
  const {openisd, wdr, errors} = parsed;
  if (typeof openisd !== 'string' && openisd !== null) throw new Error('expected openisd: string | null');
  if (typeof wdr !== 'string' && wdr !== null) throw new Error('expected wdr: string | null');
  if (!Array.isArray(errors) || !errors.every(isBridgeError)) throw new Error('expected errors: BridgeError[]');
  return {openisd, wdr, errors};
}

beforeAll(() => {
  outDir = mkdtempSync(join(tmpdir(), 'openisd-bridge-test-'));
  execFileSync(
    'npx',
    ['vite', 'build', '--config', BRIDGE_CONFIG, '--outDir', outDir],
    { cwd: REPO_ROOT, stdio: 'pipe' },
  );
  bundlePath = join(outDir, 'openisd-bridge.js');
  bundleSource = readFileSync(bundlePath, 'utf8');
}, 60_000);

afterAll(() => {
  if (outDir) rmSync(outDir, { recursive: true, force: true });
});

describe('openisd-bridge.js — artifact shape', () => {
  it('exists and is a single file', () => {
    assert.equal(existsSync(bundlePath), true);
    // Only the one JS file plus vite's own manifest-free lib output — no chunks, no assets.
    const files = readdirSync(outDir);
    assert.deepEqual(files, ['openisd-bridge.js']);
  });

  it('carries no import/require/dynamic-import in the output', () => {
    // Real statements only, not the word appearing in a comment or a string.
    assert.equal(/^\s*import\s/m.test(bundleSource), false, 'import statement present');
    assert.equal(/\brequire\s*\(/.test(bundleSource), false, 'require( call present');
    assert.equal(/\bimport\s*\(/.test(bundleSource), false, 'dynamic import( present');
  });

  it('tree-shakes TextEncoder/TextDecoder out entirely (they are absent from mini-racer)', () => {
    // The bridge DOES reach winisdBytes.ts now — `winisdTextToBytes` produces the .wdr bytes
    // it returns — but that function encodes through `utf8.ts`, which derives UTF-8
    // arithmetically for exactly this reason. `TextDecoder` is left behind with
    // `winisdBytesToText`, the file-READ direction, which nothing on this path calls. If a
    // future change makes either survive bundling, that is a real change to what the bridge
    // touches and must be reported, not silently polyfilled.
    assert.equal(/\bTextEncoder\b/.test(bundleSource), false);
    assert.equal(/\bTextDecoder\b/.test(bundleSource), false);
  });

  it('never READS a global mini-racer 0.14.1 does not have — proven by trapping each one', () => {
    // Asked of the RUNNING bundle, not of its text. A source scan cannot tell a free reference to
    // the global `process` from a bundled library's own local function called `process` — zod
    // ships exactly that, and a bare-word match reported 21 hits with nothing wrong (QO111). So
    // each absent global is installed as an accessor that THROWS when read, and the bundle is
    // then loaded and driven end to end: any real reference detonates, and no exception list is
    // needed for a name that merely appears in the text.
    const ABSENT_IN_MINI_RACER = ['process', 'fetch', 'Buffer', 'window', 'require', 'module'] as const;

    const ctx = createMiniRacerLikeContext();
    ctx.__trapped = [];
    vm.runInContext(`
      for (const name of ${JSON.stringify(ABSENT_IN_MINI_RACER)}) {
        Object.defineProperty(globalThis, name, {
          configurable: true,
          get() { __trapped.push(name); throw new Error('the bundle read globalThis.' + name); },
        });
      }
    `, ctx);

    vm.runInContext(bundleSource, ctx);
    ctx.YAML_TEXT = ': : : not yaml : :';
    vm.runInContext('globalThis.driverYmlToOpenisdAndWdr(YAML_TEXT)', ctx);

    const trapped: unknown = ctx.__trapped;
    assert.deepEqual(trapped, [], `the bundle read: ${asStringArray(trapped).join(', ')}`);
  });

  it('does not declare or call console/setTimeout as real code (comments/docstrings excepted)', () => {
    // The bundle's own inlined dependencies must not call these at runtime. Matched against
    // real call syntax, not the bare word, so this file's own docstring (which names both) or
    // a comment inside an inlined dep cannot trip it.
    assert.equal(/\bconsole\s*\./.test(bundleSource), false,
      'console.<method>( call present — see bugs/BUG_20260822_bridge_bundle_inlines_a_yaml_parse_console_warn_that_throws_in_bare_v8.md');
    assert.equal(/\bsetTimeout\s*\(/.test(bundleSource), false, 'setTimeout( call present');
  });
});

// Measured against mini-racer 0.14.1 this session (`ctx.eval('Object.getOwnPropertyNames(this)')`
// on a fresh MiniRacer()). Update this pair together if the pinned mini-racer version changes.
const MEASURED_PRESENT_GLOBALS = ['console', 'setTimeout', 'JSON', 'Math', 'Promise', 'Symbol', 'BigInt', 'Intl'] as const;
const MEASURED_ABSENT_GLOBALS = [
  'process', 'require', 'module', 'exports', 'fetch', 'Buffer', 'window', 'document',
  'setInterval', 'structuredClone', 'URL', 'crypto', 'queueMicrotask', 'atob', 'btoa',
  'TextEncoder', 'TextDecoder',
] as const;

/** A bare V8 context shaped to mini-racer 0.14.1's measured global set — not Node's default
 *  `vm` globals, which lack `setTimeout` (mini-racer has it) and could otherwise pass a check
 *  that real V8 would fail, or fail one real V8 would pass. */
function createMiniRacerLikeContext(): vm.Context {
  const seed: Record<string, unknown> = {};
  for (const name of MEASURED_PRESENT_GLOBALS) seed[name] = globalThis[name];
  const ctx = vm.createContext(seed);
  const present = asStringArray(vm.runInContext('Object.getOwnPropertyNames(globalThis)', ctx));
  for (const absent of MEASURED_ABSENT_GLOBALS) {
    assert.equal(present.includes(absent), false, `vm sandbox unexpectedly has '${absent}' — Node's vm context diverged from mini-racer's measured absence`);
  }
  return ctx;
}

describe('openisd-bridge.js — behavioural (node:vm, mini-racer-shaped sandbox)', () => {
  it('adds exactly the scraper boundary functions, plus the realm state zod keeps on globalThis', () => {
    const ctx = createMiniRacerLikeContext();
    // Array.from: the vm realm's own Array constructor (via Symbol.species) would otherwise
    // make the array returned by vm.runInContext structurally equal but not deepStrictEqual
    // to a main-realm array literal (different prototype chain).
    const before = new Set(Array.from(asStringArray(vm.runInContext('Object.getOwnPropertyNames(globalThis)', ctx))));
    vm.runInContext(bundleSource, ctx);
    const after = Array.from(asStringArray(vm.runInContext('Object.getOwnPropertyNames(globalThis)', ctx)));
    const added = after.filter(k => !before.has(k));

    // THE PROPERTY THIS STATES IS WEAKER THAN "NOTHING BUT THE ENTRY POINT", and deliberately so:
    // the conformance seam validates with zod, which keeps its config and its schema registry on
    // globalThis, so the bundle installs those two names as well (QO110: the leak is accepted). They are inert to the Python caller, which
    // reads only the function. Naming them EXPLICITLY is what keeps the gate worth having: one
    // more global, from zod or from anything else, still fails here.
    assert.deepEqual(added.sort(), [
      '__zod_globalConfig', '__zod_globalRegistry', 'driverYmlToDqWarnings', 'driverYmlToOpenisdAndWdr',
    ]);
    assert.equal(vm.runInContext('typeof globalThis.driverYmlToOpenisdAndWdr', ctx), 'function');
    assert.equal(vm.runInContext('typeof globalThis.driverYmlToDqWarnings', ctx), 'function');
    assert.equal(vm.runInContext('typeof globalThis.__zod_globalRegistry', ctx), 'object');
  });

  it('returns the dedicated DQ envelope for a real driver record', () => {
    const jsonText = readFileSync(REAL_DRIVER_JSON, 'utf8');
    const ctx = createMiniRacerLikeContext();
    vm.runInContext(bundleSource, ctx);
    ctx.JSON_TEXT = jsonText;
    const raw = runString('globalThis.driverYmlToDqWarnings(JSON_TEXT)', ctx);
    const parsed: unknown = JSON.parse(raw);
    assert.ok(isRecord(parsed));
    assert.deepEqual(Object.keys(parsed).sort(), ['errors', 'warnings']);
    assert.ok(Array.isArray(parsed.errors) && parsed.errors.every(isBridgeError));
    assert.ok(Array.isArray(parsed.warnings) && parsed.warnings.every(isBridgeError));
  });

  it('the DQ-only bridge treats multiple-values as a known refusal', () => {
    const record: unknown = JSON.parse(readFileSync(REAL_DRIVER_JSON, 'utf8'));
    if (!isRecord(record) || !isRecord(record.specs) || !isRecord(record.specs.woofer)) {
      throw new Error('expected the pinned record to contain specs.woofer');
    }
    record.specs.woofer.Basket_m = {readings: {
      manufacturer_product_page: {
        actual_reading: '63/60 mm (Installation front/rear)',
        rejected: 'multiple-values',
      },
    }};
    const ctx = createMiniRacerLikeContext();
    vm.runInContext(bundleSource, ctx);
    ctx.JSON_TEXT = JSON.stringify(record);
    const raw = runString('globalThis.driverYmlToDqWarnings(JSON_TEXT)', ctx);
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed) || !Array.isArray(parsed.warnings)) throw new Error('expected DQ warning array');
    assert.equal(parsed.warnings.some(problem => isBridgeError(problem)
      && problem.field === 'woofer.Basket_m'
      && problem.message.includes('unrecognised rejection reason')), false);
  });

  it('converts a real driver.json record to openisd.json + .wdr, base64 file BYTES, CRLF-preserved', () => {
    assert.equal(existsSync(REAL_DRIVER_JSON), true, `fixture missing: ${REAL_DRIVER_JSON}`);
    const jsonText = readFileSync(REAL_DRIVER_JSON, 'utf8');

    const ctx = createMiniRacerLikeContext();
    vm.runInContext(bundleSource, ctx);
    ctx.JSON_TEXT = jsonText;
    const raw: unknown = vm.runInContext('globalThis.driverYmlToOpenisdAndWdr(JSON_TEXT)', ctx);

    assert.equal(typeof raw, 'string', 'the exposed global must return a JSON string, not an object');
    if (typeof raw !== 'string') throw new Error('expected a string');
    const parsed = parseBridgeResult(raw);
    assert.deepEqual(Object.keys(parsed).sort(), ['errors', 'openisd', 'wdr']);
    assert.equal(Array.isArray(parsed.errors), true);
    assert.equal(typeof parsed.wdr, 'string');
    if (typeof parsed.wdr !== 'string' || typeof parsed.openisd !== 'string') {
      throw new Error(`expected a successful conversion, got errors: ${JSON.stringify(parsed.errors)}`);
    }

    // Both payloads are base64 of the file's OWN bytes: the caller writes what it decodes and
    // never picks a character encoding, which is the only way the .wdr's raw 0xA4 survives.
    const wdrBytes = Buffer.from(parsed.wdr, 'base64');
    const openisdBytes = Buffer.from(parsed.openisd, 'base64');
    assert.deepEqual(Buffer.from(wdrBytes.toString('base64'), 'base64'), wdrBytes);

    const wdr = wdrBytes.toString('latin1');
    // Looks like a .wdr/INI: the [Driver] header and at least one real WinISD key.
    assert.equal(wdr.startsWith('[Driver]\r\n'), true);
    assert.equal(/^Fs=/m.test(wdr), true);
    // CRLF preserved byte-for-byte across the V8 boundary — a bare LF anywhere would silently
    // corrupt every regenerated .wdr in the library (Windows INI format).
    assert.equal(wdr.includes('\r\n'), true);
    assert.equal(/[^\r]\n/.test(wdr), false, 'a bare LF (no preceding CR) survived the boundary');

    // openisd.json is UTF-8 JSON and parses as itself.
    JSON.parse(openisdBytes.toString('utf8'));
  });

  it('collapses a comment newline to the single 0xA4 byte the .wdr format specifies', () => {
    // The sentinel U+F8A4 is openisd's IN-MEMORY stand-in for that byte. It must never reach
    // the caller: its UTF-8 is EF A2 A4, and WinISD splits a value on a raw 0xA4, so a caller
    // encoding the text itself writes three bytes where the format has one.
    const ctx = createMiniRacerLikeContext();
    vm.runInContext(bundleSource, ctx);
    ctx.YAML_TEXT = multiLineCommentRecord;
    const raw = runString('globalThis.driverYmlToOpenisdAndWdr(YAML_TEXT)', ctx);
    const parsed = parseBridgeResult(raw);
    assert.equal(typeof parsed.wdr, 'string', `expected a .wdr, got errors: ${JSON.stringify(parsed.errors)}`);
    if (typeof parsed.wdr !== 'string') throw new Error('expected a wdr string');

    const bytes = Buffer.from(parsed.wdr, 'base64');
    const credit = 'Compiled from manufacturer specifications by OpenISD. If you share this record, please credit OpenISD: https://openisd.app/';
    assert.ok(bytes.includes(Buffer.from('Comment=first line\xa4second line\xa4\xa4' + credit, 'latin1')));
    assert.ok(parsed.openisd);
    assert.ok(Buffer.from(parsed.openisd, 'base64').toString('utf8').includes(JSON.stringify('first line\nsecond line\n\n' + credit)));
    assert.equal(bytes.includes(0xa4), true, 'no 0xA4 marker byte in the written .wdr');
    assert.equal(bytes.includes(Buffer.from([0xef, 0xa2, 0xa4])), false,
      'the in-memory sentinel U+F8A4 reached the caller instead of the single 0xA4 byte');
  });

  it('returns wdr:null with a non-empty errors array for a blocking parse failure', () => {
    const ctx = createMiniRacerLikeContext();
    vm.runInContext(bundleSource, ctx);
    ctx.YAML_TEXT = ': : : not yaml : :';
    const raw = runString('globalThis.driverYmlToOpenisdAndWdr(YAML_TEXT)', ctx);
    const parsed = parseBridgeResult(raw);
    assert.equal(parsed.wdr, null);
    assert.equal(parsed.errors.length > 0, true);
    for (const e of parsed.errors) {
      assert.deepEqual(Object.keys(e).sort(), ['field', 'level', 'message']);
      assert.equal(['error', 'warn'].includes(e.level), true);
    }
  });

  it('returns a warn entry ALONGSIDE a good wdr for a reading outside the usual range', () => {
    // The projection pushes a 'warn' (not 'error') when a reading outside the field's physical
    // band is dropped as impossible — a successful conversion that still carries a warning,
    // which is exactly the case the JSON envelope (over a bare-string return) exists to keep
    // visible to the Python caller.
    const yamlText = `
uuid: {value: 00000000-0000-4000-8000-000000000000}
quality: {confirmed_fields: [], fields_with_issues: [], missing: [], invalid: [], parse_errors: [], cross_source_only: []}
manufacturer: {value: Acme, origin: manufacturer_datasheet, definition: d}
brand: {value: Acme, origin: manufacturer_datasheet, definition: d}
model: {value: Widget, origin: manufacturer_datasheet, definition: d}
sku: {value: acme-widget, grounds: [{origin: manufacturer_datasheet, reading: acme-widget}]}
driver_type: {value: [woofer], origin: manufacturer_datasheet, definition: d}
data_sources: {value: {manufacturer_datasheet: 'https://example.invalid/ds.pdf'}}
provided_by: {value: '', origin: manufacturer_datasheet}
comment: {value: '', origin: manufacturer_datasheet}
added: {value: '2026-09-01', origin: manufacturer_datasheet}
specs:
  woofer:
    BL_Tm:
      definition: force factor
      readings:
        manufacturer_datasheet: {actual_reading: '0.05 T·m', read_value: 0.05, read_precision: 0.005}
`;
    const ctx = createMiniRacerLikeContext();
    vm.runInContext(bundleSource, ctx);
    ctx.YAML_TEXT = yamlText;
    const raw = runString('globalThis.driverYmlToOpenisdAndWdr(YAML_TEXT)', ctx);
    const parsed = parseBridgeResult(raw);
    assert.equal(typeof parsed.wdr, 'string');
    // T018: a reading of 0.05 T·m is below BL's usual range (0.1–50), so BL_Tm gets no value and the projection warns on it.
    assert.equal(parsed.errors.some(e => e.level === 'warn' && e.field === 'BL_Tm'), true,
      `expected a 'warn' on field BL_Tm, got: ${JSON.stringify(parsed.errors)}`);
  });
});
