import type {DqIssue, OutOfRangeIssue, FilterEngine, IssueEngine, PrEngine} from '../../engine/index.js';
import type {OpenISDProject} from './openISDProject.js';
import type {TuningField, VentPort} from '../box/box.js';
import type {OpenISDDriver} from '../driver/openISDDriver.js';
import {NumberEditor, NumberField} from '../../fields/field.js';
import {entryRefusal, negativeVentLengthText} from '../../fields/entryRefusal.js';
import {relativeGap} from '../../fields/disagreementText.js';

export type ProjectProblemArea = 'driver' | 'box' | 'enclosure' | 'signal' | 'advanced' | 'filters';
export interface ProjectProblemDestination { readonly area: ProjectProblemArea; readonly field: string }
export type ProblemSeverity = 'error' | 'caution' | 'note';
type ProjectProblemKind = DqIssue['kind'] | 'numeric-entry' | 'driver-identity' | 'negative-port-length'
  | 'radiator-count' | 'radiator-excursion' | 'excursion-convention' | 'filter';

export interface ProjectProblem {
  readonly kind: ProjectProblemKind;
  readonly severity: ProblemSeverity;
  readonly text: string;
  readonly title?: string;
  readonly negativeVentLength_m?: number;
  readonly destinations: ProjectProblemDestination[];
}

export const LARGE_MISMATCH_THRESHOLD = 0.25;

export const PROBLEM_SEVERITY_ORDER = ['error', 'caution', 'note'] as const;

export function dqProblemSeverity(issue: DqIssue): ProblemSeverity {
  switch (issue.kind) {
    case 'inconsistent-inputs':
      return relativeGap(issue.expected, issue.actual) >= LARGE_MISMATCH_THRESHOLD ? 'caution' : 'note';
    case 'out-of-range':
      return 'field' in issue ? 'error' : 'caution';
    case 'invalid-value':
    case 'negative-value':
    case 'non-physical':
    case 'target-unreachable':
    case 'required-value':
      return 'error';
    case 'outside-normal-band':
    case 'approximate-charts':
    case 'wiring-not-stated':
    case 'multi-coil-without-numvc':
      return 'caution';
    case 'result-refused':
      return 'cause' in issue ? 'error' : 'note';
    case 'missing-dependencies':
    case 'wiring-inferred':
      return 'note';
  }
}

export function compareProblemSeverity(a: {severity: ProblemSeverity}, b: {severity: ProblemSeverity}): number {
  return PROBLEM_SEVERITY_ORDER.indexOf(a.severity) - PROBLEM_SEVERITY_ORDER.indexOf(b.severity);
}

function isIssue(value: unknown): value is DqIssue {
  return typeof value === 'object' && value !== null && 'kind' in value && typeof value.kind === 'string'
    && 'text' in value && typeof value.text === 'string';
}

type NumericCell = {readonly value: number | null; readonly entered?: boolean};

function isNumericCell(cell: unknown): cell is NumericCell {
  return typeof cell === 'object' && cell !== null && 'value' in cell
    && (cell.value === null || typeof cell.value === 'number');
}

function portTuningField(name: VentPort['name']): NumberField {
  return name === 'Rear' ? NumberField.BOX_FRC_HZ : name === 'Front' ? NumberField.BOX_FFC_HZ : NumberField.BOX_FB_HZ;
}

function isEnteredNonpositiveTuning(tuning: TuningField | null): tuning is TuningField & {readonly value: number} {
  return tuning !== null && tuning.entered && tuning.value !== null && tuning.value <= 0;
}

function isNonpositiveTuningIssue(issue: DqIssue): boolean {
  return issue.kind === 'non-physical' || (issue.kind === 'inconsistent-inputs' && issue.target === 'tuning_goal_hz');
}

