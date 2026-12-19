import {decimal, pct, plainNames, significantText} from './issueText.js';
import type {MaxCurvesResult, SweepResult, Wiring} from './types.js';
import type {VentedPlausibilityIssue} from './plausibility.js';
import type {NonFiniteResultIssue} from '../calculatedResult.js';
import {disagreementText, relativeGap} from '../fields/disagreementText.js';
import {NumberField} from '../fields/field.js';
import {missingVentAreaText} from '../fields/entryRefusal.js';

/** One route to a derivable quantity: the formula, everything it needs, and whatever of that
 *  is still absent. `missing` is empty exactly when the route is usable. */
export interface SolveRoute<Q extends string> {
  readonly formula: string;
  readonly required: readonly Q[];
  readonly missing: readonly Q[];
}

/**
 * One calculation's diagnostic: a target that could not be derived (naming every route
 * that was tried and what each one is still missing), a target whose entered value
 * contradicts what the OTHER entered values imply for it, or a result drawn from a fallback.
 */
export type CalculationIssue<Q extends string> =
  | NonFiniteResultIssue<Q>
  | {
      readonly kind: 'missing-dependencies';
      readonly target: Q;
      readonly routes: readonly SolveRoute<Q>[];
      /** Every field this issue names — the target, plus whatever any blocked route requires or
       *  is still missing. Stated by the issue so no caller re-derives it. */
      readonly fields: readonly Q[];
      readonly text: string;
    }
  | {
      readonly kind: 'inconsistent-inputs';
      readonly target: Q;
      readonly fields: readonly Q[];
      readonly formula: string;
      readonly expected: number;
      readonly actual: number;
      readonly relative: number;
      /** The real gap between the stated and the implied value, as printed: "7.7%". */
      readonly gap: string;
      readonly text: string;
    }
  | {
      readonly kind: 'approximate-charts';
      readonly target: Q;
      readonly fields: readonly Q[];
      readonly text: string;
    }
  | {
      /** Every input was stated, but the relation's answer contradicts what it was computed
       *  from (a magnet deeper than the driver). The target stays not-available; `text` says why. */
      readonly kind: 'result-refused';
      readonly target: Q;
      readonly fields: readonly Q[];
      readonly text: string;
    };

/** A stated value outside its field's normal band (`NumberField.plausible`): odd but possible, so
 *  it is kept and used. A warning, not a conflict (QO953.c14). */
export interface NormalBandIssue<Q extends string> {
  readonly kind: 'outside-normal-band';
  readonly target: Q;
  readonly fields: readonly Q[];
  readonly text: string;
}

/** A stated target (a vent's `length_m`, a passive radiator's `addedMass_kg`) whose geometry is
 *  complete and internally consistent, but whose solved value is on the wrong side of zero —
 *  the geometry has a maximum reachable tuning, and the stated target sits past it. The solver
 *  writes the target `null` rather than the out-of-range number and reports the ceiling here. */
export interface TargetUnreachableIssue {
  readonly kind: 'target-unreachable';
  readonly target: string;
  readonly maxReachable_hz: number;
  readonly text: string;
}

/** An entered driver field outside the usual band for loudspeaker drivers (`NumberField.plausible`: typical
 *  measured values, not a law of physics) — not a plausibility opinion on the box. Shares the `'out-of-range'` literal with
 *  `VentedPlausibilityIssue`'s own variant (same event, two different domains); the two are
 *  never confused because their OTHER fields differ (`field`/`limit`/`side` here,
 *  `quantity`/`min`/`max` there) — every switch on `DqIssue.kind` narrows the `'out-of-range'`
 *  case to the union of both and tells them apart with `'field' in issue`. */
export interface OutOfRangeIssue {
  readonly kind: 'out-of-range';
  readonly field: string;
  readonly value: number;
  readonly lo: number;
  readonly hi: number;
  readonly side: 'below' | 'above';
  readonly text: string;
}

