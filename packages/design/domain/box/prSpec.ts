import { entryField } from '../cell.js';
import type { Calculatable, Calculated, Clearable, Entered, Precise, Readable, SimpleField, Unsolvable, Writable } from '../cell.js';
import type { PassiveRadiatorSpecsSection, SpecEntryJson } from '../openisdSchema.js';
import type { DqIssue, NamedValue } from '../../engine/index.js';
import { NumberField } from '../../fields/field.js';

/** The names of `PassiveRadiatorSpecsSection`'s spec-entry fields. */
type PassiveRadiatorFieldName = Exclude<keyof PassiveRadiatorSpecsSection, 'Xmax_convention' | 'Xlim_convention'>;

/** One field of a radiator's section, entry-backed like a driver's: absent reads not-available,
 *  `E` reads entered, `C` reads calculated. A typed figure moves no other figure: the box keeps
 *  what was typed. Mms, Cms and Rms not stated are written `C` by
 *  the project's resolve (`OpenIsdPassiveRadiatorSpec.resolve`). */
export function prSpec(
    section: SimpleField<PassiveRadiatorSpecsSection>,
    key: PassiveRadiatorFieldName,
    marks?: () => readonly DqIssue[],
    check?: (value: number, named?: NamedValue) => DqIssue | null,
): Readable<number | null> & Entered & Calculated & Precise & Writable<number> & Clearable & Calculatable<number> & Unsolvable {
    const slot: SimpleField<SpecEntryJson | undefined> = {
        get value() { return section.value[key]; },
        set: (entry) => {
            const {[key]: _removed, ...next} = section.value;
            const conventionKey = key === 'Xmax_m' ? 'Xmax_convention' : key === 'Xlim_m' ? 'Xlim_convention' : null;
            if (conventionKey !== null && entry?.state === 'E' && next[conventionKey]?.state === 'L') {
                delete next[conventionKey];
            }
            section.set(entry === undefined ? next : {...next, [key]: entry});
        },
    };
    // A bad figure is named by its own box ("Passive radiator Mms is 0..."), never as "This value".
    const field = NumberField.BY_KEY.get(key);
    const named = (value: number): NamedValue => ({
        label: `Passive radiator ${field?.fullLabel ?? key}`,
        shown: field === undefined ? String(value) : `${field.toDisplay(value)} ${field.unitLabel()}`.trim(),
    });
    return entryField(slot, key, marks, check === undefined ? undefined : (value) => check(value, named(value)));
}
