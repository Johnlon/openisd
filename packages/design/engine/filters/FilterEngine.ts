/**
 * The filters area of the engine: what a caller outside the engine does WITH a filter — the
 * starting values of a fresh one, its Filters-list caption, its `.wpr` shape in and out, and
 * the typed edits an editor may make. The maths of each filter type stays on its own
 * `*FilterModel` class; this is the one door to them.
 */
import {DEFAULT_FILTER_Q} from '../../fields/defaults.js';
import type {
  AllpassFilter, AllpassPatch, Filter, FilterIssue, FilterSpec, FilterType, LinkwitzFilter, LinkwitzPatch,
  ParametricEqFilter, ParametricEqPatch, PassFilter, PassPatch, PeakHighpassFilter, PeakHighpassPatch,
  RaisedCosineFilter, RaisedCosinePatch, ShelfFilter, ShelfPatch, StaticGainFilter, StaticGainPatch,
  WinisdFilterErrors, WprFilter, WprFilterImport,
} from '../types.js';
import {
  AllpassFilterModel, LinkwitzFilterModel, ParametricEqFilterModel, PassFilterModel,
  PeakHighpassFilterModel, RaisedCosineFilterModel, StaticGainFilterModel, filterModel,
} from './index.js';
import {
  FILTER_BW_LIMITS, FILTER_FC_LIMITS, FILTER_GAIN_LIMITS, FILTER_ORDER_LIMITS, FILTER_Q_LIMITS,
  FILTER_T_LIMITS, LINKWITZ_RILEY_ORDER_LIMITS, PEAK_HIGHPASS_GAIN_LIMITS, type FieldLimits,
} from '../../fields/filterLimits.js';
import {integerSpin, type FieldSpin} from '../../fields/field.js';
import {clamp, roundClamp} from './limits.js';
import {LinkwitzRileyFamily} from './passFamilies/LinkwitzRileyFamily.js';
import type {CalculationIssue} from '../consistency.js';
import {NYQUIST_SHARE, type DigitalSection} from './digital.js';

/** How a low/high-pass filter's Order box takes entry, decided per family. */
export interface PassOrderEntry {
  /** The entry range. */
  readonly limits: FieldLimits;
  /** The spinner rule: whole numbers, 2 at a time for even-only orders. */
  readonly spin: FieldSpin;
  /** False where the family has one order only (User SOS); the box is shown greyed out. */
  readonly editable: boolean;
  /** The box's tooltip. */
  readonly title: string;
}

const ORDER_ANY: PassOrderEntry = Object.freeze({
  limits: FILTER_ORDER_LIMITS, spin: integerSpin(1), editable: true,
  title: 'Filter order: 1st order = 6 dB/oct, 2nd = 12 dB/oct, 4th = 24 dB/oct. Up to 20.',
});
const ORDER_LINKWITZ_RILEY: PassOrderEntry = Object.freeze({
  limits: LINKWITZ_RILEY_ORDER_LIMITS, spin: integerSpin(2), editable: true,
  title: 'Linkwitz-Riley order: even orders only, 2 to 20 (Butterworth of half the order, squared).',
});
const ORDER_SOS: PassOrderEntry = Object.freeze({
  limits: FILTER_ORDER_LIMITS, spin: integerSpin(1), editable: false,
  title: 'A user second-order section is order 2 by definition; its order is not used.',
});