/**
 * A stated value that cannot be physical: zero, negative, or not a finite number — absolute,
 * FIELD-AGNOSTIC, shared by every box type's volume field (sealed, vented, bandpass 4th/6th rear
 * and front, ABC, passive radiator; BUG_20260927_box-volume-validity-decided-in-ui.md) AND every
 * driver spec field whose OWN physics requires strictly positive
 * (BUG_20260927_driver-bad-value-decided-in-ui.md) — both were a UI-only `v > 0` check before,
 * each duplicated per field instead of reaching the domain at all. A box volume and a driver spec
 * value are the SAME kind of fact when the floor is "must be positive" (kept exactly as entered
 * when it fails this floor, only marked), so this is one issue, not two near-duplicates. NOT every
 * driver field has this floor: which one applies is a per-field decision
 * (`NumberField.floor`) — see `NegativeValueIssue` for the weaker floor some
 * fields carry instead. Vented's OWN volume ALSO judges a plausible design BAND on top of this
 * floor (`VentedPlausibilityIssue`'s `non-physical`/`out-of-range`, a setting the user owns) —
 * this is the one check every OTHER field with this floor shares, not a replacement for that
 * richer one.
 */
export interface InvalidValueIssue {
  readonly kind: 'invalid-value';
  readonly value: number;
  readonly text: string;
}

/**
 * A stated value that cannot be physical because it is negative or not a finite number — ZERO IS
 * FINE. Some driver fields are legitimately zero (`Le_H` with no measurable inductance,
 * `alfaVC_per_K` for an idealised zero-drift coil, `Znom_ohm` in real `.wdr` files —
 * `docs/FIELD_REFERENCE.md`) but can never be negative
 * (BUG_20260927_driver-bad-value-decided-in-ui.md). The weaker sibling of `InvalidValueIssue`:
 * same kept-exactly-as-entered behaviour, different threshold.
 */
export interface NegativeValueIssue {
  readonly kind: 'negative-value';
  readonly value: number;
  readonly text: string;
}

/** Every dq-carrying issue a field can hold, whichever domain produced it. `target`/`fields` are
 *  plain `string` here, not a domain's own quantity-name union — `Readable<V>.dq` is shared
 *  across every domain and carries no quantity-name type parameter of its own, and a
 *  `CalculationIssue<Q>` for any `Q extends string` widens to this without a cast. */
/** A required value left blank. The ⚠ says so and what to enter (bugs/BUG_20261005_no-common-ui-field-component.md, "just show errors"). */
export interface RequiredValueIssue {
  readonly kind: 'required-value';
  readonly text: string;
}

/** A driver with 2 or more voice coils whose datasheet does not say how they were wired when Re
 *  and BL were measured, and whose wiring cannot be inferred (QO909): a warning. */
export interface WiringNotStatedIssue {
  readonly kind: 'wiring-not-stated';
  readonly field: 'VCCon';
  readonly numVC: number;
  readonly text: string;
}

/** The measured wiring inferred from a printed per-coil nominal impedance (QO903 R4, QO909): a
 *  note, not a warning. The inferred wiring is calculated, never entered. */
export interface WiringInferredIssue {
  readonly kind: 'wiring-inferred';
  readonly field: 'VCCon';
  readonly wiring: Wiring;
  readonly text: string;
}

/** A title naming several voice coils on a driver that states no coil count (QO909): a warning. */
export interface MultiCoilWithoutNumVCIssue {
  readonly kind: 'multi-coil-without-numvc';
  readonly field: 'numVC';
  readonly text: string;
}

export type WiringIssue = WiringNotStatedIssue | WiringInferredIssue | MultiCoilWithoutNumVCIssue;

export type DqIssue = CalculationIssue<string> | NormalBandIssue<string> | VentedPlausibilityIssue | TargetUnreachableIssue | OutOfRangeIssue | InvalidValueIssue | NegativeValueIssue | RequiredValueIssue | WiringIssue;

// ───────────────────────────── Issues, each carrying its own sentence ───────────────────────────
//
// An issue is constructed here, never as a bare literal, because the sentence is part of what it
// IS: a caller holding a `DqIssue` can say what is wrong without an `Engine` to render it. That
// is what lets the UI read `field.dq.map(i => i.text)` and hold no engine at all.

/** A target no route can reach yet, with every blocked route's formula and what it still needs.
 *  `fields` names the target and the missing inputs only: a stated input the route also needs
 *  has nothing wrong with it and is not marked (BUG_20261031_phone-pr-p173-cms-display).
 *  `consequence`, when given, is a sentence on what the charts do meanwhile. */
