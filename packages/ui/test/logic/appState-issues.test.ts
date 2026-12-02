/**
 * The store is the single enforced engine→UI seam (ESLint forbids components importing
 * `sweep`/`maxCurves` directly), so it is where the engine's hardening layers have to be
 * unioned into one issue list. These pin the WIRING — that `allIssues` actually carries
 * each layer — not the classification rules themselves, which are covered engine-side by
 * `packages/design/test/engine/classify-finite.test.ts` and `driver-preconditions.test.ts`.
 *
 * Without this, a layer can be implemented, tested, and still reach no one: the store is
 * the only place the three sources are joined.
 *
 * A new project opens UNSIZED — `prototypeBox()` states no volume, tuning or vent geometry,
 * because nothing has chosen them (TODO(box-wizard) there). So a test that needs a design
 * which raises no precondition issue SIZES THE BOX ITSELF, inline, and says what it set.
 */
import {describe, it, vi, beforeEach} from 'vitest';
import assert from 'node:assert/strict';
import {createAppStateFixture} from '../fixtures/appStateFixture.js';
import type {AppState} from '../../src/logic/appState.js';

let appState: AppState;

beforeEach(() => {
  const fixture = createAppStateFixture();
  appState = fixture.appState;
});

/** `sweepErrors`'s re-sweep is throttled (`scheduleSweep`, `SWEEP_MS` — docs/design/
 *  REACTIVITY.md): a burst of synchronous `.set()`/`.clear()` calls lands well inside one
 *  throttle window, so a test that needs `appState.allIssues` to reflect them must wait for the sweep
 *  to land — exactly as a real user's edits, spread over multiple frames, naturally would.
 *  Reading `appState.allIssues.value` synchronously right after a change proves nothing either way: a
 *  test that never waits can pass whether or not the channel ever actually recomputed.
 *
 *  Waits for the state the test needs, never a fixed sleep: `landed` says what the issue list
 *  or the curves look like once the sweep for the last edit is in. */
async function awaitSweep(landed: () => boolean, what: string): Promise<void> {
  await vi.waitFor(() => assert.ok(landed(), `the sweep has not landed: ${what}`), {timeout: 30_000});
}

const noErrors = (): boolean => !appState.allIssues.value.some(e => e.level === 'error');
const hasIssue = (field: string): boolean => appState.allIssues.value.some(e => e.field === field);

