import type {DqIssue} from '../../engine/index.js';
import {settlingNullableField, simpleField, type SimpleField} from '../cell.js';

interface VolumeEntry {
    readonly volume_m3: number | null;
    readonly zeroVolumeEntered?: true | undefined;
}

/** Older records use zero for an uninitialised chamber. Mark an explicit zero so it
 *  survives applying starting values after a topology switch. */
export function storedVolume(entered: number | null, fallback: number | null = null): VolumeEntry {
    return {volume_m3: entered ?? fallback, zeroVolumeEntered: entered === 0 ? true : undefined};
}

/** Every editable chamber volume uses this write path. */
export function volumeField<T extends VolumeEntry>(
    chamber: SimpleField<T>, settle: () => number | null, marks: (value: number | null) => DqIssue | null,
) {
    const field = simpleField(() => chamber.value, (next: T) =>
        chamber.set({...next, ...storedVolume(next.volume_m3)}));
    return settlingNullableField(field, 'volume_m3', settle, marks);
}
