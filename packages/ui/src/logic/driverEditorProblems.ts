import {driverFigureErrors} from '@openisd/design';
import {NumberField} from '@openisd/design/fields';
import type {OpenISDDriver} from '@openisd/design';
import type {ProvenanceMap} from './provenance.js';
import type {ProjectProblemAction} from './projectProblemSummary.js';

/** One problem in one of the driver's figures: the spec's key and its sentence. */
export interface DriverFigureProblem {
  readonly field: string;
  readonly text: string;
  readonly missing?: true;
  readonly subject?: string;
  readonly guidance?: DriverProblemGuidance;
}

interface DriverProblemPart {
  readonly text: string;
  readonly color?: string;
}

interface DriverProblemRoute {
  readonly fields: readonly string[];
  readonly color: string;
}

export interface DriverProblemGuidance {
  readonly parts: readonly DriverProblemPart[];
  readonly routes: readonly DriverProblemRoute[];
}

const routeColors = ['#1a73e8', '#188038', '#a142f4'];

function fieldName(field: string): string {
  if (field === 'no') return 'η0';
  if (field === 'SPLref_dB') return 'calculated reference SPL';
  return NumberField.named(field)?.label ?? field;
}

function blankFigureGuidance(field: string, opening: string, provenance: ProvenanceMap): DriverProblemGuidance | undefined {
  const inputs = (provenance[field]?.paths ?? [])
    .map(path => path.inputs.filter(input => input !== 'roo_kg_per_m3' && input !== 'c_m_per_s'))
    .filter(fields => fields.length > 0)
    .sort((a, b) => a.length - b.length);
  if (inputs.length === 0) return undefined;
  const parts: DriverProblemPart[] = [{text: `${opening}. Enter ${fieldName(field)}`}];
  const routes = inputs.map((fields, index) => {
    const color = routeColors[Math.min(index, routeColors.length - 1)];
    const names = fields.map(fieldName);
    const text = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    if (field === 'Sd_m2' && fields.length === 1 && fields[0] === 'Dd_m') {
      parts.push({text: ' (or '}, {text, color}, {text: ')'});
    } else {
      parts.push({text: ', or '}, {text, color});
    }
    return {fields, color};
  });
  parts.push({text: '.'});
  return {parts, routes};
}

function blankFigureProblem(field: string, opening: string, fallback: string, provenance: ProvenanceMap): DriverFigureProblem {
  const guidance = blankFigureGuidance(field, opening, provenance);
  if (guidance === undefined) return {field, missing: true, text: fallback};
  return {field, missing: true, text: guidance.parts.map(part => part.text).join(''), guidance};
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
    severity: 'error' as const, text: problem.text, missing: problem.missing, subject: problem.subject, guidance: problem.guidance, boxId: driverEditorBoxId(problem.field), go: () => go(problem.field),
  }));
}

/** What the dialog's bar says about `driver`'s figures: the ones that are not legal values (the project list's sentences), and the blank ones the charts need. */
export function driverEditorFigures(driver: OpenISDDriver, provenance: ProvenanceMap): {readonly invalid: readonly DriverFigureProblem[]; readonly blanks: readonly DriverFigureProblem[]} {
  const blank = driver.chartFiguresToEnter().filter(({field}) => driver.specs[field].value === null);
  const invalid = driverFigureErrors(driver, 'editor');
  return {
    invalid,
    blanks: blank.map(({field}) => {
      const subject = missingFigureSubject(field);
      const opening = `${subject} is not set`;
      return {...blankFigureProblem(field, opening, opening, provenance), subject};
    }),
  };
}

function missingFigureSubject(field: string): string {
  switch (field) {
    case 'Fs_hz': return 'resonance (Fs)';
    case 'Vas_m3': return 'equivalent volume (Vas)';
    case 'Re_ohm': return 'coil resistance (Re)';
    case 'Sd_m2': return 'cone area (Sd)';
    default: return NumberField.named(field)?.label ?? field;
  }
}

export function driverChartProblems(driver: OpenISDDriver, provenance: ProvenanceMap, go: (field: string) => void,
  draftErrors: readonly DriverFigureProblem[]): ProjectProblemAction[] {
  const blanks = driver.chartFiguresToEnter().filter(({field}) => driver.specs[field].value === null);
  // A pending invalid entry replaces the blank prompt on the screen behind the editor.
  const invalid = draftErrors.filter(problem => blanks.some(blank => blank.field === problem.field));
  return driverEditorProblems(invalid, blanks.map(({field, text}) =>
    blankFigureProblem(field, `${fieldName(field)} is blank`, text, provenance)), go);
}
