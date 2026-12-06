import {compareProblemSeverity, type ProblemSeverity, type ProjectProblem, type ProjectProblemArea} from '@openisd/design';
import type {AppSettings} from '@openisd/design/engine';
import {settingsProblems} from './plotWindow.js';
import type {PresentationState} from './presentationState.js';

import type {DriverProblemGuidance} from './driverEditorProblems.js';

import type {DriverProblemGuidance} from './driverEditorProblems.js';

export interface ProjectProblemAction extends Pick<ProjectProblem, 'negativeVentLength_m'> {
  /** A needed figure with no stated value. */
  readonly missing?: true;
  /** True when this problem stops the charts being drawn; false when the charts draw anyway. */
  readonly blocksCharts?: boolean;
  /** A value outside the usual range for drivers, not a refused entry. */
  readonly usualRange?: true;
  /** The short one-or-two-line sentence for the dialog's strip. */
  readonly strip?: string;
  readonly subject?: string;
  readonly guidance?: DriverProblemGuidance;
  readonly severity: ProblemSeverity;
  readonly text: string;
  readonly title?: string;
  readonly kind?: ProjectProblem['kind'];
  readonly destinations?: ProjectProblem['destinations'];
  /** The tab the problem's box is on. */
  readonly area?: ProjectProblemArea;
  /** The id of the problem's box, when it has one on a tab of this skin. */
  readonly boxId?: string | null;
  readonly go: () => void;
}

/** The project's problems followed by the settings problems, most severe first; `goToSetting` takes the user to the
 *  setting a settings problem is about. */
export function withSettingsProblems(
  projectEntries: readonly ProjectProblemAction[],
  presentationState: PresentationState,
  settings: AppSettings,
  goToSetting: (issue: ReturnType<typeof settingsProblems>[number]) => void,
): ProjectProblemAction[] {
  return [...projectEntries, ...settingsProblems(presentationState, settings).map(issue => ({
    severity: issue.severity,
    text: issue.message,
    go: () => goToSetting(issue),
  }))].sort(compareProblemSeverity);
}
