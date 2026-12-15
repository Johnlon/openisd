/**
 * ND140-PR passive radiator box: calculation parity after ONE typed edit in the PR pane (T429). Golden data: `../fixtures/winisd-edit-captures/nd140-pr/*.json`,
 * WinISD 0.7.0.950 charts logged by debugger after ONE value was typed into the running WinISD
 * (winisd_research runs/sweep-t429-nd140pr-pr-edit-*).
 * One block per run: load parity, every captured chart (including the PR transfer function and PR excursion),
 * the Box tab readouts (Vb, Fp). The Vas run has its own block: WinISD rounds a typed PR Vas to 4 decimals.
 */
import assert from 'node:assert/strict';
import {describe, it} from 'vitest';
import {
  BOX_VOLUME, GROUP_DELAY_BOUND_MS, PR_TUNING, applyPrEdit, assertChartMatches, assertLoadParity, assertPrLoadParity,
  assertReadout, chartRules, loadBase, loadEditCapture, printed, sweepAfterEdit, worstDeviation,
} from '../fixtures/winisdEditCapture.js';
import type {EditCapture, PrEditTarget, Quantity, Swept} from '../fixtures/winisdEditCapture.js';
import {itPrSdEditTakesEffectAndWinisdIgnoresIt} from '../fixtures/winisdPrSdEdit.js';

interface Run { readonly fixture: string; readonly title: string; readonly edit: PrEditTarget }

function describeRun(run: Run): void {
  describe(`ND140-PR ${run.title} (sweep-t429-nd140pr-${run.fixture})`, () => {
    const capture = loadEditCapture('nd140-pr', run.fixture);
    const project = loadBase(capture);
    it('the base file loads as the file states', () => {
      assertLoadParity(loadBase(capture), capture);
      assertPrLoadParity(loadBase(capture), capture);
    });
    applyPrEdit(project, capture, run.edit);
    const swept = sweepAfterEdit(project, capture);
    const rules = chartRules(GROUP_DELAY_BOUND_MS);
    const pr = project.box.passiveRadiator;
    const checks: {readonly label: string; readonly check: () => void}[] = [
      ...[...capture.charts.keys()].map((q: Quantity) => ({label: q, check: () => assertChartMatches(capture, swept, q, rules)})),
      {label: 'Box tab: Vb', check: () => assertReadout(capture, BOX_VOLUME, pr.volume_m3.value, 'Box tab: Vb')},
      {label: 'Box tab: Fp', check: () => assertReadout(capture, PR_TUNING, pr.systemTuning_hz.value, 'Box tab: Fp')},
    ];
    for (const c of checks) {
      // WinISD ignores a typed PR Sd, so its radiator excursion is not the typed Sd's: see winisdPrSdEdit.ts.
      if (run.fixture === 'pr-prsd' && c.label === 'prexcursion') itPrSdEditTakesEffectAndWinisdIgnoresIt('nd140-pr', capture, run.edit);
      else it(`${c.label} matches`, c.check);
    }
  });
}

const pr = (field: string, prSpec: PrEditTarget['prSpec']): PrEditTarget => ({pane: 'PR', field, prSpec});
describeRun({fixture: 'pr-prfs', title: 'PR Fs typed in the PR pane', edit: pr('Fs', 'Fs_hz')});
describeRun({fixture: 'pr-prqms', title: 'PR Qms typed in the PR pane', edit: pr('Qms', 'Qms')});
describeRun({fixture: 'pr-prxmax', title: 'PR Xmax typed in the PR pane', edit: pr('Xmax', 'Xmax_m')});
describeRun({fixture: 'pr-prsd', title: 'PR Sd typed in the PR pane', edit: pr('Sd', 'Sd_m2')});
describeRun({fixture: 'pr-prme', title: 'PR Me typed in the PR pane', edit: pr('Me', 'addedMass_kg')});
describeRun({fixture: 'pr-prnpr', title: 'PR Npr typed in the PR pane', edit: pr('Npr', 'count')});

// ── PR Vas: WinISD acts on the typed figure rounded to 4 decimals ────────────────────────────────

/**
 * Typed into WinISD's PR pane, Vas 0.00966 acts as 0.0097: every chart and the Fp readout are those of 0.0097, and the file WinISD
 * saves states 0.0097 (winisd_research/archive/findings/FINDING_20261019_pr-vas-edit-rounded-to-4-decimals.md). OpenISD uses the
 * typed figure. Each check therefore states both halves, with the normal parity bounds: OpenISD with the typed Vas is OFF WinISD's
 * capture, and OpenISD given the rounded Vas is ON it.
 */
describe('ND140-PR PR Vas typed in the PR pane (sweep-t429-nd140pr-pr-prvas)', () => {
  const capture = loadEditCapture('nd140-pr', 'pr-prvas');
  const edit = pr('Vas', 'Vas_m3');
  const rules = chartRules(GROUP_DELAY_BOUND_MS);
  /** The typed figure as WinISD acted on it: 4 decimals. */
  const rounded = Number(capture.typed.toFixed(4));
  const withVas = (vas: number): {readonly project: ReturnType<typeof loadBase>; readonly swept: Swept} => {
    const project = loadBase(capture);
    const typedRun: EditCapture = {...capture, typed: vas};
    applyPrEdit(project, typedRun, edit);
    return {project, swept: sweepAfterEdit(project, capture)};
  };
  const typed = withVas(capture.typed);
  const asWinisd = withVas(rounded);

  it('the base file loads as the file states', () => {
    assertLoadParity(loadBase(capture), capture);
    assertPrLoadParity(loadBase(capture), capture);
  });
  it('the typed Vas has more than 4 decimals, OpenISD holds it as typed, and WinISD saved it rounded to 4', () => {
    assert.equal(capture.typed, 0.00966);
    assert.equal(rounded, 0.0097);
    assert.equal(typed.project.box.passiveRadiator.radiator.spec.Vas_m3.value, capture.typed);
    assert.equal(Number(capture.saved?.['PassiveRadiator']?.['Vas']), rounded);
  });
  for (const q of capture.charts.keys()) {
    it(`${q} after PR Vas: OpenISD with the typed ${capture.typed} is off WinISD's chart, with ${rounded} it matches`, () => {
      const off = worstDeviation(capture, typed.swept, q, rules[q]);
      assert.ok(off.excess > 0, `${q}: OpenISD with the typed Vas is within the parity bound of WinISD (worst ${off.worst})`);
      assertChartMatches(capture, asWinisd.swept, q, rules);
    });
  }
  it('Box tab: Vb matches', () => assertReadout(capture, BOX_VOLUME, typed.project.box.passiveRadiator.volume_m3.value, 'Box tab: Vb'));
  it(`Box tab: Fp after PR Vas: WinISD prints the Fp of Vas ${rounded}, not of the typed ${capture.typed}`, () => {
    const {value, decimals} = printed(capture, PR_TUNING);
    const fpTyped = typed.project.box.passiveRadiator.systemTuning_hz.value;
    assert.ok(fpTyped !== null && Math.abs(fpTyped - value) > 0.5 * 10 ** -decimals, `Fp of the typed Vas ${fpTyped} rounds to WinISD's ${value}`);
    assertReadout(capture, PR_TUNING, asWinisd.project.box.passiveRadiator.systemTuning_hz.value, 'Box tab: Fp');
  });
});
