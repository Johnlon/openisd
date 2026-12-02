/**
 * What the Driver Editor's own bar says (problem display v2, inside the dialog): one sentence per problem, each
 * with the box it is about. The project screen's bar is behind the dialog, so the sentences are shown here.
 */
import {driverFigureErrors} from '@openisd/design';
import type {OpenISDDriver} from '@openisd/design';
import type {ProjectProblemAction} from './projectProblemSummary.js';

/** One problem in one of the driver's figures: the spec's key and its sentence. */
export interface DriverFigureProblem {
  readonly field: string;
  readonly text: string;
}

/** The id of a driver figure's box in the dialog. */
export const driverEditorBoxId = (field: string): string => `de-in-${field}`;

/**
 * The dialog's errors, first to last: a figure that is not a legal value, then each blank figure the charts need.
 * A figure that has a sentence of its own is not asked for twice; the sentence for a blank names only the boxes a
 * person types into, so the figures that follow from them carry none.
 */
export function driverEditorProblems(invalid: readonly DriverFigureProblem[], blanks: readonly DriverFigureProblem[],
  go: (field: string) => void): ProjectProblemAction[] {
  const stated = new Set(invalid.map(problem => problem.field));
  const all = [...invalid, ...blanks.filter(problem => !stated.has(problem.field))];
  return all.map(problem => ({
    severity: 'error' as const, text: problem.text, boxId: driverEditorBoxId(problem.field), go: () => go(problem.field),
  }));
}

/** What the dialog's bar says about `driver`'s figures: the ones that are not legal values (the project list's sentences), and the blank ones the charts need. */
export function driverEditorFigures(driver: OpenISDDriver): {readonly invalid: readonly DriverFigureProblem[]; readonly blanks: readonly DriverFigureProblem[]} {
  return {invalid: driverFigureErrors(driver), blanks: driver.chartFiguresToEnter()};
}