export interface FilterEngine {
  /** A fresh, enabled filter of `type` with its starting values — WinISD's own Filter Editor
   *  "Add" defaults for its 8 types (winisd_research/archive/PROBE_FINDINGS.md "`.wpr` `[Filters]`
   *  format", Add defaults column); linkwitz and the two OpenISD-only shelves keep the values
   *  OpenISD already shipped. No list id: the UI mints that. */
  default(type: FilterType): Filter;
  /** WinISD's Filters-list caption for one filter, exact wording. */
  caption(f: Filter): string;
  /** `f` as second-order sections at `sampleRate_hz` (bilinear transform, corner pre-warped), or `null`
   *  when it has none: Bessel, Allpass, Peak high-pass and Raised cosine, or a corner at or above Nyquist.
   *  y[n] = b0 x[n] + b1 x[n-1] + b2 x[n-2] - a1 y[n-1] - a2 y[n-2]. */
  digitalSections(f: Filter, sampleRate_hz: number): readonly DigitalSection[] | null;
  /** The Nyquist frequency of `sampleRate_hz`: nothing at or above it has a digital section. */
  nyquist_hz(sampleRate_hz: number): number;
  /** What prevents `f` from being calculated as entered, or `null` when nothing does. */
  issue(f: Filter): FilterIssue | null;
  /** The enabled filters with orders that prevent a sweep. */
  orderIssues(filters: readonly Filter[]): readonly FilterOrderIssue[];
  /** This filter's `.wpr` `[Filters]` `filter<i>type`/`filter<i>params` shape, or `null` for a
   *  type WinISD has no `.wpr` representation for (the OpenISD-only shelves). */
  wpr(f: Filter): WprFilter | null;
  /** One `.wpr` `[Filters]` entry, decoded — WinISD's own type number (`filter<i>type`, 0-7)
   *  and its already-split `filter<i>params` fields. `filter` is `null` when WinISD skips the
   *  entry outright (unknown type, or a low/highpass subtype above 3); `warning` is set
   *  whenever the entry did not import as its own stated values. */
  fromWpr(typeNum: number, fields: readonly string[]): WprFilterImport;
  // Typed edits store the stated numbers. The response uses the working filter and reports adjustments.
  editPass(f: PassFilter, patch: PassPatch): PassFilter;
  /** How `f`'s Order box takes entry: Linkwitz-Riley even orders only, User SOS fixed. */
  passOrderEntry(f: PassFilter): PassOrderEntry;
  editAllpass(f: AllpassFilter, patch: AllpassPatch): AllpassFilter;
  editLinkwitz(f: LinkwitzFilter, patch: LinkwitzPatch): LinkwitzFilter;
  editParametricEq(f: ParametricEqFilter, patch: ParametricEqPatch): ParametricEqFilter;
  editPeakHighpass(f: PeakHighpassFilter, patch: PeakHighpassPatch): PeakHighpassFilter;
  editStaticGain(f: StaticGainFilter, patch: StaticGainPatch): StaticGainFilter;
  editRaisedCosine(f: RaisedCosineFilter, patch: RaisedCosinePatch): RaisedCosineFilter;
  editShelf(f: ShelfFilter, patch: ShelfPatch): ShelfFilter;
}

/** `fields[1]` is every WinISD `.wpr` filter type's own `enabled` bit — parse it once here;
 *  `fallback` (the type default's own `enabled`, always `true`) covers an absent/non-numeric
 *  line (winisd_research/archive/PROBE_FINDINGS.md "`.wpr` `[Filters]` format"). */
function enabledFromWprFields(fields: readonly string[], fallback: boolean): boolean {
  const n = Number(fields[1]);
  return Number.isFinite(n) ? n === 1 : fallback;
}

/** `type`'s own WinISD Add default, with `enabled` taken from the params line when it states
 *  one — the load behaviour WinISD itself shows for a malformed/wrong-field-count params line
 *  (measured: `runs/filter-allpass-1`, a 4-field allpass loads as n=1, t=0.001). */
function defaultedWprFilter(engine: FilterEngine, type: FilterType, fields: readonly string[]): WprFilterImport {
  const def = engine.default(type);
  return {
    filter: {...def, enabled: enabledFromWprFields(fields, def.enabled)},
    warning: `${type} params malformed — WinISD loads it as its default ${type}`,
  };
}

/** No WinISD filter error reproduced: for a caption or `.wpr` shape, which no response maths reaches. */
const NO_WINISD_FILTER_ERRORS: WinisdFilterErrors = Object.freeze({besselHighpass: false});

export type FilterOrderIssue = Extract<CalculationIssue<'filterOrder'>, {kind: 'result-refused'}>;

function filterOrderIssue(f: Filter): FilterOrderIssue | null {
  if (!('order' in f)) return null;
  const {type, order} = f;
  if (type === 'allpass' ? AllpassFilterModel.supportsOrder(order) : PassFilterModel.supportsOrder(f.family, order)) {
    return null;
  }

  const {min, max} = type === 'allpass' ? FILTER_ORDER_LIMITS : PassFilterModel.orderLimits(f.family);
  const name = type === 'allpass' ? 'all-pass' : type === 'highpass' ? 'high-pass' : 'low-pass';
  const description = `Can't plot: ${name} filter order is ${order}`;
  const number = type !== 'allpass' && f.family === 'linkwitzRiley' ? 'an even whole number' : 'a whole number';
  const text = order > max
    ? `${description}; the most this filter supports is ${max}. Lower Order to ${max} or less.`
    : `${description}. Set Order to ${number} from ${min} to ${max}.`;
  return {kind: 'result-refused', target: 'filterOrder', fields: ['filterOrder'], text};
}

