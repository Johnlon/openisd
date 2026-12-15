import type {ExcursionConvention, ExcursionConventionEntryJson} from './openisdSchema.js';
import type {ExcursionDefault} from '../engine/index.js';
import type {ProvenanceLetter} from './cell.js';
import {excursionConventionForCalculation} from './excursionConventionEntry.js';

export type ExcursionFigure = 'Xmax' | 'Xlim';

export const EXCURSION_TYPES = [
    {value: '', label: ''},
    {value: 'peak-to-peak', label: 'Peak-to-peak'},
    {value: 'one-way', label: 'One-way'},
] as const satisfies readonly {value: ExcursionConvention | ''; label: string}[];

export const LEGACY_EXCURSION_NOTE = '(old file: used as one-way)';

export function excursionType(entry: ExcursionConventionEntryJson | undefined): (typeof EXCURSION_TYPES)[number] {
    if (entry?.state === 'L') return EXCURSION_TYPES[2];
    if (entry?.state === 'E' || entry?.state === 'C') {
        return entry.value === 'peak-to-peak' ? EXCURSION_TYPES[1] : EXCURSION_TYPES[2];
    }
    return EXCURSION_TYPES[0];
}

export function excursionTypeNote(figure: ExcursionFigure, entry: ExcursionConventionEntryJson | undefined): string {
    if (entry?.state === 'L') return LEGACY_EXCURSION_NOTE;
    return entry === undefined || entry.state === 'N' ? `${figure} type is not stated.` : '';
}

/** The type as shown in a read-only view: the label, or the old-file note for a legacy entry. */
export function excursionTypeShown(entry: ExcursionConventionEntryJson | undefined): string {
    return entry?.state === 'L' ? LEGACY_EXCURSION_NOTE : excursionType(entry).label;
}

export function excursionTypeForDisplay(
    figure: ExcursionFigure,
    stored: ExcursionConventionEntryJson | undefined,
    hasValue: boolean,
    fallback: ExcursionDefault = 'not-stated',
    calculated = false,
): {value: ExcursionConvention | ''; label: string; provenance: ProvenanceLetter; note: string} {
    const entry = excursionConventionForCalculation(stored, calculated);
    if (hasValue && fallback !== 'not-stated' && (entry === undefined || entry.state === 'N')) {
        const {label} = fallback === 'peak-to-peak' ? EXCURSION_TYPES[1] : EXCURSION_TYPES[2];
        return {value: fallback, label, provenance: 'C', note: `${figure} uses the app default.`};
    }
    return {
        value: excursionType(entry).value,
        label: excursionType(entry).label || 'Not stated',
        provenance: entry?.state === 'E' || entry?.state === 'C' ? entry.state : 'N',
        note: excursionTypeNote(figure, entry),
    };
}
