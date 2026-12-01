import {PROBLEM_SEVERITY_ORDER, type ProblemSeverity, type ProjectProblem} from '@openisd/design';

export interface ProjectProblemAction {
  readonly severity: ProblemSeverity;
  readonly text: string;
  readonly title?: string;
  readonly kind?: ProjectProblem['kind'];
  readonly go: () => void;
}

export const PROBLEM_LABELS = {
  error: ['error', 'errors'],
  caution: ['caution', 'cautions'],
  note: ['note', 'notes'],
} as const;

/** The problems of each severity, most severe first, including empty levels. */
export function projectProblemGroups(problems: readonly ProjectProblemAction[]) {
  return PROBLEM_SEVERITY_ORDER.map(level => ({
    level,
    label: PROBLEM_LABELS[level][1],
    items: problems.filter(problem => problem.severity === level),
  }));
}

export function projectProblemSummary(problems: readonly ProjectProblemAction[]) {
  const counts: Record<ProblemSeverity, number> = {error: 0, caution: 0, note: 0};
  for (const problem of problems) counts[problem.severity]++;
  const present = PROBLEM_SEVERITY_ORDER.filter(level => counts[level] > 0);
  const label = present.map(level => `${counts[level]} ${PROBLEM_LABELS[level][counts[level] === 1 ? 0 : 1]}`).join(' - ');
  return {severity: present[0], label: label || '0 problems'};
}
