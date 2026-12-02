import {TAB_META} from '@openisd/design/chart';
import type {DriverError, DriverPrerequisite, SweepIssue} from '@openisd/design/engine';

/**
 * Project one `SweepIssue` (the engine's `CalculationIssue<Q>`-shaped sweep diagnostic) onto the
 * `DriverError` shape `allIssues`/`GraphPanel-hooks.ts`/`series.ts` already render — converting
 * `sweep()`'s return type (QO142) must not change what a user sees, only how the engine reports
 * it internally. The issue carries its own sentence (S2-11), so a driver issue reads
 * identically whether it reached the user through the driver editor's cell DQ or a chart.
 */
/** Whether `issue` says the chart is drawn from a stand-in value. Entry notes and signal notes are raised the same
 *  way but describe a value the calculation uses as it is. */
export function isStandInIssue(issue: {readonly kind: string; readonly target?: string}): boolean {
  return issue.kind === 'approximate-charts' && issue.target !== 'numeric-entry' && issue.target !== 'eg';
}

export function sweepIssueMessage(issue: SweepIssue): DriverError {
  return {
    // An approximate-charts issue means the chart is drawn from working values, so it warns and does not block.
    level: issue.kind === 'approximate-charts' ? 'warn' : 'error',
    // Every `SweepIssue` variant but one names its field `target`; `OutOfRangeIssue` (D14) names
    // it `field` instead, since a range breach describes ONE entered value, never a computed
    // target several fields feed.
    field: 'field' in issue ? issue.field : issue.target,
    message: issue.text,
    ...(issue.kind === 'required-value' ? {chartFix: issue.chartFix} : {}),
    ...(isStandInIssue(issue) ? {standIn: true} : {}),
  };
}

/**
 * Project one `DriverPrerequisite` — a curve that drew a genuinely correct but UNBOUNDED
 * answer (e.g. maxSPL/maxPower with neither `Pe` nor `Xmax` stated) — onto the same
 * `DriverError` shape, at `warn` rather than `error`: nothing is broken, so nothing should
 * block the chart, but the user should still be told what would give the curve a limit
 * (QO143, 2026-09-15).
 */
export function driverPrerequisiteMessage(prereq: DriverPrerequisite): DriverError {
  const chart = prereq.output === 'maxspl' ? TAB_META.MaxSPL.name : prereq.output === 'maxpwr' ? TAB_META.MaxPwr.name : prereq.output;
  const figures = prereq.missing.map(key => FIGURE_WORDS[key] ?? key).join(' or ');
  const summary = `${chart} has no limit yet.`;
  const chartFix = {summary, desktop: ['Enter', figures, 'in Driver > Edit.'].join(' '), phone: ['Enter', figures, 'in Driver tab > Edit.'].join(' ')};
  return {level: 'warn', field: prereq.output, message: `${summary} ${chartFix.desktop}`, chartFix};
}

/** The missing figures as a person names them. */
const FIGURE_WORDS: Readonly<Record<string, string>> = {
  Pe_W: 'a power rating (Pe)',
  Xmax_m: 'an excursion limit (Xmax)',
};