/** The problem a numeric box's value raises on its own band, or null: the sentence and whether it stops the charts. */
function numericEntryProblem(area: ProjectProblemArea, key: string, field: NumberField, cell: NumericCell | null, calculation = ''): ProjectProblem | null {
  if (cell === null || cell.value === null || cell.entered === false) return null;
  const {value} = cell;
  const text = entryRefusal({
    label: field.fullLabel, unit: field.unitLabel(), floor: field.floor, ...field.limits,
    minimumReason: field.minimumReason, show: v => field.format(v),
  }, {kind: 'number', si: value});
  const order = field.spin.kind === 'integer' && !Number.isInteger(value)
    ? `${field.fullLabel} must be a whole number.` : '';
  const expected = field.plausible;
  const outsideNormalBand = value < expected.min || value > expected.max
    ? `The usual range is ${field.format(expected.min)} to ${field.format(expected.max)} ${field.unitLabel()}.` : '';
  // A count is picked from a list: out of range it says the least it can be and to pick again, like the driver count.
  const countText = field.editor === NumberEditor.CountSelect && (text !== '' || order !== '')
    ? `It must be at least ${field.limits.min}. Pick ${field.limits.min} or more.` : '';
  const reason = countText || text || order || outsideNormalBand;
  if (reason === '') return null;
  return {
    kind: 'numeric-entry',
    severity: text || order ? 'error' : 'caution',
    text: `${field.fullLabel} is ${`${field.toDisplay(value)} ${field.unitLabel()}`.trim()}. ${reason}${calculation}`,
    destinations: [{area, field: key}],
  };
}

/** The editable values whose numeric bands also need checking at the project boundary. */
export function numericProjectProblems(project: OpenISDProject): ProjectProblem[] {
  const problems: ProjectProblem[] = [];
  function check(area: ProjectProblemArea, key: string, field: NumberField, cell: NumericCell | null, calculation = ''): void {
    const problem = numericEntryProblem(area, key, field, cell, calculation);
    if (problem !== null) problems.push(problem);
  }

  const box = project.box;
  const type = box.boxType.value;
  check('box', 'volume', NumberField.BOX_VB_L, box.volumeOf(type));
  check('box', 'frontVolume', NumberField.BOX_VF_L, box.frontVolumeOf(type));
  if (type === 'sealed') {
    check('box', 'resonance', NumberField.BOX_FSC_HZ, box.sealed.resonance_hz);
    check('box', 'qtc', NumberField.BOX_QTC_VALUE, box.sealed.q_tc);
  }
  const ports = box.ventPortsOf(type);
  for (const port of ports) {
    const vent = port.vent;
    const name = port.name;
    check('enclosure', `${name}.tuning`, portTuningField(name), port.tuning_goal_hz);
    check('enclosure', `${name}.count`, NumberField.VENT_COUNT, vent.count);
    check('enclosure', `${name}.length_m`, NumberField.VENT_L_CM, vent.length_m);
    const area = vent.area_m2.value;
    const areaField = NumberField.VENT_CROSSAREA_M2;
    const areaNote = area !== null && area > 0 && Number.isFinite(area)
      ? ` The charts use a vent area of ${areaField.format(area)} ${areaField.unitLabel()}.` : '';
    if (vent.shape.value === 'round') {
      check('enclosure', `${name}.diameter_m`, NumberField.VENT_D_CM, vent.diameter_m, areaNote);
    } else {
      check('enclosure', `${name}.width_m`, NumberField.VENT_W_CM, vent.width_m, areaNote);
      check('enclosure', `${name}.height_m`, NumberField.VENT_H_CM, vent.height_m, areaNote);
    }
  }
  if (ports.length > 0) check('enclosure', 'velocityLimit', NumberField.VENT_PORTVELOCITYLIMIT_M_PER_S, project.portVelocityLimit_m_per_s);
  for (const group of box.lossGroupsOf(type)) {
    check('box', `losses.${group.chamber}.Ql`, NumberField.LOSS_QL, group.Ql);
    check('box', `losses.${group.chamber}.Qa`, NumberField.LOSS_QA, group.Qa);
    check('box', `losses.${group.chamber}.Qp`, NumberField.LOSS_QP, group.Qp);
    if (group.chamber !== 'front') check('box', `losses.${group.chamber}.Qicl`, NumberField.LOSS_QICL, group.Qicl);
  }
  if (type === 'box-passive-radiator') {
    const pr = box.passiveRadiator;
    check('enclosure', 'tuning', NumberField.PR_FP_HZ, pr.tuning_goal_hz);
    check('enclosure', 'addedMass', NumberField.PR_MADD_G, pr.addedMass_kg);
    check('enclosure', 'count', NumberField.PR_NUM, pr.count);
    for (const [key, cell] of Object.entries(pr.radiator.spec)) {
      const field = NumberField.named(key);
      if (field !== undefined && isNumericCell(cell)) check('enclosure', `radiator.${key}`, field, cell);
    }
  }
  for (const [key, cell] of Object.entries(project.driver.specs)) {
    const field = NumberField.named(key);
    if (key === 'c_m_per_s' || key === 'roo_kg_per_m3') continue;
    if (field !== undefined && isNumericCell(cell)) check('driver', key, field, cell);
  }
  check('driver', 'project.nDrivers', NumberField.DRIVER_NDRIVERS, project.nDrivers);
  const addedMass = NumberField.DRIVER_ADDEDMASS_G;
  check('driver', 'project.addedMass', addedMass, project.driverAddedMass_kg,
    project.driverAddedMass_kg.value < 0 ? ` The charts use 0 ${addedMass.unitLabel()} added mass.` : '');
  check('driver', 'project.vcTempRise', NumberField.DRIVER_VCTEMPRISE_K, project.vcTempRise_K);
  check('signal', 'resistance', NumberField.SIGNAL_RS_OHM, project.Rs_ohm);
  check('advanced', 'temperature', NumberField.ADV_TEMP_K, project.envTempK);
  check('advanced', 'humidity', NumberField.ADV_HUMIDITY_PCT, project.envHumidityPct);
  check('advanced', 'pressure', NumberField.ADV_PRESSURE_KPA, project.envPressurePa);
  check('advanced', 'soundSpeed', NumberField.ADV_SOUNDVELOCITY_M_PER_S, project.envC_m_per_s);
  check('advanced', 'airDensity', NumberField.ADV_AIRDENSITY_KG_PER_M3, project.envRoo_kg_per_m3);
  return problems;
}