export function missingDependencies<Q extends string>(
  target: Q, routes: readonly SolveRoute<Q>[], consequence?: string,
): CalculationIssue<Q> {
  const blocked = routes.map(r => `${r.formula} (needs ${r.missing.join(', ')})`).join('; or ');
  return {
    kind: 'missing-dependencies',
    target,
    routes,
    fields: [target, ...routes.flatMap(r => r.missing)],
    text: plainNames(`${target} cannot be calculated yet - state ${blocked}.`) + (consequence === undefined ? '' : ` ${consequence}`),
  };
}

/** A target that cannot be calculated because inputs it is worked out from are blank or not above 0: one plain
 *  sentence naming the target and what to enter, never the formula. The routes are kept for what names the fields. */
export function missingInputs<Q extends string>(target: Q, routes: readonly SolveRoute<Q>[]): CalculationIssue<Q> {
  const issue = missingDependencies(target, routes);
  const named = plainNames(target);
  const missing = [...new Set(routes.flatMap(r => r.missing))];
  if (missing.length === 1 && missing[0] === 'area_m2') {
    return {...issue, text: missingVentAreaText};
  }
  const needsVentDimensions = missing.some(key => key === 'area_m2');
  const names = missing.filter(key => key !== 'area_m2').map(plainNames);
  const list = names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
  const enter = list === '' ? '' : ` Enter ${list}.`;
  const dimensions = needsVentDimensions ? ` ${missingVentAreaText}` : '';
  return {...issue, text: `${named.charAt(0).toUpperCase()}${named.slice(1)} can't be calculated yet.${enter}${dimensions}`};
}

/** Stated values that contradict the formula relating them — every field in the group is marked.
 *  The sentence states the real gap between the stated and implied values; `relative` is only
 *  the part of it left after rounding uncertainty and tolerance, which decided whether to warn. */
export function inconsistentInputs<Q extends string>(
  target: Q, fields: readonly Q[], formula: string, expected: number, actual: number,
  relative: number,
): CalculationIssue<Q> {
  const details = {target, fields, formula, expected, actual, relative, gap: pct(relativeGap(expected, actual))};
  return {kind: 'inconsistent-inputs', ...details, text: disagreementText(details, true)};
}

/** The charts are drawn, but from a fallback standing in for values the driver does not state. */
export function approximateCharts<Q extends string>(target: Q, fields: readonly Q[], text: string): Extract<CalculationIssue<Q>, {kind: 'approximate-charts'}> {
  return {kind: 'approximate-charts', target, fields, text};
}

/** A calculated value refused because it contradicts the values it came from. A note on the target
 *  alone: nothing else is wrong with the stated inputs. */
export function resultRefused<Q extends string>(target: Q, text: string): CalculationIssue<Q> {
  return {kind: 'result-refused', target, fields: [target], text};
}

/** `target`'s stated value is outside its normal band: kept and used, with `text` saying so. */
export function outsideNormalBand<Q extends string>(target: Q, text: string): NormalBandIssue<Q> {
  return {kind: 'outside-normal-band', target, fields: [target], text};
}

/** A driver field outside the usual band `lo`..`hi` for loudspeaker drivers (SI values). The sentence names the
 *  field's unit when the field is known, and leaves the unit out when it is not. */
export function outOfRange(
  field: string, value: number, lo: number, hi: number, side: 'below' | 'above',
): OutOfRangeIssue {
  const spec = NumberField.BY_KEY.get(field);
  const show = (si: number): string => significantText(spec === undefined ? si : spec.toDisplay(si));
  const unit = spec === undefined ? '' : spec.unitLabel();
  const withUnit = (text: string): string => `${text} ${unit}`.trim();
  const label = spec === undefined ? plainNames(field) : spec.fullLabel;
  return {
    kind: 'out-of-range', field, value, lo, hi, side,
    text: `${label} is ${withUnit(show(value))}, ${side} the usual range for loudspeaker drivers (${show(lo)}–${withUnit(show(hi))}).`,
  };
}

/** `numVC` coils, and the datasheet does not say how they were wired for Re and BL. */
export function wiringNotStated(numVC: number): WiringNotStatedIssue {
  return {
    kind: 'wiring-not-stated', field: 'VCCon', numVC,
    text: `Measured wiring not stated: the datasheet gives ${numVC} voice coils but not how they were wired when Re and BL were measured.`,
  };
}