describe('the store unions every hardening layer into one issue list', () => {
  it('a fully specified design is clean — no layer reports a false positive', async () => {
    appState.newProject();
    appState.requireFocusedProject().box.boxType.set('vented');
    appState.requireFocusedProject().driver.specs.Fs_hz.set(37);
    appState.requireFocusedProject().driver.specs.Qts.set(0.378);
    appState.requireFocusedProject().driver.specs.Qes.set(0.40);
    appState.requireFocusedProject().driver.specs.Qms.set(7.0);
    appState.requireFocusedProject().driver.specs.Vas_m3.set(0.0300);
    appState.requireFocusedProject().driver.specs.Sd_m2.set(0.0133);
    appState.requireFocusedProject().driver.specs.Re_ohm.set(5.6);
    appState.requireFocusedProject().driver.specs.Le_H.set(0.70e-3);
    appState.requireFocusedProject().driver.specs.Xmax_m.set(0.0050);
    appState.requireFocusedProject().driver.specs.Pe_W.set(60);
    appState.requireFocusedProject().driver.specs.Znom_ohm.set(8);
    appState.requireFocusedProject().box.vented.volume_m3.set(0.030);
    appState.requireFocusedProject().box.vented.tuning_goal_hz.set(37);
    appState.requireFocusedProject().box.vented.vent.diameter_m.set(0.102);
    await awaitSweep(() => noErrors() && appState.curvesData.value !== null, 'a valid design has curves and no error');

    // Proves this reflects a genuinely fresh, successful sweep — not a vacuously-empty
    // channel that was never recomputed at all (an empty array passes either way).
    assert.ok(appState.curvesData.value, 'a valid design must have actually produced curves');
    assert.deepEqual(appState.allIssues.value.filter(e => e.level === 'error'), [],
      'a complete driver must derive without a blocking error');
    assert.deepEqual(appState.paramIssues.value, [], 'a sized box must raise no parameter issue');
  });

  it('a zero box volume surfaces a Vb error through appState.allIssues, naming the field', () => {
    appState.newProject();
    // A new project opens SEALED, and these tests configure a vented box — the vent fields
    // below are dormant until the box type names them.
    appState.requireFocusedProject().box.boxType.set('vented');
    appState.requireFocusedProject().box.vented.vent.diameter_m.set(0.102);
    appState.requireFocusedProject().box.vented.volume_m3.set(0);

    const vb = appState.allIssues.value.find(e => e.field === 'Vb' && e.level === 'error');
    assert.ok(vb, `appState.allIssues must carry the Vb error; got: ${appState.allIssues.value.map(e => e.field).join(', ')}`);
    assert.match(vb.message, /^Box volume is 0 L\. It must be greater than 0\. Change it to a number above 0\.$/, 'the message must state the requirement');
    assert.equal(
      appState.allIssues.value.some(e => e.field === 'sweep' && e.level === 'error'),
      false,
      'the downstream no-values consequence must not hide the Vb cause',
    );
  });

  it('the box-parameter layer is reachable independently as paramIssues', () => {
    appState.newProject();
    // A new project opens SEALED, and these tests configure a vented box — the vent fields
    // below are dormant until the box type names them.
    appState.requireFocusedProject().box.boxType.set('vented');
    appState.requireFocusedProject().box.vented.vent.diameter_m.set(0.102);
    appState.requireFocusedProject().box.vented.volume_m3.set(0);

    assert.deepEqual(appState.paramIssues.value.map(e => e.field), ['Vb'],
      'paramIssues is the precondition layer on its own, for a panel that wants only it');
  });

  it('an unsized new project reports BOTH preconditions — Vb and the vent area', () => {
    appState.newProject();
    // A new project opens SEALED, and these tests configure a vented box — the vent fields
    // below are dormant until the box type names them.
    appState.requireFocusedProject().box.boxType.set('vented');
    appState.requireFocusedProject().box.vented.volume_m3.set(0);
    appState.requireFocusedProject().box.vented.vent.diameter_m.set(0);

    assert.deepEqual(appState.paramIssues.value.map(e => e.field).sort(), ['Sp', 'Vb'],
      'nothing has sized the box, and the channel says so rather than assuming a size');
  });

  it('clearing the bad value clears the issue — the channel is live, not latched', () => {
    appState.newProject();
    // A new project opens SEALED, and these tests configure a vented box — the vent fields
    // below are dormant until the box type names them.
    appState.requireFocusedProject().box.boxType.set('vented');
    appState.requireFocusedProject().box.vented.vent.diameter_m.set(0.102);
    appState.requireFocusedProject().box.vented.volume_m3.set(0);
    assert.ok(appState.paramIssues.value.length > 0, 'precondition of this test');

    appState.requireFocusedProject().box.vented.volume_m3.set(0.030);
    assert.deepEqual(appState.paramIssues.value, [], 'fixing the input must retract the issue');
  });

  it('carries one sweep circuit failure per missing driver value, not one combined message', async () => {
    // QO144 (2026-09-15): the sweep no longer combines every missing circuit field into one
    // message with a cross-field substitution suggestion — each missing field is its own issue,
    // naming exactly that field, so the user knows precisely what to state.
    //
    // Proven as a LIVE TRANSITION (valid → broken), not by clearing fields on a brand-new blank
    // project: a blank project already has every circuit field missing before any `.clear()`
    // call runs, so asserting on the post-clear state alone cannot tell a genuinely reactive
    // channel apart from one that never recomputed at all — both would show the same
    // "everything missing" result. Starting from a project already proven clean makes the
    // failure this test asserts on only reachable if the sweep actually re-ran.
    appState.newProject();
    appState.requireFocusedProject().box.boxType.set('sealed');
    const driver = appState.requireFocusedProject().driver.specs;
    driver.Fs_hz.set(37);
    driver.Re_ohm.set(5.6);
    driver.Qts.set(0.378);
    driver.Qes.set(0.40);
    driver.Qms.set(7.0);
    driver.Vas_m3.set(0.0300);
    driver.Sd_m2.set(0.0133);
    appState.requireFocusedProject().box.sealed.volume_m3.set(0.030);
    await awaitSweep(noErrors, 'the valid circuit reports no error');
    assert.deepEqual(appState.allIssues.value.filter(e => e.level === 'error'), [],
      'precondition: the circuit must be genuinely valid before this test breaks it');

    driver.Fs_hz.clear();
    driver.Re_ohm.clear();
    driver.Qts.clear();
    driver.Qes.clear();
    driver.Qms.clear();
    driver.Vas_m3.clear();
    driver.Sd_m2.clear();
    await awaitSweep(() => hasIssue('Mms_kg'), 'the broken circuit reports its missing fields');

    const plain: readonly (readonly [string, RegExp])[] = [
      ['Sd_m2', /Sd \(cone area\)/], ['Re_ohm', /Re \(coil resistance\)/], ['BL_Tm', /BL \(force factor\)/],
      ['Cms_m_per_N', /Cms \(compliance\)/], ['Mms_kg', /Mms \(moving mass\)/], ['Rms_kg_per_s', /Rms \(mechanical resistance\)/],
    ];
    for (const [field, words] of plain) {
      const failure = appState.allIssues.value.find(issue => issue.field === field);
      assert.ok(failure, `the sweep failure for ${field} must reach appState.allIssues; got: ${appState.allIssues.value.map(e => e.field).join(', ')}`);
      assert.match(failure.message, words);
    }
  });

  it('a driver with neither Pe nor Xmax reports maxSPL/maxPower as unbounded advisories, '
   + 'never as blocking errors (QO143)', async () => {
    appState.newProject();
    appState.requireFocusedProject().box.boxType.set('vented');
    appState.requireFocusedProject().driver.specs.Fs_hz.set(37);
    appState.requireFocusedProject().driver.specs.Qts.set(0.378);
    appState.requireFocusedProject().driver.specs.Qes.set(0.40);
    appState.requireFocusedProject().driver.specs.Qms.set(7.0);
    appState.requireFocusedProject().driver.specs.Vas_m3.set(0.0300);
    appState.requireFocusedProject().driver.specs.Sd_m2.set(0.0133);
    appState.requireFocusedProject().driver.specs.Re_ohm.set(5.6);
    appState.requireFocusedProject().driver.specs.Le_H.set(0.70e-3);
    appState.requireFocusedProject().driver.specs.Znom_ohm.set(8);
    // Pe_W and Xmax_m deliberately left unstated.
    appState.requireFocusedProject().box.vented.volume_m3.set(0.030);
    appState.requireFocusedProject().box.vented.tuning_goal_hz.set(37);
    appState.requireFocusedProject().box.vented.vent.diameter_m.set(0.102);

    await awaitSweep(() => hasIssue('maxspl'), 'the unbounded max-SPL advisory is reported');

    assert.deepEqual(appState.allIssues.value.filter(e => e.level === 'error'), [],
      'unbounded is a valid answer, not a blocking error');
    const maxsplWarn = appState.allIssues.value.find(e => e.field === 'maxspl' && e.level === 'warn');
    const maxpwrWarn = appState.allIssues.value.find(e => e.field === 'maxpwr' && e.level === 'warn');
    assert.ok(maxsplWarn, 'maxspl must carry an unbounded advisory');
    assert.ok(maxpwrWarn, 'maxpwr must carry an unbounded advisory');
    assert.match(maxsplWarn.message, /^Maximum SPL has no limit yet\. Enter a power rating \(Pe\) or an excursion limit \(Xmax\)/);
    assert.doesNotMatch(maxsplWarn.message, /Pe_W|Xmax_m/);
  });

it('an unsized vent port surfaces a tuning_goal_hz/length_m error through appState.allIssues, '
   + 'not the generic no-values postcondition (T1)', async () => {
    appState.newProject();
    appState.requireFocusedProject().box.boxType.set('vented');
    const driver = appState.requireFocusedProject().driver.specs;
    driver.Fs_hz.set(37);
    driver.Qts.set(0.378);
    driver.Qes.set(0.40);
    driver.Qms.set(7.0);
    driver.Vas_m3.set(0.0300);
    driver.Sd_m2.set(0.0133);
    driver.Re_ohm.set(5.6);
    driver.Le_H.set(0.70e-3);
    driver.Xmax_m.set(0.0050);
    driver.Pe_W.set(60);
    driver.Znom_ohm.set(8);
    // Sized box, but NEITHER tuning nor port length ever stated — the no-target sweep
    // state T1 adds a specific error for, instead of the generic no-values consequence.
    appState.requireFocusedProject().box.vented.volume_m3.set(0.030);
    appState.requireFocusedProject().box.vented.vent.diameter_m.set(0.102);
    await awaitSweep(() => hasIssue('tuning_goal_hz') || hasIssue('length_m'), 'the unsized vent is reported');

    const vent = appState.allIssues.value.find(e => e.field === 'tuning_goal_hz' || e.field === 'length_m');
    assert.ok(vent, `the unsized vent must surface through appState.allIssues; got: ${appState.allIssues.value.map(e => e.field).join(', ')}`);
    assert.equal(vent.level, 'error');
    assert.match(vent.message, /can't be calculated yet\. Enter /);
    assert.equal(appState.allIssues.value.some(e => e.field === 'sweep' && e.level === 'error'), false,
      'the generic downstream no-values consequence must not be the one reporting the cause');

    // The live recovery half of the transition: stating a tuning must clear the guard
    // and put curves back.
    appState.requireFocusedProject().box.vented.tuning_goal_hz.set(37);
    await awaitSweep(() => noErrors() && appState.curvesData.value !== null, 'the stated tuning clears the guard and curves return');
    assert.deepEqual(appState.allIssues.value.filter(e => e.level === 'error'), [],
      'stating a tuning must clear the vent sweep guard');
    assert.ok(appState.curvesData.value, 'stating a tuning must yield a sweep again');
  });

  it('a vent sweep issue reads the identical sentence the cell itself carries as DQ (S2-11)', async () => {
    appState.newProject();
    appState.requireFocusedProject().box.boxType.set('vented');
    appState.requireFocusedProject().box.vented.volume_m3.set(0.030);
    appState.requireFocusedProject().box.vented.vent.diameter_m.set(0.102);
    // A stated but non-physical tuning — a genuine per-field vent issue (not the "nothing
    // chosen yet" sweep-only guard `#ventSweepIssues` adds on top of an empty cascade result),
    // so the SAME issue instance reaches both the sweep channel and the cell's own DQ.
    appState.requireFocusedProject().box.vented.tuning_goal_hz.set(0);
    await awaitSweep(() => appState.allIssues.value.some(e => e.field === 'tuning_goal_hz' && e.level === 'warn'),
      'the non-physical tuning is reported');

    const tuningCell = appState.requireFocusedProject().box.vented.tuning_goal_hz;
    assert.ok(tuningCell.dq.length > 0, 'precondition: the cell must actually carry a DQ');
    const swept = appState.allIssues.value.find(e => e.field === 'tuning_goal_hz' && e.level === 'warn');
    assert.ok(swept, `appState.allIssues must carry the tuning_goal_hz warning; got: ${appState.allIssues.value.map(e => e.field).join(', ')}`);
    // The cell may carry further marks of its own (a plausibility mark is appended after the
    // solver's); the sweep channel's sentence must be one of them, verbatim.
    const tuningCellMessages = tuningCell.dq.map(issue => issue.text);
    assert.ok(tuningCellMessages.includes(swept.message),
      `the sweep channel message must be one of the vent cell's own DQ sentences; cell has: ${tuningCellMessages.join(' | ')}`);
  });

  it('a new bandpass6 project simulates, with both chamber volumes stated', async () => {
    appState.newProject();
    appState.requireFocusedProject().box.boxType.set('bandpass6');
    await awaitSweep(() => hasIssue('Sd_m2'), 'the sweep for the blank driver has run');

    assert.equal(appState.allIssues.value.find(e => /not yet implemented/i.test(e.message)), undefined,
      `bandpass6 is simulatable; got: ${appState.allIssues.value.map(e => e.message).join(', ')}`);
    const fields = appState.allIssues.value.filter(e => e.level === 'error').map(e => e.field);
    assert.ok(!fields.includes('Vb') && !fields.includes('Vf'),
      `a new project states both chamber volumes, so neither is named; got: ${fields.join(', ')}`);
  });

  it('a new abc project simulates, with both chamber volumes stated', async () => {
    appState.newProject();
    appState.requireFocusedProject().box.boxType.set('abc');
    await awaitSweep(() => hasIssue('Sd_m2'), 'the sweep for the blank driver has run');

    assert.equal(appState.allIssues.value.find(e => /not yet implemented/i.test(e.message)), undefined,
      `abc is simulatable; got: ${appState.allIssues.value.map(e => e.message).join(', ')}`);
    const fields = appState.allIssues.value.filter(e => e.level === 'error').map(e => e.field);
    assert.ok(!fields.includes('Vb') && !fields.includes('Vf'),
      `a new project states both chamber volumes, so neither is named; got: ${fields.join(', ')}`);
  });
});
