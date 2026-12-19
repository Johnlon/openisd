import { NumberField } from '../../fields/field.js';
import type { ProvenanceLetter } from '../cell.js';
import { DRIVER_SPEC_FIELD_NAMES, type NumericDriverSpecFieldName } from './driverSpecFieldName.js';
import type { OpenISDDriver } from './openISDDriver.js';
import type { ExcursionDefault } from '../../engine/index.js';
import { excursionTypeForDisplay, type ExcursionFigure } from '../excursionConventionDisplay.js';

interface DriverExcursionInfo {
    readonly name: ExcursionFigure;
    readonly type: string;
    readonly provenance: ProvenanceLetter;
    readonly warning: string;
    readonly oneWay: string | null;
}

/** One row of the driver summary (the library preview and the Driver tab's Info): a spec field
 *  the driver holds, its value and unit already formatted, and whether it is stated or calculated. */
export interface DriverInfoRow {
    readonly key: NumericDriverSpecFieldName;
    readonly label: string;
    /** The field's tooltip text. */
    readonly title: string;
    readonly value: string;
    readonly unit: string;
    readonly provenance: ProvenanceLetter;
    readonly excursion?: DriverExcursionInfo;
}

/** A spec field with no `NumberField` of its own: its label and tooltip. */
interface RangeLabel {
    readonly label: string;
    readonly title: string;
}

/** The stated frequency range has no `NumberField` of its own; it is shown in Fs's unit. */
const RANGE_FIELDS: Readonly<Partial<Record<NumericDriverSpecFieldName, RangeLabel>>> = Object.freeze({
    freq_low_hz: Object.freeze({label: 'Range from', title: 'Frequency range, low end\nThe lowest frequency the maker states the driver is for.'}),
    freq_high_hz: Object.freeze({label: 'Range to', title: 'Frequency range, high end\nThe highest frequency the maker states the driver is for.'}),
});

const SUMMARY_NUMBER = Object.freeze(new Intl.NumberFormat('en-US', {
    maximumSignificantDigits: NumberField.MIN_SIGNIFICANT,
    useGrouping: false,
}));

/** Keep the field's usual display whenever its shown precision fits the summary. */
function summaryValue(field: NumberField, value: number, precision: number | null): string {
    const shown = field.format(value, precision);
    const mantissa = shown.split('e')[0];
    const digits = mantissa.replace(/\D/g, '').replace(/^0+/, '');
    return digits.length > NumberField.MIN_SIGNIFICANT ? SUMMARY_NUMBER.format(field.toDisplay(value)) : shown;
}

function excursionInfo(driver: OpenISDDriver, name: ExcursionFigure, field: NumberField, fallback?: ExcursionDefault): DriverExcursionInfo {
    const cell = driver.specs[`${name}_m`];
    const type = excursionTypeForDisplay(name, driver.specs.excursionConvention(name), true, fallback, cell.calculated);
    const oneWay = type.value === 'peak-to-peak' ? driver.specs.excursionLimit(name).value : null;
    return {
        name,
        type: type.label,
        provenance: type.provenance,
        warning: type.note,
        oneWay: oneWay === null ? null : summaryValue(field, oneWay, driver.specs.excursionPrecision(name)),
    };
}

/** The summary's first rows, the Thiele/Small set a reader looks for first; every other field
 *  follows in `DRIVER_SPEC_FIELD_NAMES` order. */
const LEADING: readonly NumericDriverSpecFieldName[] = Object.freeze([
    'Fs_hz', 'Qts', 'Qes', 'Qms', 'Re_ohm', 'BL_Tm', 'Le_H', 'Vas_m3', 'Sd_m2', 'Xmax_m', 'Pe_W', 'Znom_ohm', 'SPL_dB', 'EBP_hz',
]);

const ORDER: readonly NumericDriverSpecFieldName[] = Object.freeze([
    ...LEADING,
    ...DRIVER_SPEC_FIELD_NAMES
        .filter((n): n is NumericDriverSpecFieldName => n !== 'VCCon')
        .filter(n => !LEADING.includes(n)),
]);

/** Every numeric spec field `driver` holds, stated or calculated, formatted for display. A field
 *  with no value, or a value of 0 (a loaded 0 is an empty box), is left out. */
export function driverInfoRows(driver: OpenISDDriver, fallback?: ExcursionDefault): DriverInfoRow[] {
    const rows: DriverInfoRow[] = [];
    for (const key of ORDER) {
        const cell = driver.specField(key);
        const v = cell.value;
        if (v === null || !isFinite(v) || v === 0) continue;
        const field = NumberField.BY_KEY.get(key);
        const range = RANGE_FIELDS[key];
        const display = field ?? NumberField.FS_HZ;
        if (field === undefined && range === undefined) {
            throw new Error(`driverInfoRows: no display field for ${key}`);
        }
        rows.push({
            key,
            label: range?.label ?? display.label,
            title: range?.title ?? display.description,
            value: summaryValue(display, v, cell.precision),
            unit: display.unitLabel(),
            provenance: cell.provenance,
            excursion: key === 'Xmax_m' || key === 'Xlim_m'
                ? excursionInfo(driver, key === 'Xmax_m' ? 'Xmax' : 'Xlim', display, fallback)
                : undefined,
        });
    }
    return rows;
}
