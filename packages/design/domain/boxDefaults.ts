/**
 * The starting values a brand-new box is built from. Split out of `openisdSchema.ts` (that file
 * declares data shapes only) — this is logic: WinISD's own defaults for a freshly-created box,
 * and how they compose into a box with nothing designed yet.
 */
import type {
    ChamberJson, OpenISDBoxJson,
    RadiatorDeviceJson, SealedLossesJson, VentedLossesJson, VentJson,
} from './openisdSchema.js';
import {
    DEFAULT_NEW_PROJECT_QA, DEFAULT_NEW_PROJECT_QICL, DEFAULT_NEW_PROJECT_QICLFR, DEFAULT_NEW_PROJECT_QP,
    DEFAULT_NEW_PROJECT_VENTED_QL,
} from '../fields/defaults.js';
import {END_CORRECTION_ONE_FLANGED_END_M, END_CORRECTION_TWO_FREE_ENDS_M} from '../fields/options.js';

// Shared const objects, the starting values a brand-new box is built from. Values are WinISD's
// own defaults for a freshly-created box (packages/design/winisd/winisdProject.ts TEMPLATE:
// Ql=10, Qa=100, Qp=100, Qiclfr=100) — not invented numbers.
//
// Each is `Object.freeze`d so no assignment or mutating call on it can compile or run — see
// packages/design/AGENTS.md "Keep module-scoped state immutable". Every use still SPREADS the
// value (`{ ...NO_VENTED_CHAMBER }`) so the object reaching a project record is always a fresh
// copy, never the shared one.
/** The Box losses dialog's values in WinISD for a new box: Ql 10, Qa 100, Qp 100, Qicl 100 — what
 *  Reset puts back (bugs/BUG_20261005_no-common-ui-field-component.md). */
export const WINISD_BOX_LOSSES = Object.freeze({Ql: DEFAULT_NEW_PROJECT_VENTED_QL, Qa: DEFAULT_NEW_PROJECT_QA, Qp: DEFAULT_NEW_PROJECT_QP, Qicl: DEFAULT_NEW_PROJECT_QICL});

const NO_SEALED_LOSSES: SealedLossesJson = Object.freeze({Ql: DEFAULT_NEW_PROJECT_VENTED_QL, Qa: DEFAULT_NEW_PROJECT_QA});
const NO_VENTED_LOSSES: VentedLossesJson =
    Object.freeze({Ql: DEFAULT_NEW_PROJECT_VENTED_QL, Qa: DEFAULT_NEW_PROJECT_QA, Qp: DEFAULT_NEW_PROJECT_QP});
const NO_VENT: VentJson = Object.freeze({
    shape: 'round',
    width_m: null,
    // Absent, not null (S7-a): a `SpecEntryJson` slot's "not-available" is the key missing.
    // WinISD's default port end correction: TWO FREE ENDS (0.613). The earlier 0.6 matched none
    // of the UI's END_CORRECTION_OPTIONS, so the select rendered blank (BUG_20260912 #10).
    endCorrection_m: END_CORRECTION_TWO_FREE_ENDS_M,
});
/** The vents of a 6th-order bandpass or ABC: WinISD's wizard gives them "One flanged end" (0.732),
 *  not the vented box's two free ends (capture bp6_abc_wizard_defaults). */
const NO_TWO_CHAMBER_VENT: VentJson = Object.freeze({...NO_VENT, endCorrection_m: END_CORRECTION_ONE_FLANGED_END_M});
const NO_SEALED_CHAMBER =
    Object.freeze({volume_m3: 0, losses: NO_SEALED_LOSSES});
const NO_VENTED_CHAMBER: ChamberJson =
    Object.freeze({volume_m3: 0, losses: NO_VENTED_LOSSES});

/** `emptyBoxJson` without the radiator's own record, which only its caller can supply: the value every
 *  required box field starts from, so a loaded record that lacks one can be given it. */
export function emptyBoxFieldsJson(): Omit<OpenISDBoxJson, 'passiveRadiator'> & {passiveRadiator: Omit<OpenISDBoxJson['passiveRadiator'], 'component'>} {
    return {
        boxType: 'sealed',
        sealed: {volume_m3: 0, losses: NO_SEALED_LOSSES},
        vented: {chamber: NO_VENTED_CHAMBER, vent: NO_VENT},
        bandpass4: {rear: NO_SEALED_CHAMBER, front: NO_VENTED_CHAMBER, frontVent: NO_VENT, Qiclfr: DEFAULT_NEW_PROJECT_QICLFR},
        bandpass6: {
            rear: NO_VENTED_CHAMBER,
            front: NO_VENTED_CHAMBER,
            rearVent: NO_TWO_CHAMBER_VENT,
            frontVent: NO_TWO_CHAMBER_VENT,
            Qiclfr: DEFAULT_NEW_PROJECT_QICLFR,
        },
        abc: {
            rear: NO_VENTED_CHAMBER,
            front: NO_VENTED_CHAMBER,
            rearVent: NO_TWO_CHAMBER_VENT,
            frontVent: NO_TWO_CHAMBER_VENT,
            intraVent: NO_TWO_CHAMBER_VENT,
            Qiclfr: DEFAULT_NEW_PROJECT_QICLFR,
        },
        passiveRadiator: {
            volume_m3: 0,
            // tuning_goal_hz/addedMass_kg absent, not null (S7-a): a `SpecEntryJson` slot's
            // "not-available" is the key missing.
            count: 1,
            losses: NO_SEALED_LOSSES,
        },
    };
}

/** A box with nothing designed yet — every box type present and inert, matching the
 *  dormant-data rule (the box holds EVERY box type at once and names which is active, rather
 *  than leaving callers to honour that themselves). */
export function emptyBoxJson(radiator: RadiatorDeviceJson): OpenISDBoxJson {
    const fields = emptyBoxFieldsJson();
    return {...fields, passiveRadiator: {...fields.passiveRadiator, component: radiator}};
}
