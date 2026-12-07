/**
 * QO8 — side-by-side WinISD vs openisd parity, over mechanically regenerable goldens.
 *
 * Each golden is a project file WinISD ITSELF wrote, byte for byte, committed under
 * `test/fixtures/winisd-parity/goldens/`. Nothing in this file may produce a golden value:
 * a suite whose expectations came from openisd's own output is a tautology that can only
 * ever pass. `test/fixtures/winisd-parity/README.md` gives the WinISD build, the harness
 * commit and the one command that refreshes them.
 *
 * SCOPE — field calculations only. WinISD exposes no way to get a plotted CURVE out as
 * text (README §"Curve data as text"), and reading a chart off a screenshot is not an
 * acceptable golden, so the chart half of QO8 is out of scope until that changes. The
 * engine's own curve regression lives in `packages/design/test/engine/sweep-golden-master.test.ts`, which is a
 * different guarantee: it proves openisd has not changed, not that it matches WinISD.
 *
 * The openisd side runs through the APP's own path — `Driver.fromWdrIni()` + `cell()` — not a
 * re-assembly of the formulas here. A test that reimplemented the derivation would prove
 * only that the test agrees with itself.
 */
import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {createEngine} from '@openisd/design/engine';
import {REFERENCE_CONDITIONS} from '../fixtures/referenceAir.js';
import { OpenISDDriver, type Readable } from '@openisd/design';
import { winISDDriverToOpenISDDeviceJson } from '../../domain/winIsdDriverImport.js';
import { openIsdDriverToWinIsdDriver } from '../../domain/driverRecordConverter.js';
import {WinISDDriver} from '../../winisd/winisdDriver.js';
const here = dirname(fileURLToPath(import.meta.url));
const fixtures = join(here, 'fixtures', 'winisd-parity');
const GOLDENS_DIR = join(fixtures, 'goldens');

/**
 * Agreement required of every compared field: 1e-9 relative, with a 1e-12 absolute floor
 * for values at or near zero.
 *
 * WHY THAT NUMBER, from both ends:
 *
 *  - The FLOOR it must clear. WinISD writes each value as ~15 significant decimal digits,
 *    so the file itself costs up to ~1e-15 relative on the round trip, and each program
 *    evaluates its formula in IEEE-754 doubles (eps 2.2e-16) over at most a few dozen
 *    operations — call it 1e-14 relative of accumulated rounding, generously. 1e-9 sits
 *    five orders ABOVE that, so no amount of ordering or associativity difference between
 *    two implementations of the same formula can trip it.
 *  - The CEILING it must stay under. The smallest difference that actually matters here is
 *    a different FORMULA, and every such difference measured in this codebase is orders of
 *    magnitude bigger: Rme's two candidate routes differ by 3.1e-3 relative on a real
 *    record (engine/src/driver.ts, block 13); WinISD's frozen air versus physically derived
 *    air is 0.077 dB of SPL, 8.6e-4 relative; the 6-significant-figure truncation in
 *    `constants.ts` is 1.8e-6 relative. 1e-9 is three orders below the SMALLEST of those.
 *
 * So the band between "float noise" and "a real difference" is about five orders wide, and
 * 1e-9 sits in the middle of it. A looser tolerance would hide the constant truncation; a
 * tighter one would start reporting decimal round-trip as a defect.
 */
const REL_TOL = 1e-9;
const ABS_TOL = 1e-12;