/** A value past its physical limit, worded like the other bad-value rows: label, value and unit, then the limit with its unit. */
function physicalLimitSentence(issue: OutOfRangeIssue, field: NumberField): string {
  const show = (si: number): string => `${field.toDisplay(si)} ${field.unitLabel()}`.trim();
  return `${field.fullLabel} is ${show(issue.value)}. It is ${issue.side} the physical limit ${show(issue.limit)}.`;
}

/** Collects the problems that cells' data-quality issues raise: one problem per issue, the issue shared by several boxes listing each as a destination. */
function problemCollector(): {problems: ProjectProblem[]; add: (issue: DqIssue, area: ProjectProblemArea, field: string) => void;
  cell: (value: unknown, area: ProjectProblemArea, field: string) => void} {
  const problems: ProjectProblem[] = [];
  const shared = new Map<DqIssue, ProjectProblem>();
  const add = (issue: DqIssue, area: ProjectProblemArea, field: string): void => {
    const destination = {area, field};
    // A box with a bad-value sentence of its own (label, value, unit, what to do) lists its out-of-range value once.
    const sameBox = (p: ProjectProblem): boolean => p.destinations.length === 1 && p.destinations[0]!.area === area && p.destinations[0]!.field === field;
    const badValue = (kind: ProjectProblemKind): boolean => kind === 'invalid-value' || kind === 'negative-value';
    if (issue.kind === 'out-of-range' && 'field' in issue && problems.some(p => badValue(p.kind) && sameBox(p))) return;
    if (badValue(issue.kind)) {
      const duplicate = problems.findIndex(p => p.kind === 'out-of-range' && p.severity === 'error' && sameBox(p));
      if (duplicate >= 0) problems.splice(duplicate, 1);
    }
    const existing = shared.get(issue);
    if (existing) {
      if (!existing.destinations.some(d => d.area === area && d.field === field)) {
        if ('target' in issue && issue.target === field.split('.').at(-1)) existing.destinations.unshift(destination);
        else existing.destinations.push(destination);
      }
    } else {
      const key = field.split('.').at(-1) ?? field;
      const label = NumberField.named(key)?.fullLabel;
      const subject = area === 'driver' ? 'Driver' : field.startsWith('radiator.') ? 'Passive radiator' : null;
      // A bad-value sentence already names its field: no prefix in front of it.
      const namesItself = issue.kind === 'invalid-value' || issue.kind === 'negative-value'
        || (issue.kind === 'out-of-range' && label !== undefined && issue.text.startsWith(`${label} is `));
      const text = namesItself ? issue.text : issue.kind === 'out-of-range' && 'field' in issue && NumberField.named(issue.field) !== undefined
        ? physicalLimitSentence(issue, NumberField.named(issue.field)!)
        : [subject, label, issue.text].filter(Boolean).join(': ');
      const title = issue.kind === 'inconsistent-inputs'
        ? `${NumberField.named(issue.target)?.label ?? issue.target} differs by ${issue.gap}`
        : undefined;
      const problem = {kind: issue.kind, severity: dqProblemSeverity(issue), text, title, destinations: [destination]};
      shared.set(issue, problem);
      problems.push(problem);
    }
  };
  const cell = (value: unknown, area: ProjectProblemArea, field: string): void => {
    if (typeof value !== 'object' || value === null || !('dq' in value) || !Array.isArray(value.dq)) return;
    for (const issue of value.dq) {
      if (isIssue(issue) && issue.kind !== 'approximate-charts') add(issue, area, field);
    }
  };
  return {problems, add, cell};
}