/** `wiring` inferred from Re against the printed per-coil nominal impedance. */
export function wiringInferred(wiring: Wiring, Re_ohm: number, perCoilNominal_ohm: number): WiringInferredIssue {
  return {
    kind: 'wiring-inferred', field: 'VCCon', wiring,
    text: `Wiring inferred: ${wiring} (Re ${decimal(Re_ohm)} Ω on ${decimal(perCoilNominal_ohm)} Ω coils).`,
  };
}

/** The title names several voice coils and the driver states no coil count. */
export function multiCoilWithoutNumVC(): MultiCoilWithoutNumVCIssue {
  return {
    kind: 'multi-coil-without-numvc', field: 'numVC',
    text: 'The title names several voice coils, but the number of voice coils is not stated.',
  };
}

/** A stated target past the maximum this geometry can produce. */
export function targetUnreachable(target: string, maxReachable_hz: number): TargetUnreachableIssue {
  const isPR = target === 'addedMass_kg';
  const text = isPR
    ? `Target tuning frequency (Fh) cannot be higher than the natural box tuning of ${decimal(maxReachable_hz)} Hz (with 0 added mass). Adding mass can only lower the tuning frequency.`
    : `This port can't reach that tuning. The highest it can reach is ${decimal(maxReachable_hz)} Hz.`;
  return {
    kind: 'target-unreachable', target, maxReachable_hz, text,
  };
}

/** The field a bad value belongs to, as the user sees it: its label and the value with its unit as shown.
 *  `least` is the smallest allowed value where that is not "above 0" (a count that must be at least 1).
 *  `standIn` is a whole sentence naming the value the charts are drawn from instead ("The dashed curve is
 *  for 1 driver."); it takes the place of the sentence stating the limit, which the fix already states. */
export interface NamedValue {
  readonly label: string;
  readonly shown: string;
  readonly least?: string;
  readonly standIn?: string;
}

/** Zero, negative or not finite where the physics requires strictly positive. */
export function invalidValue(value: number, named?: NamedValue): InvalidValueIssue {
  const label = named?.label ?? 'This value';
  const text = !Number.isFinite(value) ? `${label} is not a number. Type a number.`
    : named?.least !== undefined ? `${named.standIn === undefined ? `${label} must be at least ${named.least}` : `${label} is ${named.shown}. ${named.standIn} Pick ${named.least} or more.`}`
    : named?.shown === '' || named?.standIn === undefined ? `${label} must be greater than 0`
    : `${label} is ${named.shown}. ${named.standIn} Change it to a number above 0.`;
  return {kind: 'invalid-value', value, text};
}

/** How a blank required value can be filled other than by typing it — the sealed and vented box
 *  volume's Alignment button. */
export type FillRoute = 'none' | 'alignment';

/** `label` left blank; nothing can be calculated from it until it is entered. */
export function requiredValue(label: string, fill: FillRoute): RequiredValueIssue {
  const how = fill === 'alignment' ? 'enter a value above 0, or calculate one with the Alignment button' : 'enter a value above 0';
  return {
    kind: 'required-value',
    text: `${label} is blank - ${how}. Nothing that depends on it can be calculated until then.`,
  };
}

/** Negative or not finite where zero is a legitimate stated value. */
export function negativeValue(value: number, named?: NamedValue): NegativeValueIssue {
  const label = named?.label ?? 'This value';
  const text = Number.isFinite(value)
    ? (named?.standIn === undefined ? `${label} must be at least 0` : `${label} is ${named.shown}. ${named.standIn} Change it to 0 or more.`)
    : `${label} is not a number. Type a number.`;
  return {kind: 'negative-value', value, text};
}

/** Every field one `CalculationIssue` names — the target, plus (for `missing-dependencies`)
 *  every field any of its routes requires or is still missing. One generic answer for any
 *  domain's issue union, so a UI or domain caller never re-derives "does this issue name that
 *  field" per channel. */
/** The formula text for one issue — the single formula for `inconsistent-inputs`, or every
 *  blocked route's formula joined for `missing-dependencies`, since more than one route can be
 *  the reason a target is unavailable. */
export function issueFormula<Q extends string>(issue: CalculationIssue<Q>): string {
  switch (issue.kind) {
    case 'inconsistent-inputs': return issue.formula;
    case 'approximate-charts': return issue.text;
    case 'result-refused': return issue.text;
    case 'missing-dependencies': break;
  }
  return issue.routes.map(r => r.formula).join('; or ');
}