/** An invalid order only blocks a calculation when its filter is active. */
export function enabledFilterOrderIssues(filters: readonly Filter[] | undefined): FilterOrderIssue[] {
  const issues: FilterOrderIssue[] = [];
  for (const filter of filters ?? []) {
    if (!filter.enabled) continue;
    const issue = filterOrderIssue(filter);
    if (issue !== null) issues.push(issue);
  }
  return issues;
}

/** The one implementation. Built by `Engine`; nothing outside the engine names it. */
export class FilterEngineImpl implements FilterEngine {
  readonly orderIssues = enabledFilterOrderIssues;

  nyquist_hz(sampleRate_hz: number): number {
    return sampleRate_hz * NYQUIST_SHARE;
  }

  digitalSections(f: Filter, sampleRate_hz: number): readonly DigitalSection[] | null {
    return filterModel(f, NO_WINISD_FILTER_ERRORS).digitalSections(sampleRate_hz);
  }

  default(type: FilterType): Filter {
    switch (type) {
      case 'lowpass':      return {type, enabled: true, family: 'butterworth', order: 2, fc: 50, Q: DEFAULT_FILTER_Q};
      case 'highpass':     return {type, enabled: true, family: 'butterworth', order: 2, fc: 20, Q: DEFAULT_FILTER_Q};
      case 'allpass':       return {type, enabled: true, order: 1, t: 0.001, Q: DEFAULT_FILTER_Q};
      case 'linkwitz':      return {type, enabled: true, f0: 50, Q0: 0.7, fp: 20, Qp: 0.5};
      case 'peaking':        return {type, enabled: true, fc: 30, Q: 2, gain: 6};
      case 'peakHighpass':   return {type, enabled: true, fpk: 20, gainPk: 6};
      case 'staticGain':     return {type, enabled: true, gain: 0};
      case 'raisedCosine':   return {type, enabled: true, fc: 100, bwOct: 0.333, gain: 6};
      case 'lowshelf':       return {type, enabled: true, fc: 150, Q: DEFAULT_FILTER_Q, gain: 6};
      case 'highshelf':      return {type, enabled: true, fc: 2000, Q: DEFAULT_FILTER_Q, gain: 6};
    }
    // No default arm: `type` is `FilterType`, a closed 10-member union, so an unhandled new
    // variant fails to COMPILE ("not all code paths return a value").
  }

  issue(f: Filter): FilterIssue | null {
    const orderIssue = filterOrderIssue(f);
    if (orderIssue !== null) return orderIssue;
    const peak = f.type === 'peakHighpass' ? new PeakHighpassFilterModel(f).issue() : null;
    const working = workingFilter(f);
    const adjustments = Object.entries(working).flatMap(([key, value]) => {
      const entered: unknown = Reflect.get(f, key);
      return typeof value === 'number' && value !== entered
        ? [`${key} is ${String(entered)}. The filter calculation uses ${value}.`] : [];
    });
    const text = [peak?.text, ...adjustments].filter(Boolean).join(' ');
    return text === '' ? null : {text};
  }

  caption(f: Filter): string {
    // A caption and a `.wpr` shape do not depend on the response maths, so the error switches are moot.
    return filterModel(f, NO_WINISD_FILTER_ERRORS).caption();
  }

  wpr(f: Filter): WprFilter | null {
    return filterModel(f, NO_WINISD_FILTER_ERRORS).wpr();
  }