/** Keep one error for an invalid value, negative port length or air range, and keep shared notes alongside it. */
function mergeNumericProblem(problems: ProjectProblem[], problem: ProjectProblem): void {
  const destination = problem.destinations[0]!;
  const sameField = (d: ProjectProblemDestination): boolean => d.area === destination.area && d.field === destination.field;
  if (problem.severity === 'error' && problems.some(p => {
    if (p.severity !== 'error' || !sameField(p.destinations[0]!)) return false;
    // A negative length can also prevent the tuning from being calculated. The length is its primary field.
    return p.kind === 'negative-port-length' || (p.destinations.length === 1
      && (p.kind === 'invalid-value' || (destination.area === 'advanced' && p.kind === 'out-of-range')));
  })) return;
  // The same out-of-range value reported by the box's own check: this sentence replaces that row, so the value is listed once.
  const reported = problems.findIndex(p => p.destinations.length === 1 && sameField(p.destinations[0]!)
    && ((p.kind === 'out-of-range' && p.severity === 'error') || p.kind === 'radiator-count'));
  if (problem.severity === 'error' && reported >= 0) { problems[reported] = problem; return; }
  const covering = problems.findIndex(p => p.destinations.some(sameField)
    && !(p.kind === 'inconsistent-inputs' && p.destinations.length > 1 && / differs by /.test(p.text)));
  if (covering < 0) problems.push(problem);
  // Keep the temperature range beside a shared air note.
  else if (problem.kind === 'numeric-entry' && destination.area === 'advanced' && destination.field === 'temperature'
    && problems[covering]!.text !== problem.text) problems.push(problem);
  else if (compareProblemSeverity(problem, problems[covering]!) < 0) {
    problems[covering] = {...problems[covering]!, severity: problem.severity};
  }
}

