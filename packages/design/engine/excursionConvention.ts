import type {ExcursionConventionEntryJson} from '../domain/openisdSchema.js';
import type {AppSettings, ExcursionDefault} from './appSettings.js';

export type StandardizedExcursion = Readonly<{value: number | null; problem?: string}>;

/** Converts a printed excursion limit to the one-way value used by calculations. */
export function standardizedOneWayExcursion(
  printed: number | null,
  convention: ExcursionConventionEntryJson | undefined,
  field?: 'Xmax' | 'Xlim',
  fallback: ExcursionDefault = 'not-stated',
): StandardizedExcursion {
  if (printed === null) return {value: null};
  if ((convention?.state === 'E' || convention?.state === 'C') && convention.value === 'peak-to-peak') return {value: printed / 2};
  if (convention === undefined || convention.state === 'N') {
    if (fallback === 'peak-to-peak') return {value: printed / 2};
    if (fallback === 'not-stated' && field !== undefined) {
      return {value: printed, problem: `${field} convention is unknown.`};
    }
  }
  // One-way and legacy-origin figures already carry the one-way number.
  return {value: printed};
}

export function excursionLimitWithSettings(settings?: AppSettings) {
  return (printed: number | null, convention: ExcursionConventionEntryJson | undefined, field?: 'Xmax' | 'Xlim') =>
    standardizedOneWayExcursion(printed, convention, field, settings?.defaultExcursionConvention?.());
}

export type ExcursionLimit = ReturnType<typeof excursionLimitWithSettings>;
