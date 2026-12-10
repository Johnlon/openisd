import {errorsForChart, TAB_META} from '@openisd/design/chart';
import type {ChartId, DriverError} from '@openisd/design/engine';
import {blockedChartFixLine, chartFieldLabel, chartFieldPlace, missingVentAreaText, negativeVentLengthText, type FieldPlace} from '@openisd/design/fields';
import type {ProjectProblemArea} from '@openisd/design';
import type {DriverProblemGuidance} from './driverEditorProblems.js';
import type {ProjectProblemAction} from './projectProblemSummary.js';

/** Where a chart's refusal is put right: the Driver Editor, a tab, or the options dialog. */
export type RefusalPlace = FieldPlace | 'DriverEditor';

/** One reason the open charts cannot be drawn. */
export interface ChartRefusal {
  /** The reason, as a sentence. */
  readonly reason: string;
  /** The engine's own sentence, for matching the project problem that states the same thing. */
  readonly message: string;
  /** The charts it stops; empty when it stops every open chart. */
  readonly charts: readonly ChartId[];
  readonly place: RefusalPlace | null;
  /** The engine's key for the field it names ('' when it names none, or states a repair in the Driver Editor). */
  readonly field: string;
  /** The field to change, as the chart's fix line names it ("Fix: Vent length", with its tab on the phone); '' when the reason needs none. */
  readonly fix: string;
}

export interface BarEntry {
  readonly text: string;
  readonly go: () => void;
  readonly fieldLabel?: string;
  /** The id of the box the sentence is about, when it has one on a tab. */
  readonly boxId: string | null;
  readonly note?: true;
  readonly missing?: true;
  /** True when this problem stops the charts being drawn; false when the charts draw anyway. */
  readonly blocksCharts?: boolean;
  readonly usualRange?: true;
  readonly strip?: string;
  readonly subject?: string;
  readonly guidance?: DriverProblemGuidance;
}

/** Where a refusal that no project problem states is put right, when its shell knows better than the tab alone. */
export interface RefusalTarget {
  readonly boxId: string | null;
  readonly go: () => void;
}

/** An error or note as a sentence: a driver-figure fix reads as its summary and the fix for the skin; any other as its message. */
export function plainSentence(error: DriverError, onPhone: boolean): string {
  const fix = error.chartFix;
  return fix === undefined ? sentence(error.message) : `${sentence(fix.summary)} ${sentence(onPhone ? fix.phone : fix.desktop)}`;
}

/** A note shown quietly in the bar because it has no box of its own to carry a mark. */
export interface BarNote {
  readonly text: string;
  readonly go: (() => void) | null;
}

const SETTINGS_FIELDS = ['plot-window', 'application-settings', 'tone-generator'];
const isMaxChart = (id: ChartId): boolean => id === 'MaxSPL' || id === 'MaxPwr';
/** A refused value's one-line rule ("Fs must be greater than 0") has no full stop; any other message ends in one. */
const isRule = (text: string): boolean => /^.+ must be [^.]+$/.test(text);
const sentence = (text: string): string => /[.!?]$/.test(text.trim()) || isRule(text.trim()) ? text.trim() : `${text.trim()}.`;
export const withoutDriverDirections = (text: string): string => text
  .replace(/\s+Open Driver(?: tab)? > Edit(?: > Parameters)?\.$/, '')
  .replace(/ in Driver(?: tab)? > Edit(?: > Parameters)?\.$/, '.');
const core = (text: string): string => text.trim().replace(/[.\s]+$/, '');
/** Two sentences that state the same thing: one holds the other. */
function sameProblem(a: string, b: string): boolean {
  const x = core(a), y = core(b);
  return x !== '' && y !== '' && (x.includes(y) || y.includes(x));
}

/** The messages each open chart carries, as the chart itself reads them (`buildPlotData`). */
function chartMessages(id: ChartId, issues: readonly DriverError[], hasCurves: boolean, hasMaxCurves: boolean): DriverError[] {
  const errors = errorsForChart(id, [...issues]);
  if (!hasCurves || !isMaxChart(id) || hasMaxCurves) return errors;
  return errors.map(error => error.field === 'maxspl' || error.field === 'maxpwr' ? {...error, level: 'error'} : error);
}

