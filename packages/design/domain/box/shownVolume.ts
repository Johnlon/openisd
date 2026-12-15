import {NumberField} from '../../fields/field.js';

/** A box volume as the Box tab shows it: the number in the box's unit, then the unit ("-1 L"). Blank for no volume. */
export function shownVolume(volume_m3: number | null): string {
    if (volume_m3 === null) return '';
    const field = NumberField.BOX_VB_L;
    return `${field.toDisplay(volume_m3)} ${field.unitLabel()}`.trim();
}
