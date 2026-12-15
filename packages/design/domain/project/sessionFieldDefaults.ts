/**
 * The value each field a stored project must hold is given when the file's own cannot be read
 * (a text where a number belongs, or the key missing). Without one, the loader can only remove the
 * field's parent, and then that parent's parent, until the whole project is refused.
 */
import {emptyBoxFieldsJson} from '../boxDefaults.js';
import {DEFAULT_ALFAVC_PER_K, DEFAULT_SOURCE_RESISTANCE_OHM, DEFAULT_VC_TEMP_RISE_K} from '../../fields/defaults.js';
import type {DefaultAt, FieldPath} from '../schemaRepair.js';

/** One project state's required fields at the values a new project starts with. The driver and the
 *  radiator records are absent: nothing can stand in for the device the file names. */
const PROJECT_DEFAULTS: unknown = Object.freeze({
    driverEmbedding: {
        nDrivers: 1,
        vcTempRise_K: DEFAULT_VC_TEMP_RISE_K,
        Rs_ohm: DEFAULT_SOURCE_RESISTANCE_OHM,
        driverAddedMass_kg: 0,
        loading: 'standard',
        alfaVC_per_K: DEFAULT_ALFAVC_PER_K,
    },
    box: emptyBoxFieldsJson(),
    environment: {},
    signal: {},
    meta: {name: '', creator: '', created: '', modified: '', description: ''},
    filters: {filters: []},
    advanced: {
        forceFlatResponse: false,
        useTransmissionLinePortModel: false,
        rgAtDriverSide: false,
        circuitModel: 'winisd',
        splGraphIsXmaxLimited: false,
    },
    charts: {},
});

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The default for the field at `path` of a stored project session, or null where it has none. */
export const sessionFieldDefault: DefaultAt = (path: FieldPath) => {
    const [layer, ...rest] = path;
    if (path.length === 1) {
        if (layer === 'label') return {value: ''};
        // An unsaved layer that cannot be read is dropped: the saved design opens without it.
        return layer === 'edited' ? {value: null} : null;
    }
    if (layer !== 'saved' && layer !== 'edited') return null;
    // A box type this build does not know names a design it cannot hold: no other type stands in for it.
    if (layer === 'saved' && rest.length === 2 && rest[0] === 'box' && rest[1] === 'boxType') return 'refuse';
    // A chamber volume that cannot be read is left blank: the field shows it as missing, where a
    // number would be a volume the file never stated.
    if (rest[rest.length - 1] === 'volume_m3') return {value: null};
    let here: unknown = PROJECT_DEFAULTS;
    for (const key of rest) {
        if (!isRecord(here) || typeof key !== 'string' || !(key in here)) return null;
        here = here[key];
    }
    return {value: here};
};