/**
 * Every reason an open chart cannot be drawn, each once. A reason that stops all the open charts
 * names no chart; one that stops only some names them.
 */
export function chartRefusals(openCharts: readonly ChartId[], issues: readonly DriverError[],
  hasCurves: boolean, hasMaxCurves: boolean, onPhone: boolean): ChartRefusal[] {
  const found = new Map<string, {reason: string; message: string; charts: ChartId[]; place: RefusalPlace | null; field: string; fix: string}>();
  const add = (id: ChartId, reason: string, message: string, place: RefusalPlace | null, field: string, fix = ''): void => {
    const entry = found.get(reason);
    if (entry) entry.charts.push(id);
    else found.set(reason, {reason, message, charts: [id], place, field, fix});
  };
  for (const id of openCharts) {
    const blocking = chartMessages(id, issues, hasCurves, hasMaxCurves).filter(error => error.level === 'error');
    const fix = blocking.find(error => error.chartFix !== undefined)?.chartFix;
    if (fix !== undefined) add(id, `${sentence(fix.summary)} ${sentence(onPhone ? fix.phone : fix.desktop)}`, fix.summary, 'DriverEditor', '');
    for (const error of blocking) {
      if (error.chartFix !== undefined) continue;
      add(id, sentence(error.message), error.message, error.field === 'boxType' ? 'Box' : chartFieldPlace(error.field) ?? null, error.field, fixFor(error.field, onPhone));
    }
  }
  return [...found.values()].map(entry => ({...entry, charts: entry.charts.length === openCharts.length ? [] : entry.charts}));
}

