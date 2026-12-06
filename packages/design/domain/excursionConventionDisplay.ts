import type {ExcursionConvention, ExcursionConventionEntryJson} from './openisdSchema.js';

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
