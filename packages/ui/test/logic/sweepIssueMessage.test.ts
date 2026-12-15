/**
 * `sweepIssueMessage` — the seam between the engine's structured `SweepIssue`
 * (`CalculationIssue<Q>`-shaped) and the store's `DriverError`-shaped `allIssues` channel that
 * `GraphPanel-hooks.ts`/`series.ts` already render. Converting `sweep()`'s return type to the
 * unified issue shape (QO142) must not change what a user actually sees, so this pins the
 * projected text independently of the wider store wiring covered by `appState-issues.test.ts`.
 */
import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {driverPrerequisiteMessage, isStandInIssue, sweepIssueMessage} from '../../src/logic/sweepIssueMessage.js';
import type {DriverPrerequisite, SweepIssue} from '@openisd/design/engine';
import {createEngine} from '@openisd/design/engine';

const engine = createEngine();

describe('sweepIssueMessage — SweepIssue projected to a DriverError for the existing UI channel', () => {
  it('shows the plain driver-field guidance and keeps the editor field key', () => {
    const issue: SweepIssue = {
      kind: 'required-value',
      field: 'Sd_m2',
      text: 'Type Sd (cone area) if you know it, otherwise enter Dd (cone diameter).',
      chartFix: {
        desktop: 'Enter Sd (or Dd) in Driver > Edit > Parameters.',
        phone: 'Enter Sd (or Dd) in Driver tab > Edit > Parameters.',
        summary: 'The missing driver figure is cone area (Sd).',
      },
    };
    const error = sweepIssueMessage(issue);
    assert.deepEqual(error, {
      level: 'error', field: 'Sd_m2', message: issue.text, chartFix: issue.chartFix,
    });
  });

  it('an inconsistent-inputs issue names every field in the group and the disagreement', () => {
    const issue: SweepIssue = engine.issues.inconsistentInputs('Qts', ['Qts', 'Qes', 'Qms'],
      'Qts = Qes·Qms/(Qes+Qms)', 0.38, 0.50, 0.32);
    const error = sweepIssueMessage(issue);
    assert.equal(error.level, 'error');
    assert.match(error.message, /Qts/);
    assert.match(error.message, /Qes/);
    assert.match(error.message, /Qms/);
    assert.match(error.message, /Qts differs by 24\.0%\. Using Qes and Qms gives/);
  });
});

describe('driverPrerequisiteMessage — DriverPrerequisite projected to a non-blocking DriverError', () => {
  it('says in plain words which chart has no limit and what would give it one, at warn level — not a blocking error (QO143)', () => {
    const prereq: DriverPrerequisite = { output: 'maxspl', missing: ['Pe_W', 'Xmax_m'] };
    const error = driverPrerequisiteMessage(prereq);
    assert.equal(error.level, 'warn');
    assert.equal(error.field, 'maxspl');
    assert.equal(error.message, 'Maximum SPL has no limit yet. Enter a power rating (Pe) or an excursion limit (Xmax) in Driver > Edit.');
    assert.equal(error.chartFix?.phone, 'Enter a power rating (Pe) or an excursion limit (Xmax) in Driver tab > Edit.');
    assert.doesNotMatch(error.message, /maxspl|Pe_W|Xmax_m/);
  });
});

describe('a chart drawn from a stand-in value', () => {
  it('marks a working-value issue as a stand-in, and leaves entry notes, signal notes and refusals unmarked', () => {
    const working = engine.issues.approximateCharts('nDrivers', ['nDrivers'], 'Num. of drivers must be at least 1. Charts are calculated using 1.');
    assert.equal(isStandInIssue(working), true);
    assert.equal(sweepIssueMessage(working).standIn, true);
    assert.equal(sweepIssueMessage(working).level, 'warn');
    for (const target of ['numeric-entry', 'eg'] as const) {
      const note = engine.issues.approximateCharts(target, [target], 'A note about a value the calculation uses as it is.');
      assert.equal(isStandInIssue(note), false);
    }
    assert.equal(isStandInIssue({kind: 'result-refused', target: 'filterOrder'}), false);
  });
});