/** Field data-quality marks from the active project, without chart-only diagnostics. */
export function projectProblemsOf(project: OpenISDProject, issues: IssueEngine, filters: FilterEngine, pr: PrEngine): ProjectProblem[] {
  const {problems, add, cell} = problemCollector();
  if (!project.driver.brand.value.trim()) problems.push({kind: 'driver-identity', severity: 'note', text: 'Driver brand is not set.', destinations: [{area: 'driver', field: 'brand'}]});
  if (!project.driver.model.value.trim()) problems.push({kind: 'driver-identity', severity: 'note', text: 'Driver model is not set.', destinations: [{area: 'driver', field: 'model'}]});
  const driver = project.driver.specs;
  for (const field of ['Xmax', 'Xlim'] as const) {
    const {problem} = driver.excursionLimit(field);
    if (problem !== undefined) problems.push({kind: 'excursion-convention', severity: 'note',
      text: `Driver ${problem}`, destinations: [{area: 'driver', field: `${field}_m`}]});
  }
  // The driver's c and density are copies of the project's air: the Advanced boxes carry that one problem.
  for (const [field, value] of Object.entries(project.driver.specs)) {
    if (field !== 'c_m_per_s' && field !== 'roo_kg_per_m3') cell(value, 'driver', field);
  }
  const driverCount = issues.positiveValueIssue(project.nDrivers.value,
    {label: NumberField.DRIVER_NDRIVERS.fullLabel, shown: String(project.nDrivers.value), least: '1'});
  if (driverCount !== null) add(driverCount, 'driver', 'project.nDrivers');
  const rs = NumberField.SIGNAL_RS_OHM;
  const resistance = issues.nonNegativeValueIssue(project.Rs_ohm.value,
    {label: rs.fullLabel, shown: `${rs.toDisplay(project.Rs_ohm.value)} ${rs.unitLabel()}`.trim(), standIn: `The dashed curve is for 0 ${rs.unitLabel()}.`});
  if (resistance !== null) add(resistance, 'signal', 'resistance');
  const type = project.box.boxType.value;
  cell(project.box.volumeOf(type), 'box', 'volume');
  cell(project.box.frontVolumeOf(type), 'box', 'frontVolume');
  if (type === 'sealed') {
    cell(project.box.sealed.resonance_hz, 'box', 'resonance');
    cell(project.box.sealed.q_tc, 'box', 'qtc');
  }
  const rearTuning = project.box.rearTuningOf(type);
  if (!isEnteredNonpositiveTuning(rearTuning)) cell(rearTuning, 'box', 'rearTuning');
  for (const port of project.box.ventPortsOf(type)) {
    const tuning = port.tuning_goal_hz;
    const tuningKey = `${port.name}.tuning`;
    const invalidTuning = isEnteredNonpositiveTuning(tuning);
    if (invalidTuning) {
      const field = portTuningField(port.name);
      const problem = issues.positiveValueIssue(tuning.value, {
        label: field.fullLabel, shown: `${field.toDisplay(tuning.value)} ${field.unitLabel()}`.trim(),
      });
      if (problem !== null) add(problem, 'enclosure', tuningKey);
      cell({dq: tuning.dq.filter(issue => !isNonpositiveTuningIssue(issue))}, 'enclosure', tuningKey);
    } else {
      cell(tuning, 'enclosure', tuningKey);
    }
    for (const [name, value] of Object.entries(port.vent)) {
      if (port.vent.shape.value === 'round' && (name === 'width_m' || name === 'height_m')) continue;
      if (port.vent.shape.value === 'slotted' && name === 'diameter_m') continue;
      // The solved length can carry the same tuning issue as the goal.
      const entry: unknown = invalidTuning && name === 'length_m'
        ? {dq: port.vent.length_m.dq.filter(issue => !isNonpositiveTuningIssue(issue))}
        : value;
      cell(entry, 'enclosure', `${port.name}.${name}`);
    }
    const length = port.vent.length_m.value;
    if (length !== null && Number.isFinite(length) && length < 0) {
      const field = `${port.name}.length_m`;
      const existingIndex = problems.findIndex(problem => problem.destinations.some(d => d.area === 'enclosure' && d.field === field));
      const problem = {kind: 'negative-port-length', severity: 'error', text: negativeVentLengthText(length),
        negativeVentLength_m: length} as const;
      if (existingIndex >= 0) problems[existingIndex] = {...problems[existingIndex]!, ...problem, title: undefined};
      else problems.push({...problem, destinations: [{area: 'enclosure', field}]});
    }
  }
  let interchamberAdded = false;
  for (const group of project.box.lossGroupsOf(type)) {
    for (const [name, issues] of Object.entries(group.dq)) {
      if (name === 'Qicl' && interchamberAdded) continue;
      for (const issue of issues) add(issue, 'box', `losses.${group.chamber}.${name}`);
      if (name === 'Qicl' && issues.length > 0) interchamberAdded = true;
    }
  }
  if (type === 'box-passive-radiator') {
    const radiator = project.box.passiveRadiator;
    cell(radiator.tuning_goal_hz, 'enclosure', 'tuning');
    cell(radiator.addedMass_kg, 'enclosure', 'addedMass');
    const spec = radiator.radiator.spec;
    for (const [field, value] of Object.entries(spec)) cell(value, 'enclosure', `radiator.${field}`);
    for (const field of ['Xmax', 'Xlim'] as const) {
      const {problem} = spec.excursionLimit(field, pr);
      if (problem !== undefined) problems.push({kind: 'excursion-convention', severity: 'note',
        text: `Passive radiator ${problem}`, destinations: [{area: 'enclosure', field: `radiator.${field}_m`}]});
    }
    for (const text of radiator.countDq) problems.push({kind: 'radiator-count', severity: 'error', text, destinations: [{area: 'enclosure', field: 'count'}]});
    const excursion = project.passiveRadiatorExcursionAdvice();
    if (excursion?.warning) problems.push({kind: 'radiator-excursion', severity: 'caution', text: excursion.text, destinations: [{area: 'enclosure', field: 'count'}]});
  }
  cell(project.powerDrive_W, 'signal', 'power');
  cell(project.driveVoltage_V, 'signal', 'voltage');
  cell(project.envTempK, 'advanced', 'temperature');
  cell(project.envHumidityPct, 'advanced', 'humidity');
  cell(project.envPressurePa, 'advanced', 'pressure');
  cell(project.envC_m_per_s, 'advanced', 'soundSpeed');
  cell(project.envRoo_kg_per_m3, 'advanced', 'airDensity');
  for (const filter of project.filters.value) {
    const issue = filters.issue(filter);
    if (issue !== null) problems.push({kind: 'filter', severity: 'error', text: issue.text, destinations: [{area: 'filters', field: filter.id ?? ''}]});
  }
  for (const problem of numericProjectProblems(project)) mergeNumericProblem(problems, problem);
  return problems.sort(compareProblemSeverity);
}

/**
 * The errors in a driver's own figures, as the project's problem list words them: the same sentence for the same
 * problem, each with the key of the box it is about. Used by the Driver Editor, whose bar sits inside the dialog.
 */
export function driverFigureErrors(driver: Pick<OpenISDDriver, 'specs'>, mode: 'errors' | 'editor' = 'errors'): readonly {readonly field: string; readonly text: string}[] {
  const {problems, cell} = problemCollector();
  const numeric: ProjectProblem[] = [];
  for (const [key, value] of Object.entries(driver.specs)) {
    if (key === 'c_m_per_s' || key === 'roo_kg_per_m3') continue;
    if (mode === 'editor' && (!isNumericCell(value) || value.entered !== true || value.value === null)) continue;
    cell(value, 'driver', key);
    const field = NumberField.named(key);
    if (field === undefined || !isNumericCell(value)) continue;
    const problem = numericEntryProblem('driver', key, field, value);
    if (problem !== null) numeric.push(problem);
  }
  for (const problem of numeric) mergeNumericProblem(problems, problem);
  return problems.filter(problem => problem.severity === 'error')
    .flatMap(problem => problem.destinations.slice(0, 1).map(destination => ({field: destination.field, text: problem.text})));
}