/** `reason` as the bar says it; a refusal that already opens with the words is not given them twice. */
function cantDraw(charts: readonly ChartId[], stated: string, fix: string, keepFix = false): string {
  const reason = stated.replace(/^Can[’']t draw:\s*/, '');
  if (reason === missingVentAreaText) return `Can’t draw: ${reason}`;
  const names = [...new Set(charts.map(id => TAB_META[id].name))].join(', ');
  // Avoid repeating the field name unless this refusal keeps its explicit repair hint.
  const field = fix.replace(/^Fix: /, '').replace(/ \(.*\)$/, '');
  const named = fix !== '' && (keepFix || !reason.toLowerCase().includes(field.toLowerCase())) ? ` ${fix}.` : '';
  return `Can’t draw${names === '' ? '' : ` ${names}`}: ${reason}${named}`;
}

/** The chart's fix line for one field; '' for a key no field answers to. */
function fixFor(key: string, onPhone: boolean): string {
  const line = blockedChartFixLine([key], onPhone);
  return line.startsWith('Fix: ') ? line : '';
}

/**
 * The bar's sentences, first to last: what stops a chart, then other errors and excursion convention notes. A refusal that a project
 * error already states is that error's sentence, said once.
 */
export function problemBarEntries(problems: readonly ProjectProblemAction[], refusals: readonly ChartRefusal[],
  goToPlace: (place: RefusalPlace | null) => void, targetOf?: (refusal: ChartRefusal) => RefusalTarget | null,
  ventLengthToken?: string): BarEntry[] {
  const errors = problems.filter(problem => problem.severity === 'error');
  const refused: BarEntry[] = [];
  const stated = new Set<ProjectProblemAction>();
  for (const refusal of refusals) {
    // Whatever its own severity, a problem that stops a chart is an error here: its sentence, its box, its destination.
    const same = errors.find(problem => sameProblem(problem.text, refusal.message))
      ?? problems.find(problem => sameProblem(problem.text, refusal.message));
    if (same === undefined) {
      const target = targetOf?.(refusal) ?? null;
      const fieldLabel = chartFieldLabel(refusal.field);
      refused.push({text: cantDraw(refusal.charts, refusal.reason, refusal.fix),
        ...(fieldLabel === undefined ? {} : {fieldLabel}),
        go: target === null ? () => goToPlace(refusal.place) : target.go, boxId: target?.boxId ?? null});
    } else if (!stated.has(same)) {
      stated.add(same);
      const entry = projectEntry(same, ventLengthToken);
      // A refusal that names its own box (a radiator figure, the radiator count) goes to that box.
      const target = targetOf?.(refusal) ?? null;
      refused.push({...entry, ...(target === null ? {} : {go: target.go, boxId: target.boxId}),
        text: cantDraw(refusal.charts, sentence(entry.text), refusal.fix, same.negativeVentLength_m !== undefined)});
    }
  }
  const others = errors.filter(problem => !stated.has(problem))
    .map(problem => projectEntry(problem, ventLengthToken));
  const notes = problems.filter(problem => problem.kind === 'excursion-convention' && !stated.has(problem))
    .map(problem => ({...projectEntry(problem, ventLengthToken), note: true as const}));
  return [...refused, ...others, ...notes];
}

function projectEntry(problem: ProjectProblemAction, ventLengthToken: string | undefined): BarEntry {
  const key = problem.destinations?.[0]?.field.split('.').at(-1) ?? problem.boxId?.replace(/^de-in-/, '') ?? '';
  const fieldLabel = chartFieldLabel(key);
  const entry = {text: problem.text, go: problem.go, boxId: problem.boxId ?? null,
    ...(fieldLabel === undefined ? {} : {fieldLabel}),
    ...(problem.blocksCharts === undefined ? {} : {blocksCharts: problem.blocksCharts}),
    ...(problem.usualRange === undefined ? {} : {usualRange: problem.usualRange}),
    ...(problem.strip === undefined ? {} : {strip: problem.strip})};
  if (problem.missing) return {...entry, missing: problem.missing, subject: problem.subject, guidance: problem.guidance};
  if (problem.negativeVentLength_m === undefined) return entry;
  return {...entry, text: negativeVentLengthText(problem.negativeVentLength_m, ventLengthToken)};
}

/** One row of a refused chart's list: a bar sentence without its "Can't draw" lead-in, and the entry a click on it goes to. */
export interface RefusedRow {
  readonly text: string;
  readonly entry: BarEntry;
}

/**
 * The rows a chart that cannot be drawn lists in its own area: one per bar entry, in the bar's order, each the
 * bar's sentence without its "Can't draw ...:" lead-in. Built from the bar's entries so the two never disagree.
 */
export function refusedChartRows(entries: readonly BarEntry[]): RefusedRow[] {
  return entries.filter(entry => !entry.note).map(entry => ({text: entry.text.replace(/^Can[’']t draw[^:]*:\s*/, ''), entry}));
}

/**
 * The one quiet line for something worth knowing that has no box to mark: a setting the charts work around
 * (the Options dialog holds it) or a chart's own caveat (a gap in the curve). Never an error, never counted.
 */
export function problemBarNote(problems: readonly ProjectProblemAction[], openCharts: readonly ChartId[],
  issues: readonly DriverError[], hasCurves: boolean, hasMaxCurves: boolean, onPhone = false): BarNote | null {
  const setting = problems.find(problem => problem.kind === undefined && problem.severity !== 'error');
  if (setting !== undefined) return {text: setting.text, go: setting.go};
  for (const id of openCharts) {
    for (const message of chartMessages(id, issues, hasCurves, hasMaxCurves)) {
      if (message.level !== 'warn' || SETTINGS_FIELDS.some(field => message.field.startsWith(field))) continue;
      if (problems.some(problem => sameProblem(problem.text, message.message))) continue;
      return {text: withoutDriverDirections(plainSentence(message, onPhone)), go: null};
    }
  }
  return null;
}

/** The tabs holding a caution or a note: each gets an amber dot by its name. */
export function noteAreas(problems: readonly ProjectProblemAction[]): ReadonlySet<ProjectProblemArea> {
  const areas = new Set<ProjectProblemArea>();
  for (const problem of problems) {
    if (problem.severity !== 'error' && problem.area !== undefined) areas.add(problem.area);
  }
  return areas;
}

/** The boxes containing values flagged by the problem display. */
export function problemBoxIds(entries: readonly BarEntry[]): ReadonlySet<string> {
  return new Set(entries.flatMap(entry => entry.note || entry.missing || entry.boxId === null ? [] : [entry.boxId]));
}
