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
  /** Whether the charts stop because of this figure. */
  readonly blocksCharts?: boolean;
  /** A value outside the usual range for drivers: kept and drawn, said under "Check this value:" in the full list. */
  readonly usualRange?: true;
  /** The short sentence for a place with one or two lines (the dialog's strip). */
  readonly strip?: string;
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
  /** The whole sentence in pieces: the run-on form, used as the sentence's accessible name. */
  readonly parts: readonly DriverProblemPart[];
  readonly routes: readonly DriverProblemRoute[];
  /** What is wrong, without the way to put it right ("Fs is blank"). */
  readonly opening: string;
  /** Every way to put it right, one per line where there is room: the figure itself first, then each set of figures it follows from. */
  readonly choices: readonly DriverProblemPart[];
}

/** The sentence in a place with room for one line: what is wrong, the figure to enter, and how many other sets would do. */
export function shortProblemParts(guidance: DriverProblemGuidance): readonly DriverProblemPart[] {
  const [first, ...others] = guidance.choices;
  if (first === undefined) return [{text: guidance.opening}];
  const rest = others.length === 0 ? '' : ` or one of ${others.length} other ${others.length === 1 ? 'set' : 'sets'}`;
  return [{text: `${guidance.opening}: enter `}, first, {text: rest}];
}

/** `shortProblemParts` as one string. */
export const shortProblemText = (guidance: DriverProblemGuidance): string => shortProblemParts(guidance).map(part => part.text).join('');

/** The figures every chart is calculated from: a value that is not legal in one of them stops the charts; in any other (BL, Mms, Cms, ...) the charts still draw. */
const CHART_INPUT_FIELDS: ReadonlySet<string> = new Set(['Sd_m2', 'Fs_hz', 'Vas_m3', 'Qes', 'Qms', 'Re_ohm', 'Le_H']);

const routeColors = ['#1a73e8', '#188038', '#a142f4'];

function fieldName(field: string): string {
  if (field === 'no') return 'η0';
  if (field === 'SPLref_dB') return 'calculated reference SPL';
  return NumberField.BY_KEY.get(field)?.label ?? field;
}

function blankFigureGuidance(field: string, opening: string, provenance: ProvenanceMap): DriverProblemGuidance | undefined {
  const inputs = (provenance[field]?.paths ?? [])
    .map(path => path.inputs.filter(input => input !== 'roo_kg_per_m3' && input !== 'c_m_per_s'))
    .filter(fields => fields.length > 0)
    .sort((a, b) => a.length - b.length);
  if (inputs.length === 0) return undefined;
  const parts: DriverProblemPart[] = [{text: `${opening}. Enter ${fieldName(field)}`}];
  const routeTexts: string[] = [];
  const routes = inputs.map((fields, index) => {
    const color = routeColors[Math.min(index, routeColors.length - 1)];
    const names = fields.map(fieldName);
    const text = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
    routeTexts.push(text);
    if (field === 'Sd_m2' && fields.length === 1 && fields[0] === 'Dd_m') {
      parts.push({text: ' (or '}, {text, color}, {text: ')'});
    } else {
      parts.push({text: ', or '}, {text, color});
    }
    return {fields, color};
  });
  parts.push({text: '.'});
  const choices = [{text: fieldName(field)}, ...routes.map((route, index) => ({text: routeTexts[index], color: route.color}))];
  return {parts, routes, opening, choices};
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
  const blocking = (problem: DriverFigureProblem): boolean => problem.blocksCharts !== false;
  const all = [...invalid.filter(blocking), ...blanks.filter(problem => !stated.has(problem.field)), ...invalid.filter(problem => !blocking(problem))];
  return all.map(problem => ({
    severity: 'error' as const, blocksCharts: blocking(problem), usualRange: problem.usualRange, strip: problem.strip, text: problem.text, missing: problem.missing, subject: problem.subject, guidance: problem.guidance, boxId: driverEditorBoxId(problem.field), go: () => go(problem.field),
  }));
}

/** What the dialog's bar says about `driver`'s figures: the ones that are not legal values (the project list's sentences), and the blank ones the charts need. */
export function driverEditorFigures(driver: OpenISDDriver, provenance: ProvenanceMap): {readonly invalid: readonly DriverFigureProblem[]; readonly blanks: readonly DriverFigureProblem[]} {
  const blank = driver.chartFiguresToEnter().filter(({field}) => driver.specs[field].value === null);
  const invalid = driverFigureErrors(driver, 'editor');
  return {
    // A value outside the usual range for drivers is kept and drawn: only an impossible value in a chart figure stops the charts.
    invalid: invalid.map(({outsideUsualRange, ...problem}) => ({...problem, blocksCharts: !outsideUsualRange && CHART_INPUT_FIELDS.has(problem.field),
      ...(outsideUsualRange ? {usualRange: true as const, strip: usualRangeStrip(problem.text)} : {})})),
    blanks: blank.map(({field}) => {
      const subject = missingFigureSubject(field);
      const opening = `${subject} is not set`;
      return {...blankFigureProblem(field, opening, opening, provenance), subject, blocksCharts: true, strip: `${fieldName(field)} is not set`};
    }),
  };
}

/** The strip's short form of a kept, unusual value: "BL is 0.05 Tm, below the usual range for loudspeaker drivers (0.1–50 Tm)." as "BL 0.05 Tm is below the usual range (0.1–50 Tm)". */
function usualRangeStrip(text: string): string {
  const parts = /^(.+?) is ([^,]+), (below|above) the usual range for loudspeaker drivers (\(.+\))\.$/.exec(text);
  if (parts !== null) return `${parts[1]} ${parts[2]} is ${parts[3]} the usual range ${parts[4]}`;
  // "Mms is 10.0 g, not more than the air load on a cone of Sd 500 cm² (12.8 g), so ..." as "Mms 10.0 g is not more than its air load (12.8 g)".
  const air = /^(Mms) is ([^,]+), not more than the air load on a cone of .+? \((.+?)\), so /.exec(text);
  return air === null ? text : `${air[1]} ${air[2]} is not more than its air load (${air[3]})`;
}

function missingFigureSubject(field: string): string {
  switch (field) {
    case 'Fs_hz': return 'resonance (Fs)';
    case 'Vas_m3': return 'equivalent volume (Vas)';
    case 'Re_ohm': return 'coil resistance (Re)';
    case 'Sd_m2': return 'cone area (Sd)';
    default: return NumberField.BY_KEY.get(field)?.label ?? field;
  }
}

export function driverChartProblems(driver: OpenISDDriver, provenance: ProvenanceMap, go: (field: string) => void,
  draftErrors: readonly DriverFigureProblem[]): ProjectProblemAction[] {
  const blanks = driver.chartFiguresToEnter().filter(({field}) => driver.specs[field].value === null);
  // A pending invalid entry replaces the blank prompt on the screen behind the editor.
  const invalid = draftErrors.filter(problem => blanks.some(blank => blank.field === problem.field));
  return driverEditorProblems(invalid, blanks.map(({field, text}) =>
    ({...blankFigureProblem(field, `${fieldName(field)} is blank`, text, provenance), subject: fieldName(field), blocksCharts: true})), go);
}