  fromWpr(typeNum: number, fields: readonly string[]): WprFilterImport {
    const parsed = (kind: FilterType, result: FilterSpec | 'malformed'): WprFilterImport => {
      // `Number('')` is 0, so a blank field would otherwise load as a stated 0 with no warning.
      if (result === 'malformed' || fields.some(field => field.trim() === '')) return defaultedWprFilter(this, kind, fields);
      return {filter: {...result, enabled: enabledFromWprFields(fields, true)}, warning: null};
    };
    switch (typeNum) {
      case 0:
      case 1: {
        const kind = typeNum === 0 ? 'lowpass' : 'highpass';
        const result = PassFilterModel.fromWpr(kind, fields);
        if (result === 'unsupportedSubtype') {
          return {filter: null, warning: `unsupported ${kind} subtype — skipped`};
        }
        return parsed(kind, result);
      }
      case 2: return parsed('allpass', AllpassFilterModel.fromWpr(fields));
      case 3: return parsed('linkwitz', LinkwitzFilterModel.fromWpr(fields));
      case 4: return parsed('peaking', ParametricEqFilterModel.fromWpr(fields));
      case 5: return parsed('peakHighpass', PeakHighpassFilterModel.fromWpr(fields));
      case 6: return parsed('staticGain', StaticGainFilterModel.fromWpr(fields));
      case 7: return parsed('raisedCosine', RaisedCosineFilterModel.fromWpr(fields));
      default:
        return {filter: null, warning: `unknown filter type ${typeNum} — skipped`};
    }
  }

  editPass(f: PassFilter, patch: PassPatch): PassFilter {
    const next = {...f, ...patch};
    if (patch.order === undefined && patch.family === 'linkwitzRiley' && f.family !== next.family) {
      return {...next, order: workingPassOrder(next)};
    }
    return next;
  }

  passOrderEntry(f: PassFilter): PassOrderEntry {
    switch (f.family) {
      case 'linkwitzRiley': return ORDER_LINKWITZ_RILEY;
      case 'sos':           return ORDER_SOS;
      case 'butterworth':
      case 'bessel':        return ORDER_ANY;
    }
  }

  editAllpass(f: AllpassFilter, patch: AllpassPatch): AllpassFilter { return {...f, ...patch}; }
  editLinkwitz(f: LinkwitzFilter, patch: LinkwitzPatch): LinkwitzFilter { return {...f, ...patch}; }
  editParametricEq(f: ParametricEqFilter, patch: ParametricEqPatch): ParametricEqFilter { return {...f, ...patch}; }
  editPeakHighpass(f: PeakHighpassFilter, patch: PeakHighpassPatch): PeakHighpassFilter { return {...f, ...patch}; }
  editStaticGain(f: StaticGainFilter, patch: StaticGainPatch): StaticGainFilter { return {...f, ...patch}; }
  editRaisedCosine(f: RaisedCosineFilter, patch: RaisedCosinePatch): RaisedCosineFilter { return {...f, ...patch}; }
  editShelf(f: ShelfFilter, patch: ShelfPatch): ShelfFilter { return {...f, ...patch}; }
}

function workingPassOrder(f: PassFilter): number {
  // User SOS never reads its order: nothing is adjusted, so nothing is reported as adjusted.
  if (f.family === 'sos') return f.order;
  const order = roundClamp(f.order, FILTER_ORDER_LIMITS);
  return f.family === 'linkwitzRiley' ? LinkwitzRileyFamily.evenOrder(order) : order;
}

/** The bounded values used by the filter maths. A negative high-pass peak retains its existing
 *  no-response behavior. The same working numbers are named in the diagnostics. */
export function workingFilter(f: Filter): Filter {
  const hz = (v: number) => clamp(v, FILTER_FC_LIMITS);
  const q = (v: number) => clamp(v, FILTER_Q_LIMITS);
  const gain = (v: number) => clamp(v, FILTER_GAIN_LIMITS);
  switch (f.type) {
    case 'lowpass':
    case 'highpass': return {...f, order: workingPassOrder(f), fc: hz(f.fc), Q: q(f.Q)};
    case 'allpass': return {...f, order: roundClamp(f.order, FILTER_ORDER_LIMITS), t: clamp(f.t, FILTER_T_LIMITS), Q: q(f.Q)};
    case 'linkwitz': return {...f, f0: hz(f.f0), Q0: q(f.Q0), fp: hz(f.fp), Qp: q(f.Qp)};
    case 'peaking':
    case 'lowshelf':
    case 'highshelf': return {...f, fc: hz(f.fc), Q: q(f.Q), gain: gain(f.gain)};
    case 'peakHighpass': return {...f, fpk: hz(f.fpk), gainPk: Math.min(f.gainPk, PEAK_HIGHPASS_GAIN_LIMITS.max)};
    case 'staticGain': return f.gain === -Infinity ? f : {...f, gain: gain(f.gain)};
    case 'raisedCosine': return {...f, fc: hz(f.fc), bwOct: clamp(f.bwOct, FILTER_BW_LIMITS), gain: gain(f.gain)};
  }
}