/** The one absolute floor every positive physical quantity shares — a box volume
 *  (BUG_20260927_box-volume-validity-decided-in-ui.md) or a driver spec value
 *  (BUG_20260927_driver-bad-value-decided-in-ui.md): zero, negative or not a finite number is
 *  not physical, whatever field it is. `null` is a valid answer to "any issue?" — the value
 *  passing this check. */
export function positiveValueIssue(value: number, named?: NamedValue): InvalidValueIssue | null {
  return Number.isFinite(value) && value > 0 ? null : invalidValue(value, named);
}

/** A geometry value the vent and passive-radiator solves can use: a number above 0. Blank, zero or
 *  negative is not geometry, and tuning from it is NaN or Infinity (T930). */
export function isPositiveGeometry(value: number | null): value is number {
  return typeof value === 'number' && value > 0;
}

/** The tuning goal's own floor, the one check the vent and passive-radiator solves share: a goal of
 *  0 Hz or below is refused on the goal alone. `null` is the goal passing (or blank). */
export function tuningGoalIssue(tuning: number | null, field: NumberField = NumberField.BOX_FB_HZ): CalculationIssue<'tuning_goal_hz'> | null {
  if (tuning === null || tuning > 0) return null;
  const issue = inconsistentInputs('tuning_goal_hz', ['tuning_goal_hz'], 'Tuning frequency must be greater than zero', 0, tuning, 1);
  const shown = `${field.toDisplay(tuning)} ${field.unitLabel()}`.trim();
  return {...issue, text: invalidValue(tuning, {label: field.label, shown}).text};
}

/** The positive floor for a value that may also be blank: blank is `requiredValue(label)`. */
export function requiredPositiveIssue(label: string, value: number | null, fill: FillRoute = 'none', shown?: string): RequiredValueIssue | InvalidValueIssue | null {
  return value === null ? requiredValue(label, fill) : positiveValueIssue(value, {label, shown: shown ?? ''});
}

/** The weaker floor: negative or not a finite number is not physical, but zero is a legitimate
 *  stated value (BUG_20260927_driver-bad-value-decided-in-ui.md — `Le_H`, `KLe_H_sqrtHz`,
 *  `Znom_ohm`, `alfaVC_per_K`). `null` is a valid answer to "any issue?" — the value passing
 *  this check. */
export function nonNegativeValueIssue(value: number, named?: NamedValue): NegativeValueIssue | null {
  return Number.isFinite(value) && value >= 0 ? null : negativeValue(value, named);
}

/**
 * Every named sweep output a prerequisite reference can point at — reused from
 * `SweepResult`/`MaxCurvesResult`'s own field names (never a parallel prose vocabulary such as
 * `'maximum SPL'`), so there is one name per output. A human-facing label is a presentation
 * concern for the UI hook that formats the reference, not a name the engine invents.
 */
export type SweepOutputName =
  | keyof Pick<SweepResult, 'spl' | 'phase' | 'gd' | 'exc' | 'excPR' | 'pv' | 'zmag' | 'zph'>
  | keyof Pick<MaxCurvesResult, 'maxspl' | 'maxpwr'>;

/**
 * An ADVISORY about one sweep output that was computed — `values` is present — but is degraded
 * or unbounded because the named upstream quantities are unstated; NOT a blocker, and NOT a
 * duplicated DQ. The one reachable case (QO143, 2026-09-15): `maxspl`/`maxpwr` are `+Infinity`
 * when neither `Pe_W` nor `Xmax_m` is stated — a correct answer, not a gap, so it must never be
 * reported as an error. Anything that actually BLOCKS a sweep (`values: null`) is never
 * represented here: it is the real `CalculationIssue<Q>` itself, embedded in `SweepIssue` —
 * which is why this shape needs no "blocked vs. unbounded" discriminator: blocked never flows
 * through it. The projection to a message is `packages/ui/src/logic/sweepIssueMessage.ts#driverPrerequisiteMessage`
 * (`level: 'warn'`), distinct from `sweepIssueMessage` (`level: 'error'`).
 */
export interface CalculationPrerequisite<Q extends string> {
  readonly output: SweepOutputName;
  readonly missing: readonly Q[];
}
