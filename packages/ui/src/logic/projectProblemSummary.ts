import type {ProblemSeverity, ProjectProblem, ProjectProblemArea} from '@openisd/design';

export interface ProjectProblemAction extends Pick<ProjectProblem, 'negativeVentLength_m'> {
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
