import type {ExcursionConventionEntryJson} from '../domain/openisdSchema.js';

export type StandardizedExcursion = Readonly<{value: number | null; problem?: string}>;

/** Converts a printed excursion limit to the one-way value used by calculations. */
export function standardizedOneWayExcursion(
  printed: number | null,
  convention: ExcursionConventionEntryJson | undefined,
  field?: 'Xmax' | 'Xlim',
): StandardizedExcursion {
  if (printed === null) return {value: null};
  if ((convention?.state === 'E' || convention?.state === 'C') && convention.value === 'peak-to-peak') return {value: printed / 2};
  if (field !== undefined && (convention === undefined || convention.state === 'N')) {
    return {value: printed, problem: `${field} convention is unknown.`};
  }
  // One-way and legacy-origin figures already carry the one-way number.
  return {value: printed};
}
