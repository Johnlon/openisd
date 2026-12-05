/**
 * WinISD ignores a passive-radiator Sd typed into its PR pane (winisd_research/archive/findings/FINDING_20261003_pr-sd-edit-ignored.md):
 * the box reads back the typed figure, but the Cone excursion (PR) chart stays that of the Sd the file was loaded with, and the file
 * it saves afterwards still states the loaded Sd. OpenISD uses the typed Sd. So the radiator excursion of an Sd run is not compared
 * point for point with WinISD's; these checks state what each program does instead.
 *
 * No run in the fixture set captures the untouched base, and none loads a file saved with the new Sd. WinISD's base chart is taken
 * from the run on the SAME base file where Xmax was typed: Xmax is a limit line and enters no chart.
 */
import assert from 'node:assert/strict';
import {it} from 'vitest';
import {GROUP_DELAY_BOUND_MS, applyPrEdit, assertChartMatches, chartRules, loadBase, loadEditCapture, sweepAfterEdit, worstDeviation} from './winisdEditCapture.js';
import type {EditCapture, PrEditTarget} from './winisdEditCapture.js';

/** The run on the same base file whose typed value (the radiator's Xmax) enters no chart. */
const BASE_CHART_RUN = 'pr-prxmax';

function statedSd(ini: EditCapture['inputProject'], what: string): number {
  const sd = Number(ini['PassiveRadiator']?.['Sd']);
  assert.ok(Number.isFinite(sd) && sd > 0, `${what}: the file states no PR Sd`);
  return sd;
}

/** The two radiator-excursion tests of a run where the PR Sd was typed. Call inside the run's `describe`. */
export function itPrSdEditTakesEffectAndWinisdIgnoresIt(driverDir: string, capture: EditCapture, target: PrEditTarget): void {
  const rule = chartRules(GROUP_DELAY_BOUND_MS).prexcursion;
  const base = sweepAfterEdit(loadBase(capture), capture);
  const editedProject = loadBase(capture);
  applyPrEdit(editedProject, capture, target);
  const edited = sweepAfterEdit(editedProject, capture);
  const loadedSd = statedSd(capture.inputProject, 'base file');
  const points = capture.charts.get('prexcursion') ?? [];

  it('prexcursion after PR Sd: the typed Sd takes effect in OpenISD (excursion scales as loaded Sd / typed Sd)', () => {
    assert.notEqual(capture.typed, loadedSd);
    assert.equal(editedProject.box.passiveRadiator.radiator.spec.Sd_m2.value, capture.typed);
    const before = rule.series(base);
    const after = rule.series(edited);
    assert.ok(before !== null && after !== null && points.length > 0, 'OpenISD or the capture has no radiator excursion');
    for (const p of points) {
      const b = before[p.i];
      const a = after[p.i];
      assert.ok(a !== undefined && b !== undefined && b > 0, `no radiator excursion at point ${p.i}`);
      // The radiator's volume flow is unchanged (Fs, Qms and Vas fix its mass, compliance and loss), so its travel is flow / Sd.
      assert.ok(Math.abs(a - b * loadedSd / capture.typed) <= rule.bound(a), `${p.f} Hz: ${a} mm is not ${b} mm x ${loadedSd}/${capture.typed}`);
      assert.ok(Math.abs(a - b) > rule.bound(b), `${p.f} Hz: the Sd edit left the excursion at ${b} mm`);
    }
    // ...and so OpenISD is off WinISD's chart, at every point, by more than the parity bound.
    for (const p of points) assert.ok(Math.abs((after[p.i] ?? NaN) - p.v) > rule.bound(p.v), `${p.f} Hz: OpenISD is on WinISD's chart`);
  });

  it('prexcursion after PR Sd: WinISD did not move (its chart is its own base chart, and it saved the loaded Sd)', () => {
    const baseRun = loadEditCapture(driverDir, BASE_CHART_RUN);
    assert.deepEqual(baseRun.inputProject, capture.inputProject, `${BASE_CHART_RUN} starts from another base file`);
    assert.equal(baseRun.field, 'Xmax');
    // WinISD against WinISD: both charts are logged doubles, so "unchanged" is equality to the last bit.
    assert.ok(points.length > 0, 'the capture has no radiator excursion');
    assert.deepEqual(points, baseRun.charts.get('prexcursion'));
    // The same chart is OpenISD's for the untouched base, to the normal parity bound.
    assertChartMatches(capture, base, 'prexcursion', chartRules(GROUP_DELAY_BOUND_MS));
    assert.ok(worstDeviation(capture, edited, 'prexcursion', rule).excess > 0, 'OpenISD with the typed Sd is on WinISD\'s chart');
    // The file WinISD saved after the edit still states the loaded Sd.
    assert.ok(capture.saved !== null, 'the run kept no saved file');
    assert.equal(statedSd(capture.saved, 'saved file'), loadedSd);
  });
}