interface Scenario {
  id: string;
  purpose: string;
  driver: Record<string, number | string>;
  box: Record<string, number>;
  environment: { T: number; p: number; phi: number };
  signal: { Rg: number; P: number };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

function isScenario(v: unknown): v is Scenario {
  return isRecord(v)
    && typeof v.id === 'string'
    && typeof v.purpose === 'string'
    && isRecord(v.driver) && Object.values(v.driver).every(x => typeof x === 'number' || typeof x === 'string')
    && isRecord(v.box) && Object.values(v.box).every(x => typeof x === 'number')
    && isRecord(v.environment)
    && typeof v.environment.T === 'number' && typeof v.environment.p === 'number' && typeof v.environment.phi === 'number'
    && isRecord(v.signal) && typeof v.signal.Rg === 'number' && typeof v.signal.P === 'number';
}

function asScenarios(v: unknown): Scenario[] {
  if (!Array.isArray(v) || !v.every(isScenario)) throw new Error('expected a Scenario[] value');
  return v;
}

const parsedScenariosFile: unknown = JSON.parse(readFileSync(join(fixtures, 'scenarios.json'), 'utf8'));
if (!isRecord(parsedScenariosFile)) throw new Error('expected scenarios.json to parse to an object');
const scenarios: Scenario[] = asScenarios(parsedScenariosFile.scenarios);

/**
 * Scenario ids with no golden and none obtainable — confirmed by a bug record documenting an
 * unrecoverable WinISD/Wine crash, not merely "nobody ran the regenerate command yet". Every
 * OTHER missing golden still fails loudly via the guard test below; this list is the one
 * sanctioned exception, and the second guard test keeps it honest if a golden ever does land.
 */
const UNCAPTURABLE: { id: string; reference: string }[] = [];
const uncapturableIds = new Set(UNCAPTURABLE.map(u => u.id));

/** Parse a WinISD `.wpr`/`.wdr`: flat INI, `[Section]` headers, `key=value`, no comments. */
function parseIni(text: string): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  let section = '';
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('[')) { section = line.slice(1, -1); out[section] ??= {}; continue; }
    const i = line.indexOf('=');
    if (i < 0) continue;
    (out[section] ??= {})[line.slice(0, i)] = line.slice(i + 1);
  }
  return out;
}

/** Render a scenario's ENTERED driver fields as `.wdr` text — the same keys the generator wrote. */
function scenarioWdr(s: Scenario): string {
  const lines = ['[Driver]'];
  for (const [k, v] of Object.entries(s.driver)) lines.push(`${k}=${v}`);
  return lines.join('\r\n') + '\r\n';
}

/**
 * The `[Driver]` keys compared on every scenario: the T/S consistency group, the geometry
 * WinISD derives from it, and the whole Advanced-parameters pane. `EBP` is handled
 * separately (the Driver class does not carry it; `ebp()` in the engine does).
 *
 * Shared with `winisd-parity-field-dispatch.test.ts` via `fixtures/wdr-ini-driver-fields.json` —
 * a plain data file with no domain-meaningful assertion of its own, so sharing it is not the
 * "tests construct their own data" violation sharing a lookup/computation would be. Each file
 * still writes its own dispatch and its own assertions against this same name list.
 */
/** Narrows a parsed JSON fixture to `string[]` — this file's only way to read the shared field
 *  name list, never a cast. */
function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === 'string')) {
    throw new Error(`expected a string[] value, got ${JSON.stringify(v)}`);
  }
  return v;
}

const parsedFieldList: unknown = JSON.parse(readFileSync(join(here, 'fixtures', 'wdr-ini-driver-fields.json'), 'utf8'));
const WDR_INI_DRIVER_FIELDS: readonly string[] = asStringArray(parsedFieldList);

/** Dispatch one of `WDR_INI_DRIVER_FIELDS`'s `.wdr`-spelled names to its own `DriverSpec` field's `Cell`
 *  — `DriverSpec`'s fields never appear as
 *  a public parameter on `OpenISDDriver` (see
 *  ENCAPSULATION_AND_LAYERING.md); this file's field list is runtime data, so the dispatch lives
 *  here, written out long-form per field — this test is the independent arbiter of what each
 *  name means and must not borrow the mapping from production code (tests must be an independent
 *  arbiter with their own opinion). The coverage test in
 *  the suite below calls this and `solvedFieldValue` against a real fixture for every name in
 *  `WDR_INI_DRIVER_FIELDS`/`Re`, so a name with no case here fails loudly instead of reading as absent. */
