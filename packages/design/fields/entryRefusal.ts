/** Numeric entry rules and refusal messages in the field's current unit. */
import {NumberField, type ValueFloor} from './field.js';

export const missingVentAreaText = 'Set the vent diameter, or the width and height for a slotted vent.';

export function negativeVentLengthText(length_m: number, unitToken?: string): string {
  const field = NumberField.VENT_L_CM;
  const shown = field.formatStored(length_m, null, unitToken, undefined, true);
  return `${field.label} ${shown} ${field.unitLabel(unitToken)} is below zero.`;
}

/** What a box knows about the values it accepts. `min`/`max` are SI; `show` renders an SI value
 *  in the box's current unit, unit symbol excluded. */
export interface EntryBounds {
  readonly label: string;
  readonly unit: string;
  readonly floor: ValueFloor;
  readonly min: number;
  readonly max: number | undefined;
  /** The field's own sentence on why a value below `min` is refused (`NumberField.minimumReason`). */
  readonly minimumReason: string | undefined;
  readonly show: (si: number) => string;
}

/** What was typed: text the browser could not read as a number, or a number already in SI. */
export type Entry =
  | { readonly kind: 'not-a-number' }
  | { readonly kind: 'number'; readonly si: number };

/** The lowest value the floor and `min` together allow, and whether it is itself allowed. */
function lowerBound(b: Pick<EntryBounds, 'floor' | 'min'>): { readonly value: number; readonly inclusive: boolean } {
  if (b.floor === 'positive' && b.min <= 0) return { value: 0, inclusive: false };
  return { value: b.floor === 'non-negative' ? Math.max(0, b.min) : b.min, inclusive: true };
}

/** What makes a typed SI value unacceptable, independent of its display unit. */
export function numberEntryProblem(floor: ValueFloor, limits: Pick<EntryBounds, 'min' | 'max'>, si: number): 'non-finite' | 'below' | 'above' | null {
  if (!Number.isFinite(si)) return 'non-finite';
  const lo = lowerBound({floor, min: limits.min});
  if (lo.inclusive ? si < lo.value : si <= lo.value) return 'below';
  if (limits.max !== undefined && si > limits.max) return 'above';
  return null;
}

/** Zero in the box's unit: "0", or where the unit starts elsewhere the number zero is ("-273.15" for
 *  0 K shown in °C), so a temperature floor never reads "above 0 °C". */
function zeroIn(b: EntryBounds): string {
  const zero = b.show(0);
  return Number(zero) === 0 ? '0' : zero;
}

/** A shown limit without trailing zeros on a whole number: "100.00" reads "100", "0.10" stays. */
const tidy = (shown: string): string => shown.replace(/\.0+$/, '');

/** State the limits once, with the unit at the end. */
function allowedRange(b: EntryBounds): string {
  const u = b.unit === '' ? '' : ` ${b.unit}`;
  const lo = lowerBound(b);
  // A ceiling of the largest double is a field saying it has none (Qes): no number is named.
  const max = b.max === Number.MAX_VALUE ? undefined : b.max;
  if (lo.inclusive && max !== undefined) return `between ${tidy(b.show(lo.value))} and ${tidy(b.show(max))}${u}`;
  const floor = lo.inclusive ? `at least ${tidy(b.show(lo.value))}` : `greater than ${zeroIn(b)}`;
  return `${floor}${max === undefined ? '' : ` and at most ${tidy(b.show(max))}`}${u}`;
}

/** '' when the number is in range; otherwise one short sentence stating what the box accepts, with the limit said once and no full stop. */
export function entryRefusal(b: EntryBounds, entry: Entry): string {
  const problem = entry.kind === 'number' ? numberEntryProblem(b.floor, b, entry.si) : 'not-a-number';
  if (problem === null) return '';
  const must = `must be ${allowedRange(b)}`;
  if (problem === 'not-a-number') return `${b.label} is not a number. It ${must}`;
  if (problem === 'non-finite') return `${b.label} must be a finite number. It ${must}`;
  const why = problem === 'below' && b.minimumReason !== undefined ? `. ${b.minimumReason}` : '';
  return `${b.label} ${must}${why}`;
}