function driverFieldCell(d: OpenISDDriver, field: string): Readable<number | null> | undefined {
  const spec = d.specs;
  switch (field) {
    case 'Fs': return spec.Fs_hz;
    case 'Re': return spec.Re_ohm;
    case 'Qts': return spec.Qts;
    case 'Qes': return spec.Qes;
    case 'Qms': return spec.Qms;
    case 'Cms': return spec.Cms_m_per_N;
    case 'Mms': return spec.Mms_kg;
    case 'Rms': return spec.Rms_kg_per_s;
    case 'BL': return spec.BL_Tm;
    case 'Sd': return spec.Sd_m2;
    case 'Vas': return spec.Vas_m3;
    case 'Dd': return spec.Dd_m;
    case 'Vd': return spec.Vd_m3;
    case 'no': return spec.no;
    case 'SPL': return spec.SPL_dB;
    case 'USPL': return spec.USPL_dB;
    case 'SPLmax': return spec.SPLmax_dB;
    case 'SPLmaxLF': return spec.SPLmaxLF_dB;
    case 'gamma': return spec.gamma_m_per_s2_A;
    case 'Rme': return spec.Rme_kg_per_s;
    case 'Mpow': return spec.Mpow_N_per_sqrtW;
    case 'Mcost': return spec.Mcost_kg_per_s;
    case 'Gloss': return spec.Gloss;
    case 'c': return spec.c_m_per_s;
    case 'roo': return spec.roo_kg_per_m3;
    default: return undefined;
  }
}

/** Dispatch one of the same `.wdr`-spelled names to its own field on the driver's live spec
 *  window — the route for a field the spec itself cannot state, or one the driver left
 *  not-available (S2-10: `OpenISDDriver.solveConsistencyGroup()`'s bag is gone; every driver
 *  here is constructed via `fromConformingRecord`/`.wrap()`, which always `resolve()`s once
 *  immediately, T11/S2-7c — so `.ts.X.value` already carries whatever that bag used to
 *  (re)compute fresh). Same dispatch shape and the same independent-arbiter reasoning as
 *  `driverFieldCell` above. */
function solvedFieldValue(solved: OpenISDDriver['specs'], field: string): number | undefined {
  switch (field) {
    case 'Fs': return solved.Fs_hz.value ?? undefined;
    case 'Re': return solved.Re_ohm.value ?? undefined;
    case 'Qts': return solved.Qts.value ?? undefined;
    case 'Qes': return solved.Qes.value ?? undefined;
    case 'Qms': return solved.Qms.value ?? undefined;
    case 'Cms': return solved.Cms_m_per_N.value ?? undefined;
    case 'Mms': return solved.Mms_kg.value ?? undefined;
    case 'Rms': return solved.Rms_kg_per_s.value ?? undefined;
    case 'BL': return solved.BL_Tm.value ?? undefined;
    case 'Sd': return solved.Sd_m2.value ?? undefined;
    case 'Vas': return solved.Vas_m3.value ?? undefined;
    case 'Dd': return solved.Dd_m.value ?? undefined;
    case 'Vd': return solved.Vd_m3.value ?? undefined;
    case 'no': return solved.no.value ?? undefined;
    case 'SPL': return solved.SPL_dB.value ?? undefined;
    case 'USPL': return solved.USPL_dB.value ?? undefined;
    case 'SPLmax': return solved.SPLmax_dB.value ?? undefined;
    case 'SPLmaxLF': return solved.SPLmaxLF_dB.value ?? undefined;
    case 'gamma': return solved.gamma_m_per_s2_A.value ?? undefined;
    case 'Rme': return solved.Rme_kg_per_s.value ?? undefined;
    case 'Mpow': return solved.Mpow_N_per_sqrtW.value ?? undefined;
    case 'Mcost': return solved.Mcost_kg_per_s.value ?? undefined;
    case 'Gloss': return solved.Gloss.value ?? undefined;
    case 'c': return solved.c_m_per_s.value ?? undefined;
    case 'roo': return solved.roo_kg_per_m3.value ?? undefined;
    default: return undefined;
  }
}

/**
 * A field's value when it is a finite NUMBER. `null` here is a real answer — openisd leaves a
 * field absent where it has no route to it.
 */
function num(drv: OpenISDDriver, field: string): number | null {
  // A field the record can state is read through its own spec field, so its E/C/N provenance is
  // exercised exactly as the app sees it. Everything else is read from the solved engine bag,
  // which is the only place it exists.
  const cell = driverFieldCell(drv, field);
  if (cell && cell.value !== null) {
    return typeof cell.value === 'number' && Number.isFinite(cell.value) ? cell.value : null;
  }
  const v = solvedFieldValue(drv.specs, field);
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

/**
 * A golden's `[Driver]` block is NOT all WinISD's arithmetic. It also echoes the input back and
 * writes 0 for a key the input omitted, and its own ParState says which is which: `C` is a value
 * WinISD calculated, `E` a value it was given or defaulted to.
 *
 * So a field is one WinISD DECLINED to calculate when its slot reads `E` and the scenario never
 * entered the key — WinISD had no answer and wrote its unset default. `Mcost` is the case:
 * `Rme·(1 + Xmax/min(Hc,Hg))` has no value at `Hc = Hg = 0`, the harness (`lib/wdr.py`
 * `write_wpr`) writes only the keys the scenario names, and every such golden marks slot 36 `E`
 * beside `Mcost=0`. `gap-geometry` is the control: with `Hc = 12 mm, Hg = 6 mm` WinISD marks the
 * slot `C` and writes `13.18359375`, which IS compared, and passes.
 *
 * The slot map is `packages/design/winisd/parstate.ts`, fixed by WinISD's own single-parameter
 * probes in `drivers/mysamples/winisd/s-*.wdr` and pinned by `wdr-ini-byte-round-trip.test.ts` — not by
 * anything this suite computes.
 */
function winisdDeclined(scenario: Scenario, goldenDriver: WinISDDriver | undefined, key: string): boolean {
  if (!goldenDriver) return false;
  if (key in scenario.driver) return false;
  return goldenDriver.cell(key).state === 'entered';
}

function close(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(ABS_TOL, REL_TOL * Math.max(Math.abs(a), Math.abs(b)));
}

function relative(winisd: number, openisd: number): number {
  return winisd === 0 ? Math.abs(openisd) : Math.abs(openisd - winisd) / Math.abs(winisd);
}

function report(field: string, winisd: number, openisd: number): string {
  return `${field}: WinISD ${winisd} vs openisd ${openisd} `
       + `(relative ${relative(winisd, openisd).toExponential(3)})`;
}

interface ProjectAir {
  readonly c: number;
  readonly rho: number;
}

/**
 * openisd's air for a project at a temperature other than WinISD's Options 20 °C, at 30 % and
 * 101325 Pa. The values are the moist-air model's, recorded once (2026-12-07). That model
 * reproduces real WinISD's own saved pairs exactly at 273.15, 293.15 and 313.15 K (air.test.ts
 * 'reproduces real WinISD at every measured environment, EXACTLY'); no WinISD capture exists at
 * 303.15 K. WinISD's file keeps the 20 °C pair (c 1.80 % lower, rho 3.51 % higher).
 */
const PROJECT_AIR: ReadonlyMap<number, ProjectAir> = new Map([
  [303.15, {c: 349.8713343332376, rho: 1.1588518688101408}],
]);

/** Compare one field: openisd agrees with what WinISD wrote. */
function compare(scenarioId: string, field: string, winisd: number, openisd: number): void {
  assert.ok(close(winisd, openisd), `${scenarioId}: ${report(field, winisd, openisd)}`);
}

/**
 * ParState slots where openisd's own mark is right and WinISD's is not, each with openisd's mark.
 * Every golden was made by opening a 22-key .wdr with no ParState line and letting WinISD save it.
 * On that path WinISD marks E (entered) every slot it neither read nor calculated, a value nobody
 * typed (bugs/archive/BUG_20260813_parstate-writer-emits-n-for-the-34-slots-the-driver-does-not-model.md).
 * openisd marks such a slot N (not available) or, where it supplies or works out the value, C.
 */
function openisdOwnMark(scenario: Scenario, slot: number): string | undefined {
  // c and roo: worked out from the project's air (WinISD's own New->Save marks them C too,
  // drivers/mysamples/winisd/probe-all-defaults.wdr). Their values are compared as air.c, air.roo.
  if (slot === 47 || slot === 48) return 'C';
  // Mcost = Rme·(1 + Xmax/min(Hc, Hg)) has no value at Hc = Hg = 0. With a gap stated WinISD
  // calculates it as well, and both mark it C (gap-geometry).
  if (slot === 36) return Number(scenario.driver.Hc) === 0 || Number(scenario.driver.Hg) === 0 ? 'N' : undefined;
  // Never entered by a scenario and never derived from the T/S set: fLe (6), KLe (7), Xlim (10),
  // alfaVC (29), Rt (30), Ct (31) and the dimensions Thick, Depth, MagDepth, Magnet, Basket, Outer,
  // Vcd, DVol (38-45). Slot 20 has no WDR key at all (packages/design/winisd/parstate.ts).
  if ([6, 7, 10, 20, 29, 30, 31, 38, 39, 40, 41, 42, 43, 44, 45].includes(slot)) return 'N';
  return undefined;
}

describe('WinISD parity (functional) — field calculations against goldens WinISD itself wrote', () => {
  it('every scenario has a golden, and every golden names the scenario it came from', () => {
    const missing = scenarios
      .filter(s => !uncapturableIds.has(s.id))
      .filter(s => !existsSync(join(GOLDENS_DIR, `${s.id}.wpr`)));
    assert.equal(missing.length, 0,
      `no WinISD golden for ${missing.map(s => s.id).join(', ')} — regenerate with the command in ` +
      'test/fixtures/winisd-parity/README.md. A missing golden is a missing measurement, never a skip.');
  });

  it('every UNCAPTURABLE entry is still actually missing its golden', () => {
    const stale = UNCAPTURABLE.filter(u => existsSync(join(GOLDENS_DIR, `${u.id}.wpr`)));
    assert.deepEqual(stale, [],
      `${stale.map(u => u.id).join(', ')} now HAS a golden on disk — remove it from UNCAPTURABLE ` +
      'in this file and let it run as a normal scenario.');
  });

  it('the recorded provenance names the WinISD build and the harness commit that produced the goldens', () => {
    const parsedProvenance: unknown = JSON.parse(readFileSync(join(fixtures, 'provenance.json'), 'utf8'));
    if (!isRecord(parsedProvenance)) throw new Error('expected provenance.json to parse to an object');
    const provenanceScenariosRaw = parsedProvenance.scenarios;
    if (!Array.isArray(provenanceScenariosRaw)) throw new Error('expected provenance.scenarios to be an array');
    const provenanceScenarios: unknown[] = provenanceScenariosRaw;
    const p = {
      winisdVersion: parsedProvenance.winisdVersion,
      harnessCommit: parsedProvenance.harnessCommit,
      winisdExeSha256: parsedProvenance.winisdExeSha256,
      scenarios: provenanceScenarios,
    };
    assert.ok(p.winisdVersion, 'provenance.json does not say which WinISD produced these goldens');
    assert.ok(p.harnessCommit, 'provenance.json does not say which harness commit produced these goldens');
    assert.ok(p.winisdExeSha256, 'provenance.json does not fingerprint the winisd.exe that ran');
    const capturedCount = scenarios.length - UNCAPTURABLE.length;
    assert.equal(p.scenarios.length, capturedCount,
      `provenance.json names ${p.scenarios.length} scenarios but ${capturedCount} have goldens ` +
      `(${scenarios.length} total minus ${UNCAPTURABLE.length} UNCAPTURABLE) — some goldens are ` +
      'from a different run than others, or UNCAPTURABLE is out of date');
  });

  for (const s of scenarios) {
    const uncapturable = UNCAPTURABLE.find(u => u.id === s.id);
    if (uncapturable) {
      describe(s.id, () => {
        it(`has no golden and none is obtainable — ${uncapturable.reference}`, () => {
          assert.ok(!existsSync(join(GOLDENS_DIR, `${s.id}.wpr`)),
            `${s.id} now has a golden on disk — remove it from UNCAPTURABLE, this assertion is stale`);
          assert.ok(existsSync(join(here, '..', '..', '..', '..', uncapturable.reference)),
            `${uncapturable.reference} does not exist — UNCAPTURABLE cites a bug record that is gone`);
        });
      });
      continue;
    }
    describe(s.id, () => {
      // Read lazily: a missing golden must be reported by the guard test above, with the
      // regenerate command, not as a collection crash that hides every other scenario.
      const path = join(GOLDENS_DIR, `${s.id}.wpr`);
      const golden: Record<string, Record<string, string>> = existsSync(path)
        ? parseIni(readFileSync(path, 'utf8'))
        : {};
      // The golden's [Driver] section, read through the same `.wdr` codec as the scenario — so the
      // test never interprets a ParState slot itself; the codec's `cell()` already has.
      const goldenDriver = golden.Driver
        ? WinISDDriver.fromWdrIni(
            ['[Driver]', ...Object.entries(golden.Driver).map(([k, v]) => `${k}=${v}`)].join('\r\n'),
          )
        : undefined;
      const asRead = WinISDDriver.fromWdrIni(scenarioWdr(s));
      const { record } = winISDDriverToOpenISDDeviceJson(asRead);
      const conformed = OpenISDDriver.fromConformingRecord(record, createEngine());
      if (Array.isArray(conformed)) throw new Error(`${s.id}: not a valid driver: ${conformed.join(', ')}`);
      const drv = conformed;

      it('WinISD accepted the scenario and wrote a driver block back', () => {
        assert.ok(golden.Driver, `${s.id}: the golden has no [Driver] section`);
        assert.ok(golden.Box, `${s.id}: the golden has no [Box] section`);
      });

      for (const key of WDR_INI_DRIVER_FIELDS) {
        it(`${key}`, () => {
          const raw = golden.Driver[key];
          assert.ok(raw != null, `${s.id}: the real WinISD app wrote no entry for field ${key} into ` +
            'the golden file — this indicates a bug in WinISD or a corrupt golden file — either way ' +
            'this is a test case failure and needs investigation');
          const winisd = parseFloat(raw);
          const openisd = num(drv, key);

          if (openisd === null) {
            // openisd leaves a field ABSENT where it has no route to it. That is a real
            // answer, not a number, so it is only acceptable when WinISD had no route either
            // (its ParState slot says the value was echoed, not calculated) or when the
            // difference is recorded as deliberate.
            assert.ok(winisdDeclined(s, goldenDriver, key),
              `${s.id}: openisd produced no ${key} at all, but WinISD wrote ${winisd}: openisd is missing a route.`);
            return;
          }
          compare(s.id, key, winisd, openisd);
        });
      }

      it('EBP', () => {
        const raw = golden.Driver.EBP;
        assert.ok(raw != null, `${s.id}: the real WinISD app wrote no entry for field EBP into the ` +
          'golden file — this indicates a bug in WinISD or a corrupt golden file — either way this ' +
          'is a test case failure and needs investigation');
        const winisd = parseFloat(raw);
        const fs = num(drv, 'Fs'), qes = num(drv, 'Qes');
        assert.ok(fs !== null && qes !== null, `${s.id}: openisd has no Fs/Qes to form EBP from`);
        compare(s.id, 'EBP', winisd, createEngine().driver.ebp(fs, qes));
      });

      it('air — openisd against the pair WinISD stored', () => {
        // WinISD stores the air of its Options environment, which every golden left at its factory
        // 20 °C / 30 % / 101325 Pa; a project's own temperature never moves it (env-t-303's stored
        // pair is byte-identical to its 20 °C twin env-rh-30). So the stored pair is compared with
        // openisd's air at those same conditions.
        const engine = createEngine();
        const options = engine.environment.solve(REFERENCE_CONDITIONS).values;
        for (const [key, got] of [['c', options.c], ['roo', options.rho]] as const) {
          compare(s.id, `air.${key}`, parseFloat(golden.Driver[key]), got);
        }
        // openisd's air for the project follows the project's own temperature (QO88).
        if (s.environment.T !== REFERENCE_CONDITIONS.tempK) {
          const project = engine.environment.solve({...REFERENCE_CONDITIONS, tempK: s.environment.T}).values;
          const want = PROJECT_AIR.get(s.environment.T);
          assert.ok(want, `${s.id}: no stated air for a project at ${s.environment.T} K`);
          assert.equal(project.c, want.c, `${s.id}: c at ${s.environment.T} K`);
          assert.equal(project.rho, want.rho, `${s.id}: rho at ${s.environment.T} K`);
          // A second route to rho: WinISD's model takes it from c as rho = gamma·p/c² (air.test.ts).
          const fromC = 1.4 * REFERENCE_CONDITIONS.pressurePa / (project.c * project.c);
          assert.ok(Math.abs(project.rho - fromC) <= 5e-15 * fromC, `${s.id}: rho ${project.rho} vs gamma·p/c² ${fromC}`);
        }
      });

      if (Number(s.box.BType) === 0) {
        it('Box.Fr — the sealed system resonance Fsc WinISD computed', () => {
          // For BType=0 the Box tab's disabled Fsc edit mirrors into [Box].Fr on Save at ~15
          // significant digits (winisd_research/WINE_HARNESS.md). It is the one box-side
          // calculation WinISD commits to file at full precision.
          const winisd = parseFloat(golden.Box.Fr);
          const fs = num(drv, 'Fs'), vas = num(drv, 'Vas');
          const qts = num(drv, 'Qts'), qms = num(drv, 'Qms');
          const qes = num(drv, 'Qes'), re = num(drv, 'Re');
          assert.ok(fs !== null && vas !== null && qts !== null && re !== null,
            `${s.id}: openisd cannot form Fsc — Fs/Vas/Qts/Re missing`);
          const engine = createEngine();
          const openisd = engine.sealed.resonance({
            Fs: fs, Vas: vas, Vb: s.box.Vr, Ql: s.box.Qlr, Qa: s.box.Qar,
            // WinISD's readout is Qts recomputed with Re+Rg, not bare Qts (WINE_HARNESS.md).
            Qts: engine.driver.sourceLoadedQts(qms ?? NaN, qes ?? NaN, re, s.signal.Rg, qts),
          }).Fsc;
          compare(s.id, 'Box.Fr', winisd, openisd);
        });
      }

      it('ParState — the per-field E/C/N marks WinISD assigned', () => {
        const winisd = golden.Driver.ParState;
        assert.ok(winisd, `${s.id}: the golden carries no ParState`);
        const written = openIsdDriverToWinIsdDriver(drv, []);
        const openisd = parseIni(written.toWdrIni()).Driver.ParState;
        assert.ok(openisd, `${s.id}: openisd produced no ParState`);
        assert.equal(openisd.length, winisd.length,
          `${s.id}: ParState length ${openisd.length} vs WinISD's ${winisd.length}`);
        const mismatches: string[] = [];
        for (let i = 0; i < winisd.length; i++) {
          const expected = openisdOwnMark(s, i) ?? winisd[i];
          if (openisd[i] !== expected) mismatches.push(`slot ${i}: expected ${expected} (WinISD ${winisd[i]}) vs openisd ${openisd[i]}`);
        }
        assert.deepEqual(mismatches, [], `${s.id}: ParState — ${mismatches.join('; ')}`);
      });
    });
  }
});
