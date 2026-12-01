import {type Engine} from '../../engine/index.js';
import type { Air, BoxType, DqIssue, DriveLoad, SealedParams, VentedAlignment } from '../../engine/index.js';
import { CalculatedFieldImpl, DerivableFieldImpl, DualWriteFieldImpl, absentCell, enteredCell, calculatedCell, defaultedField, entryField, focus, pairedField, simpleField } from '../cell.js';
import type { Clearable, Entered, Precise, Readable, SimpleField, Writable } from '../cell.js';
import type { SealedLosses } from '../losses.js';
import { WINISD_BOX_LOSSES } from '../boxDefaults.js';
import type { OpenISDBoxJson, SpecEntryJson } from '../openisdSchema.js';
import { OpenISDDriverEmbedded } from '../driver/openISDDriverEmbedded.js';
import { OpenISDPassiveRadiatorEmbedded } from '../passiveRadiator/openISDPassiveRadiatorEmbedded.js';
import { OpenISDPassiveRadiatorStandalone } from '../passiveRadiator/openISDPassiveRadiatorStandalone.js';
import { NumberField } from '../../fields/field.js';
import { DEFAULT_SEALED_QTC } from '../../fields/defaults.js';
import { DEFAULT_VENTED_ALIGNMENT } from '../../fields/options.js';
import { displayedHalfWidth } from '../precision.js';
import { groupDq } from '../project/groupDq.js';
import type { ProjectIssues } from '../project/projectIssues.js';
import type { AbcBox } from './abcBox.js';
import type { Bandpass4Box } from './bandpass4Box.js';
import type { Bandpass6Box } from './bandpass6Box.js';
import { boxLossInput } from './boxLossInput.js';
import type { Box, BoxLossGroup, LossChamber, TuningField, VentGroup, VentPort } from './box.js';
import type { Vent } from '../vent.js';
import type { PassiveRadiatorBox } from './passiveRadiatorBox.js';
import type { SealedBox } from './sealedBox.js';
import { SealedLossesWindow } from './sealedLossesWindow.js';
import { STARTING_ABC_INTRA_VENT_LENGTH_M, STARTING_SHARED_VOLUME_M3, startingChambersOf } from './startingChambers.js';
import {volumeField} from './volumeEntry.js';
import { VentWindow, type VentStart } from './ventWindow.js';
import type { VentedBox } from './ventedBox.js';
import { VentedChamberWindow } from './ventedChamberWindow.js';
import { VentedLossesWindow } from './ventedLossesWindow.js';

/** Starting values a box type gets the first time it is used with nothing entered — what the New
 *  Project wizard writes for a fresh project of that type (`applyStartingValues`). */
const STARTING = Object.freeze({
    /** Sealed: the volume for the flat (Butterworth) alignment. */
    sealedQtc: DEFAULT_SEALED_QTC,
    /** Vented: the quasi-Butterworth design. */
    ventedAlignment: DEFAULT_VENTED_ALIGNMENT,
    ventDiameter_m: 0.05,
    /** A slotted vent: width the driver's diaphragm diameter when known, else this; height flat. */
    ventSlotWidth_m: 0.1,
    ventSlotHeight_m: 0.03,
    /** Passive radiator and bandpass4 rear chamber. */
    /** Bandpass6 and ABC, as WinISD's wizard writes them (capture bp6_abc_wizard_defaults): a
     *  30 L rear chamber at 35 Hz, a 20 L front chamber at 25 Hz, round vents 102 mm across, and an
     *  ABC connecting vent 50 mm long. */
    twoPortVentDiameter_m: 0.102,
    abcIntraVentLength_m: STARTING_ABC_INTRA_VENT_LENGTH_M,
    /** A chart-ready radiator (BUG_20260912: Fh must resolve instead of "--"), named so it reads
     *  as a stand-in, never a spec sheet: Sd the driver's own when known, Xmax
     *  twice the driver's — a radiator has no motor, so it needs more excursion than the driver. */
    radiatorBrand: 'Placeholder',
    radiatorModel: 'Dummy PR',
    radiatorQms: 5,
    radiatorSd_m2: 0.02,
    radiatorXmaxMultiple: 2,
    radiatorCms_m_per_N: 0.0005,
    radiatorMms_kg: 0.05,
} as const);

/** A chamber's tuning target and its vent's length as the pair they are: entering one writes it
 *  and clears the other in `commit`'s single record write, so no resolve runs between. Clearing the
 *  entered member keeps the other at its value as E. */
function ventTuningPair(
    commit: (tuning: SpecEntryJson | undefined, length: SpecEntryJson | undefined) => void,
    tuningEntry: TuningField, lengthEntry: TuningField,
): {readonly tuning: TuningField; readonly length: TuningField} {
    const tuning: TuningField = pairedField((entry) => commit(entry, undefined), tuningEntry, () => length, null, displayedHalfWidth(NumberField.VENT_L_CM));
    const length: TuningField = pairedField((entry) => commit(undefined, entry), lengthEntry, () => tuning, null, displayedHalfWidth(NumberField.BOX_FB_HZ));
    return {tuning, length};
}

/** A slotted vent's starting width: the driver's diaphragm diameter when known. */
function startSlotWidth(driverDd_m: number | null): number {
    return driverDd_m !== null && driverDd_m > 0 ? driverDd_m : STARTING.ventSlotWidth_m;
}

/** Fill the geometry pair a vent's `shape` uses, where unset. */
function startVentGeometry(vent: Vent, driverDd_m: number | null, roundDiameter_m: number = STARTING.ventDiameter_m): void {
    if (vent.shape.value === 'slotted') {
        if (vent.width_m.value === null) vent.width_m.set(startSlotWidth(driverDd_m));
        if (vent.height_m.value === null) vent.height_m.set(STARTING.ventSlotHeight_m);
    } else if (vent.diameter_m.value === null) {
        vent.diameter_m.set(roundDiameter_m);
    }
}

/**
 * The box, as a window onto its slice of the project record — AND holding a reference to the
 * containing `OpenISDProject` itself.
 *
 * The project reference is what lets a component answer a question that spans siblings. Fc is
 * the case in point: it depends on the box's volume AND on the driver's Fs/Sd/Cms, and the box
 * cannot see the driver on its own. An earlier version had the project inject a
 * `SealedResonanceFn` callback instead — one bespoke hole punched for one calculation, which
 * would need another hole for the next cross-component question (a vent's air mass needs the
 * environment; a PR's tuning needs the box volume it sits in). Holding the project answers all
 * of them at once.
 *
 * A box is ALWAYS part of a project, so the reference is mandatory and never null. That is not
 * true of a driver — one can be standalone (a My Drivers entry, a bundle row, a `detach()`ed
 * copy) — which is why `OpenISDDriver` does NOT take a project. Making it take one would force
 * every standalone driver to invent a project it is not part of.
 *
 * The box reaches the driver through its PUBLIC surface (`project.driver.Fs_hz.value`), never
 * through the record — the privacy rule holds inside the module too.
 */
/** A volume already stated. Blank, or the 0 an unused box type's
 *  record holds, is not — `applyStartingValues` fills those. */
function isStated(volume_m3: number | null, zeroVolumeEntered?: true): boolean {
    return volume_m3 !== null && (volume_m3 !== 0 || zeroVolumeEntered === true);
}

/** The Box losses popup of a two-chamber box: one set per chamber, as WinISD gives each chamber
 *  panel its own Advanced-> losses. Both sets carry the box's one Qiclfr. */
function chamberLossGroups(
    issues: Engine['issues'],
    rear: SealedLosses, rearQp: (SimpleField<number> & Clearable) | null,
    front: SealedLosses, frontQp: SimpleField<number> & Clearable,
    Qicl: SimpleField<number> & Clearable,
): readonly BoxLossGroup[] {
    return [
        lossGroup(issues, 'rear', 'Rear chamber', rear.Ql, rear.Qa, rearQp, Qicl),
        lossGroup(issues, 'front', 'Front chamber', front.Ql, front.Qa, frontQp, Qicl),
    ];
}

type LossSlot = SimpleField<number> & Clearable;

/** One loss set with the warning each of its stated losses carries. */
function lossGroup(
    issues: Engine['issues'], chamber: LossChamber, heading: string | null,
    Ql: LossSlot, Qa: LossSlot, Qp: LossSlot | null, Qicl: LossSlot | null,
): BoxLossGroup {
    const dq = (key: 'Ql' | 'Qa' | 'Qp' | 'Qicl', slot: LossSlot | null): readonly DqIssue[] =>
        slot === null ? [] : boxLossInput(issues, key, slot.value).dq;
    return {
        chamber, heading, Ql, Qa, Qp, Qicl,
        dq: {Ql: dq('Ql', Ql), Qa: dq('Qa', Qa), Qp: dq('Qp', Qp), Qicl: dq('Qicl', Qicl)},
    };
}

/** What the project builds its box with, besides the lens onto its `box` slot: each is resolved at CALL time where it is a
 *  closure, because it lives on the project, not the box. */
export interface OpenISDBoxParts {
    readonly driver: OpenISDDriverEmbedded;
    readonly engine: Engine;
    /** The amplifier's source impedance `Rg`, which loads the driver's Qts the way WinISD's readout does, and the driver
     *  count and loading that scale its Vas. */
    readonly load: () => DriveLoad;
    readonly issues: () => ProjectIssues;
    readonly ventTuningExtra: () => DqIssue | null;
    /** The project's own resolved air. */
    readonly air: () => Air;
    /** Whether "Chart from Fs, Vas, Qms (WinISD's way)" is ticked on the project (QO539). */
    readonly chartFromFsVasQms: () => boolean;
}

export class OpenISDBox implements Box {
    readonly boxType: SimpleField<BoxType>;

    readonly sealed: SealedBox;
    readonly vented: VentedBox;
    readonly bandpass4: Bandpass4Box;
    readonly bandpass6: Bandpass6Box;
    readonly abc: AbcBox;
    readonly passiveRadiator: PassiveRadiatorBox;

    /** The driver this box loads, read through its PUBLIC field surface — never its record. A
     *  chamber's resonance depends on the driver, and this is the only thing the box needs it for. */
    readonly #record: SimpleField<OpenISDBoxJson>;
    readonly #driver: OpenISDDriverEmbedded;
    /** The one calculation surface. Injected, never constructed here. */
    readonly #engine: Engine;
    /** What the project loads its driver with, resolved at CALL time: the amplifier's source impedance `Rg`, which loads the driver's Qts the way WinISD's readout does, and the driver count and loading
     *  that scale its Vas. A PARAMETER rather than a record field: it lives on the project's driverEmbedding,
     *  which the box does not own. */
    readonly #load: () => DriveLoad;
    /** The project's own resolved air, injected: the starting radiator's Vas is worked out in it. */
    readonly #air: () => Air;
    /** Whether "Chart from Fs, Vas, Qms (WinISD's way)" is ticked on the project (QO539). */
    readonly #chartFromFsVasQms: () => boolean;

    private constructor(lens: SimpleField<OpenISDBoxJson>, parts: OpenISDBoxParts) {
        const {driver, engine, load, issues, ventTuningExtra, air, chartFromFsVasQms} = parts;
        this.#chartFromFsVasQms = chartFromFsVasQms;
        this.#record = lens;
        this.#driver = driver;
        this.#engine = engine;
        this.#load = load;
        this.#air = air;
        const boxType = focus(lens, 'boxType');
        this.boxType = simpleField(() => boxType.value, (type) => {
            boxType.set(type);
            this.applyStartingValues();
        });

        // The project's own resolved air, injected — the driver's OWN c_m_per_s/roo_kg_per_m3
        // are display-only and feed nothing (BUG_20260924_driver-solve-and-sweep-use-different-
        // air-models.md). Every vent/PR window below reads this same closure rather than each
        // computing its own reference-condition fallback.

        // Every port, in any box type, settles a cleared dimension to the starting port rather
        // than going blank.
        const ventStart: VentStart = {
            slotWidth_m: () => startSlotWidth(driver.specs.Dd_m.value),
        };

        const sealedLens = focus(lens, 'sealed');
        const sealedVolumeStored = volumeField(sealedLens, () => null, (v) => engine.issues.requiredPositiveIssue('Box volume', v, 'alignment'));
        const sealedLosses = new SealedLossesWindow(focus(sealedLens, 'losses'));
        const sealedQtcEntry = entryField(focus(sealedLens, 'Qtc'), 'q_tc', () => groupDq(issues().sealed));
        const sealedFscEntry = entryField(focus(sealedLens, 'Fsc'), 'resonance_hz');
        // Vb, Fsc and Qtc each fix the other two for a driver, so exactly one of them is entered (E) and the
        // other two are calculated (C). The entered one is stored; Vb is calculated from an entered Qtc or Fsc
        // when none is stated. Entering one drops the others' entries. Clearing the entered Qtc or Fsc makes
        // Vb E at its current value; clearing the entered Vb makes Qtc E at its current value
        // (docs/design/FIELD_CLEAR_RULE.md).
        const sealedVolume = new DerivableFieldImpl<number>(
            () => {
                const stated = sealedVolumeStored.value;
                if (stated === null) {
                    const calc = this.#sealedVolumeFromQtcOrFsc(sealedQtcEntry, sealedFscEntry, sealedLosses);
                    if (calc !== null) return calculatedCell<number | null>('volume_m3', calc);
                }
                const issue = engine.issues.requiredPositiveIssue('Box volume', stated, 'alignment');
                const marks = issue ? [issue] : undefined;
                return stated === null
                    ? absentCell<number>('volume_m3', marks)
                    : enteredCell<number | null>('volume_m3', stated, marks, sealedVolumeStored.precision);
            },
            {
                entered: (v: number) => {
                    sealedQtcEntry.clear();
                    sealedFscEntry.clear();
                    sealedVolumeStored.set(v);
                },
                clear: () => {
                    const qtc = sealedQtcEntry.value;
                    if (sealedVolumeStored.value !== null && qtc !== null) sealedQtcEntry.set(qtc, sealedQtcEntry.precision ?? displayedHalfWidth(NumberField.BOX_QTC_VALUE));
                    sealedFscEntry.clear();
                    sealedVolumeStored.clear();
                },
            },
        );
        // Clearing the entered Qtc or Fsc hands the entry to Vb, at the value Vb has now.
        const handEntryToVolume = (entry: {readonly entered: boolean; clear(): void}): void => {
            const vb = sealedVolume.value;
            if (entry.entered && vb !== null) sealedVolumeStored.set(vb, sealedVolume.precision ?? displayedHalfWidth(NumberField.BOX_VB_L));
            entry.clear();
        };
        const sealedQtc = new DualWriteFieldImpl<number>(() => sealedQtcEntry, {
            entered: (v, precision) => {
                sealedVolumeStored.clear();
                sealedFscEntry.clear();
                sealedQtcEntry.set(v, precision);
            },
            clear: () => handEntryToVolume(sealedQtcEntry),
            calculated: (v, precision) => sealedQtcEntry.setCalculated(v, undefined, precision),
            dq: (list) => sealedQtcEntry.setDq(list),
            notAvailable: () => sealedQtcEntry.setNotAvailable(),
        });
        const sealedFsc = new DerivableFieldImpl<number>(
            () => {
                if (sealedFscEntry.entered) return sealedFscEntry;
                const v = this.#sealedResonance(sealedVolume.value, sealedLosses, 'lossy')?.Fsc ?? null;
                return v === null ? absentCell<number>('resonance_hz') : calculatedCell<number | null>('resonance_hz', v);
            },
            {
                entered: (v, precision) => {
                    sealedVolumeStored.clear();
                    sealedQtcEntry.clear();
                    sealedFscEntry.set(v, precision);
                },
                clear: () => handEntryToVolume(sealedFscEntry),
            },
        );
        this.sealed = {
            volume_m3: sealedVolume,
            resonance_hz: sealedFsc,
            q_tc: sealedQtc,
            losses: sealedLosses,
            alignmentQtc: volume => this.#sealedResonance(volume, sealedLosses, 'lossy')?.Qtc ?? null,
            alignmentVolume: (targetQtc, winisdPicker) => this.#sealedAlignmentVolume(targetQtc, sealedLosses, winisdPicker),
        };

        const ventedLens = focus(lens, 'vented');
        const ventedChamber = focus(ventedLens, 'chamber');
        const ventedVentLens = focus(ventedLens, 'vent');
        const ventedTuningEntry = entryField(focus(ventedChamber, 'tuning_goal_hz'), 'tuning_goal_hz', () => {
            const dq = groupDq(issues().vent);
            const extra = ventTuningExtra();
            return extra === null ? dq : [...dq, extra];
        });
        const ventedLengthEntry = entryField(focus(ventedVentLens, 'length_m'), 'length_m', () => groupDq(issues().vent));
        const commitVentedPair = (tuning: SpecEntryJson | undefined, length: SpecEntryJson | undefined): void => {
            const cur = ventedLens.value;
            ventedLens.set({
                ...cur,
                chamber: { ...cur.chamber, tuning_goal_hz: tuning },
                vent: { ...cur.vent, length_m: length },
            });
        };
        const ventedTuningField = pairedField((entry) => commitVentedPair(entry, undefined), ventedTuningEntry, () => ventedLengthField, null, displayedHalfWidth(NumberField.VENT_L_CM));
        const ventedLengthField = pairedField((entry) => commitVentedPair(undefined, entry), ventedLengthEntry, () => ventedTuningField, null, displayedHalfWidth(NumberField.BOX_FB_HZ));
        // A cleared port dimension settles to the starting port.
        const ventWindow = new VentWindow(ventedVentLens, engine.vent, air, ventedLengthField, ventStart);
        this.vented = {
            // The plausibility mark is computed at READ time, not stored: a mandatory volume field
            // has no `setDq` for a resolve to write through, and the band it is judged against is an
            // application setting the user can change under an already-open project. Reading it
            // now is what makes a Settings edit land without the record being rewritten.
            volume_m3: volumeField(ventedChamber, () => this.#ventedAlignmentVolume(), (v) => {
                // Only the ACTIVE box type has a design to judge. Every other box's record sits
                // at its schema default (a 0 m³ vented chamber under a sealed project), which is
                // not an implausible design — it is no design. The resolve cascade draws the
                // same line, solving the vent only for the box type in play.
                if (lens.value.boxType !== 'vented') return null;
                if (v === null) return engine.issues.requiredPositiveIssue('Box volume', v, 'alignment');
                return engine.vented.volumeIssue(v);
            }),
            tuning_goal_hz: ventedTuningField,
            vent: ventWindow,
            losses: new VentedLossesWindow(focus(ventedChamber, 'losses')),
        };

        const bp4 = focus(lens, 'bandpass4');
        const bp4Rear = focus(bp4, 'rear');
        const bp4RearLosses = new SealedLossesWindow(focus(bp4Rear, 'losses'));
        const bp4Front = focus(bp4, 'front');
        const bp4FrontTuningEntry = entryField(focus(bp4Front, 'tuning_goal_hz'), 'tuning_goal_hz', () => groupDq(issues().vent));
        const bp4FrontVentLens = focus(bp4, 'frontVent');
        const bp4FrontLengthEntry = entryField(focus(bp4FrontVentLens, 'length_m'), 'length_m', () => groupDq(issues().vent));
        const commitBp4FrontPair = (tuning: SpecEntryJson | undefined, length: SpecEntryJson | undefined): void => {
            const cur = bp4.value;
            bp4.set({
                ...cur,
                front: { ...cur.front, tuning_goal_hz: tuning },
                frontVent: { ...cur.frontVent, length_m: length },
            });
        };
        const bp4FrontPair = ventTuningPair(commitBp4FrontPair, bp4FrontTuningEntry, bp4FrontLengthEntry);
        const bp4FrontVent = new VentWindow(bp4FrontVentLens, engine.vent, air, bp4FrontPair.length, ventStart);
        this.bandpass4 = {
            chambers: {
                // rear is SEALED — no port, so no `vents.rear`, and a read-only calculated
                // `resonance_hz()` (WinISD's "Frc") stands in for the tuning it cannot be given.
                rear: {
                    volume_m3: volumeField(bp4Rear, () => startingChambersOf('bandpass4').rearVolume_m3, (v) => engine.issues.requiredPositiveIssue('Rear chamber volume', v)),
                    // LOSSLESS here, unlike the plain sealed box above, because that is what
                    // WinISD itself writes for a bandpass4 rear chamber. Two goldens written by
                    // the same winisd.exe 89 seconds apart with the identical driver, identical
                    // Vr=0.02 and identical Qlr/Qar, differing only in BType: sealed-small.wpr
                    // carries the LOSSY Fr=61.267…, bandpass4.wpr the LOSSLESS Fr=58.3392371416399
                    // (= Fs·√(1+Vas/Vr), matched to 13 significant figures). The rear chamber's
                    // damping is already carried by Qlr/Qar in the bandpass circuit.
                    resonance_hz: new CalculatedFieldImpl<number | null>(() => {
                        const v = this.#sealedResonance(
                            focus(bp4Rear, 'volume_m3').value, bp4RearLosses, 'lossless')?.Fsc ?? null;
                        return v === null
                            ? absentCell<number>('resonance_hz')
                            : calculatedCell<number | null>('resonance_hz', v);
                    }),
                    // Same lossless chamber model as Frc above, so Qtc = Qts·√(1+Vas/Vr).
                    q_tc: new CalculatedFieldImpl<number | null>(() => {
                        const v = this.#sealedResonance(
                            focus(bp4Rear, 'volume_m3').value, bp4RearLosses, 'lossless')?.Qtc ?? null;
                        return v === null
                            ? absentCell<number>('q_tc')
                            : calculatedCell<number | null>('q_tc', v);
                    }),
                    losses: bp4RearLosses,
                },
                // front's volume is a Field, consistent with the rear chamber.
                front: {
                    volume_m3: volumeField(bp4Front, () => startingChambersOf('bandpass4').frontVolume_m3, (v) => engine.issues.requiredPositiveIssue('Front chamber volume', v)),
                    tuning_goal_hz: bp4FrontPair.tuning,
                    losses: new VentedLossesWindow(focus(bp4Front, 'losses')),
                },
            },
            vents: {front: bp4FrontVent},
            Qiclfr: defaultedField(focus(bp4, 'Qiclfr'), WINISD_BOX_LOSSES.Qicl),
        };

        const bp6 = focus(lens, 'bandpass6');
        const bp6Rear = focus(bp6, 'rear');
        const bp6Front = focus(bp6, 'front');
        const bp6RearVent = focus(bp6, 'rearVent');
        const bp6FrontVent = focus(bp6, 'frontVent');
        const bp6RearPair = ventTuningPair(
            (tuning, length) => { const cur = bp6.value; bp6.set({...cur, rear: {...cur.rear, tuning_goal_hz: tuning}, rearVent: {...cur.rearVent, length_m: length}}); },
            entryField(focus(bp6Rear, 'tuning_goal_hz'), 'tuning_goal_hz', () => groupDq(issues().rearVent)),
            entryField(focus(bp6RearVent, 'length_m'), 'length_m', () => groupDq(issues().rearVent)));
        const bp6FrontPair = ventTuningPair(
            (tuning, length) => { const cur = bp6.value; bp6.set({...cur, front: {...cur.front, tuning_goal_hz: tuning}, frontVent: {...cur.frontVent, length_m: length}}); },
            entryField(focus(bp6Front, 'tuning_goal_hz'), 'tuning_goal_hz', () => groupDq(issues().vent)),
            entryField(focus(bp6FrontVent, 'length_m'), 'length_m', () => groupDq(issues().vent)));
        this.bandpass6 = {
            chambers: {
                rear: new VentedChamberWindow(bp6Rear, bp6RearPair.tuning, 'Rear chamber volume', engine.issues, () => startingChambersOf('bandpass6').rearVolume_m3),
                front: new VentedChamberWindow(bp6Front, bp6FrontPair.tuning, 'Front chamber volume', engine.issues, () => startingChambersOf('bandpass6').frontVolume_m3),
            },
            vents: {
                rear: new VentWindow(bp6RearVent, engine.vent, air, bp6RearPair.length, ventStart),
                front: new VentWindow(bp6FrontVent, engine.vent, air, bp6FrontPair.length, ventStart),
            },
            Qiclfr: defaultedField(focus(bp6, 'Qiclfr'), WINISD_BOX_LOSSES.Qicl),
        };

        const abc = focus(lens, 'abc');
        const abcRear = focus(abc, 'rear');
        const abcFront = focus(abc, 'front');
        const abcRearVent = focus(abc, 'rearVent');
        const abcFrontVent = focus(abc, 'frontVent');
        const abcRearPair = ventTuningPair(
            (tuning, length) => { const cur = abc.value; abc.set({...cur, rear: {...cur.rear, tuning_goal_hz: tuning}, rearVent: {...cur.rearVent, length_m: length}}); },
            entryField(focus(abcRear, 'tuning_goal_hz'), 'tuning_goal_hz', () => groupDq(issues().rearVent)),
            entryField(focus(abcRearVent, 'length_m'), 'length_m', () => groupDq(issues().rearVent)));
        const abcFrontPair = ventTuningPair(
            (tuning, length) => { const cur = abc.value; abc.set({...cur, front: {...cur.front, tuning_goal_hz: tuning}, frontVent: {...cur.frontVent, length_m: length}}); },
            entryField(focus(abcFront, 'tuning_goal_hz'), 'tuning_goal_hz', () => groupDq(issues().vent)),
            entryField(focus(abcFrontVent, 'length_m'), 'length_m', () => groupDq(issues().vent)));
        this.abc = {
            chambers: {
                rear: new VentedChamberWindow(abcRear, abcRearPair.tuning, 'Rear chamber volume', engine.issues, () => startingChambersOf('abc').rearVolume_m3),
                front: new VentedChamberWindow(abcFront, abcFrontPair.tuning, 'Front chamber volume', engine.issues, () => startingChambersOf('abc').frontVolume_m3),
            },
            // Three ports, flat siblings: rear's and front's own ports to outside air, plus the
            // connecting port between the chambers — owned by neither, which is why it sits here and
            // not inside a chamber.
            vents: {
                rear: new VentWindow(abcRearVent, engine.vent, air, abcRearPair.length, ventStart),
                front: new VentWindow(abcFrontVent, engine.vent, air, abcFrontPair.length, ventStart),
                intra: new VentWindow(focus(abc, 'intraVent'), engine.vent, air,
                    entryField(focus(focus(abc, 'intraVent'), 'length_m'), 'length_m', undefined, engine.issues.positiveValueIssue), ventStart),
            },
            Qiclfr: defaultedField(focus(abc, 'Qiclfr'), WINISD_BOX_LOSSES.Qicl),
        };

        const pr = focus(lens, 'passiveRadiator');
        const prSlot = focus(pr, 'component');
        const getRadiator = (): OpenISDPassiveRadiatorEmbedded => {
            return new OpenISDPassiveRadiatorEmbedded(prSlot, () => issues().radiator, engine.issues.positiveValueIssue);
        };
        const prVolume = volumeField(pr, () => STARTING_SHARED_VOLUME_M3, (v) => engine.issues.requiredPositiveIssue('Box volume', v));
        const prFieldDq = (target: string): readonly DqIssue[] => groupDq(issues().pr.filter(
            issue => !('cause' in issue) || issue.target === target,
        ));
        const prAddedMassEntry = entryField(focus(pr, 'addedMass_kg'), 'addedMass_kg', () => prFieldDq('addedMass_kg'), engine.issues.nonNegativeValueIssue);
        const prTuningEntry = entryField(focus(pr, 'tuning_goal_hz'), 'tuning_goal_hz', () => prFieldDq('tuning_goal_hz'));
        // A cleared member keeps the other as entered; with nothing to calculate from, both are N.
        const prTuningField: ReturnType<typeof pairedField> = pairedField(
            (entry) => pr.set({ ...pr.value, tuning_goal_hz: entry, addedMass_kg: undefined }),
            prTuningEntry,
            () => prAddedMassField,
            // No added mass stated is none added: the tuning is then the natural one, calculated.
            0,
        );
        const prAddedMassField: ReturnType<typeof pairedField> = pairedField(
            (entry) => pr.set({ ...pr.value, addedMass_kg: entry, tuning_goal_hz: undefined }),
            prAddedMassEntry,
            () => prTuningField,
        );
        this.passiveRadiator = {
            volume_m3: prVolume,
            tuning_goal_hz: prTuningField,
            // A cleared count goes back to one radiator.
            count: defaultedField(focus(pr, 'count'), 1),
            get countDq(): readonly string[] {
                const count = focus(pr, 'count').value;
                return count >= 1 ? [] : [engine.issues.outOfRange(NumberField.PR_NUM.label, count, 1, 'below').text];
            },
            // The count the charts use: a saved count below 1 is shown as saved and charted as one radiator.
            workingCount: (): number => {
                const count = focus(pr, 'count').value;
                return count >= 1 ? count : 1;
            },
            addedMass_kg: prAddedMassField,
            losses: new SealedLossesWindow(focus(pr, 'losses')),
            // The embedded radiator adopts the chosen one — a radiator reading another radiator's
            // record, legal because both derive from the class that declares `slot`.
            configurePR: (chosen: OpenISDPassiveRadiatorStandalone) => {
                prSlot.set({ ...prSlot.value, ...chosen.clonePassiveRadiator() });
                getRadiator().spec.adoptDatasheetFigures();
            },
            holdEditedPR: (edited: OpenISDPassiveRadiatorStandalone) => {
                prSlot.set({ ...prSlot.value, ...edited.clonePassiveRadiator() });
            },
            get radiator() {
                return getRadiator();
            },
            chartMechanics: () => {
                const spec = getRadiator().spec;
                const stated = {Mms_kg: spec.Mms_kg.value, Cms_m_per_N: spec.Cms_m_per_N.value, Rms_kg_per_s: spec.Rms_kg_per_s.value};
                const invalid = spec.invalidFigures.map(f => f.label);
                const ready = air();
                if (invalid.length === 0) {
                    const mechanics = this.#chartFromFsVasQms() ? this.#engine.driver.winisdRadiatorMechanics(
                        {...stated, Fs_hz: spec.Fs_hz.value, Vas_m3: spec.Vas_m3.value, Sd_m2: spec.Sd_m2.value, Qms: spec.Qms.value}, ready) : stated;
                    return {...mechanics, Sd_m2: spec.Sd_m2.value, warning: null};
                }
                // A figure not above zero is left out; the charts use the other figures, and the starting
                // moving mass, compliance and area stand in for any the others do not give.
                let figures = spec.solveUsable(this.#engine.pr, ready);
                const reference = [
                    ...(figures.Mms_kg === null ? [`${STARTING.radiatorMms_kg * 1000} g moving mass`] : []),
                    ...(figures.Cms_m_per_N === null ? [`${STARTING.radiatorCms_m_per_N * 1000} mm/N compliance`] : []),
                    ...(figures.Sd_m2 === null ? [`${STARTING.radiatorSd_m2 * 10000} cm² area`] : []),
                ];
                if (reference.length > 0) {
                    figures = this.#engine.pr.solveSpec({
                        ...figures,
                        Mms_kg: figures.Mms_kg ?? STARTING.radiatorMms_kg,
                        Cms_m_per_N: figures.Cms_m_per_N ?? STARTING.radiatorCms_m_per_N,
                        Sd_m2: figures.Sd_m2 ?? STARTING.radiatorSd_m2,
                    }, ready);
                }
                const {Mms_kg, Cms_m_per_N, Rms_kg_per_s} = this.#chartFromFsVasQms()
                    ? this.#engine.driver.winisdRadiatorMechanics(figures, ready) : figures;
                const basis = reference.length > 0 ? `the placeholder radiator's ${reference.join(' and ')}` : 'the other radiator figures';
                return {Mms_kg, Cms_m_per_N, Rms_kg_per_s, Sd_m2: figures.Sd_m2,
                    warning: `Passive radiator ${invalid.join(' and ')} must be greater than zero. Charts are calculated using ${basis}.`};
            },
            // OUTPUTS of the solved pair (S2-7d2): plain entry-backed slots the `solvePr` cascade
            // in `OpenISDProject#resolve()` writes as 'C' entries — never entered by a user, never
            // recomputed at read time here.
            systemTuning_hz: entryField(focus(pr, 'systemTuning_hz'), 'systemTuning_hz', () => prFieldDq('systemTuning_hz')),
            resonanceWithAddedMass_hz: entryField(focus(pr, 'resonanceWithAddedMass_hz'), 'resonanceWithAddedMass_hz', () => prFieldDq('resonanceWithAddedMass_hz')),
            naturalTuning_hz: new CalculatedFieldImpl<number | null>(() => {
                const Vb = prVolume.value;
                const mech = this.passiveRadiator.chartMechanics();
                const prSd = mech.Sd_m2;
                const prNum = this.passiveRadiator.workingCount();
                const nowAir = air();
                if (!(Vb != null && Vb > 0 && mech.Mms_kg !== null && mech.Mms_kg > 0 && prSd !== null && prSd > 0
                    && mech.Cms_m_per_N !== null && mech.Cms_m_per_N > 0 && prNum > 0)) {
                    return absentCell<number>('naturalTuning_hz');
                }
                return calculatedCell<number | null>('naturalTuning_hz',
                    this.#engine.pr.tuning({ Vb, prMmd: mech.Mms_kg, prMadd: 0, prSd, prCms: mech.Cms_m_per_N, prNum }, nowAir));
            }),
            /** A read-only WHAT-IF query, independent of the stored pair and its cascade — never
             *  writes back, so it stays a pure computation over `PrEngine.massForFp` rather than a
             *  route through the (now-deleted) bag solver. The DQ text matches
             *  `checkPrConsistency`'s own negative-mass case exactly: the only DQ this cell could
             *  ever have carried in practice (the missing-dependencies branch always paired with a
             *  null answer, which the not-available branch below already reports with no DQ to lose). */
            addedMassForTuning_kg: (fp_hz: number) => new CalculatedFieldImpl<number | null>(() => {
                const Vb = prVolume.value;
                const mech = this.passiveRadiator.chartMechanics();
                const prMmd = mech.Mms_kg;
                const prSd = mech.Sd_m2;
                const prCms = mech.Cms_m_per_N;
                const prNum = this.passiveRadiator.workingCount();
                const nowAir = air();
                const positive = this.#engine.pr.isPositiveGeometry;
                if (!(positive(Vb) && positive(prMmd) && positive(prSd) && positive(prCms) && fp_hz > 0)) {
                    return absentCell<number>('addedMassForTuning_kg');
                }
                const totalMass = this.#engine.pr.massForFp({ Vb, prMmd, prMadd: 0, prSd, prCms, prNum }, fp_hz, nowAir);
                const addedMass = totalMass - prMmd;
                const dq: DqIssue[] | undefined = addedMass < 0 ? [this.#engine.issues.targetUnreachable(
                    'addedMassForTuning_kg',
                    this.#engine.pr.tuning({ Vb, prMmd, prMadd: 0, prSd, prCms, prNum }, nowAir),
                )] : undefined;
                return calculatedCell<number | null>('addedMassForTuning_kg', addedMass, dq);
            }),
        };
    }

        frontVolumeOf(type: BoxType): (Readable<number | null> & Entered & Precise & Writable<number> & Clearable) | null {
        switch (type) {
            case 'bandpass4': return this.bandpass4.chambers.front.volume_m3;
            case 'bandpass6': return this.bandpass6.chambers.front.volume_m3;
            case 'abc': return this.abc.chambers.front.volume_m3;
            case 'sealed':
            case 'vented':
            case 'box-passive-radiator':
                return null;
        }
    }

    rearTuningOf(type: BoxType): TuningField | null {
        switch (type) {
            case 'bandpass6': return this.bandpass6.chambers.rear.tuning_goal_hz;
            case 'abc': return this.abc.chambers.rear.tuning_goal_hz;
            case 'sealed':
            case 'vented':
            case 'bandpass4':
            case 'box-passive-radiator':
                return null;
        }
    }

    ventGroupOf(type: BoxType): VentGroup {
        switch (type) {
            case 'bandpass4': {
                const front = this.bandpass4.chambers.front;
                return { volume_m3: front.volume_m3, tuning_goal_hz: front.tuning_goal_hz, vent: this.bandpass4.vents.front };
            }
            case 'bandpass6': {
                const front = this.bandpass6.chambers.front;
                return { volume_m3: front.volume_m3, tuning_goal_hz: front.tuning_goal_hz, vent: this.bandpass6.vents.front };
            }
            case 'abc': {
                const front = this.abc.chambers.front;
                return { volume_m3: front.volume_m3, tuning_goal_hz: front.tuning_goal_hz, vent: this.abc.vents.front };
            }
            case 'sealed':
            case 'vented':
            case 'box-passive-radiator':
                return this.vented;
        }
    }

    ventPortsOf(type: BoxType): readonly VentPort[] {
        switch (type) {
            case 'vented': return [{name: 'Vent', vent: this.vented.vent, tuning_goal_hz: this.vented.tuning_goal_hz}];
            case 'bandpass4': return [{name: 'Front', vent: this.bandpass4.vents.front, tuning_goal_hz: this.bandpass4.chambers.front.tuning_goal_hz}];
            case 'bandpass6': return [
                {name: 'Rear', vent: this.bandpass6.vents.rear, tuning_goal_hz: this.bandpass6.chambers.rear.tuning_goal_hz},
                {name: 'Front', vent: this.bandpass6.vents.front, tuning_goal_hz: this.bandpass6.chambers.front.tuning_goal_hz},
            ];
            case 'abc': return [
                {name: 'Rear', vent: this.abc.vents.rear, tuning_goal_hz: this.abc.chambers.rear.tuning_goal_hz},
                {name: 'Front', vent: this.abc.vents.front, tuning_goal_hz: this.abc.chambers.front.tuning_goal_hz},
                {name: 'Intra', vent: this.abc.vents.intra, tuning_goal_hz: null},
            ];
            case 'sealed':
            case 'box-passive-radiator':
                return [];
        }
    }

    rearVentGroupOf(type: BoxType): VentGroup | null {
        switch (type) {
            case 'bandpass6': {
                const rear = this.bandpass6.chambers.rear;
                return { volume_m3: rear.volume_m3, tuning_goal_hz: rear.tuning_goal_hz, vent: this.bandpass6.vents.rear };
            }
            case 'abc': {
                const rear = this.abc.chambers.rear;
                return { volume_m3: rear.volume_m3, tuning_goal_hz: rear.tuning_goal_hz, vent: this.abc.vents.rear };
            }
            case 'sealed':
            case 'vented':
            case 'bandpass4':
            case 'box-passive-radiator':
                return null;
        }
    }

    lossGroupsOf(type: BoxType): readonly BoxLossGroup[] {
        const issues = this.#engine.issues;
        switch (type) {
            case 'sealed': return [lossGroup(issues, 'whole', null, this.sealed.losses.Ql, this.sealed.losses.Qa, null, null)];
            case 'vented': return [lossGroup(issues, 'whole', null, this.vented.losses.Ql, this.vented.losses.Qa, this.vented.losses.Qp, null)];
            case 'bandpass4': {
                const {rear, front} = this.bandpass4.chambers;
                return chamberLossGroups(issues, rear.losses, null, front.losses, front.losses.Qp, this.bandpass4.Qiclfr);
            }
            case 'box-passive-radiator': return [lossGroup(issues, 'whole', null, this.passiveRadiator.losses.Ql, this.passiveRadiator.losses.Qa, null, null)];
            case 'bandpass6': {
                const {rear, front} = this.bandpass6.chambers;
                return chamberLossGroups(issues, rear.losses, rear.losses.Qp, front.losses, front.losses.Qp, this.bandpass6.Qiclfr);
            }
            case 'abc': {
                const {rear, front} = this.abc.chambers;
                return chamberLossGroups(issues, rear.losses, rear.losses.Qp, front.losses, front.losses.Qp, this.abc.Qiclfr);
            }
        }
    }

    resetLossesOf(type: BoxType, chamber: LossChamber): void {
        for (const losses of this.lossGroupsOf(type).filter(g => g.chamber === chamber)) {
            losses.Ql.set(WINISD_BOX_LOSSES.Ql);
            losses.Qa.set(WINISD_BOX_LOSSES.Qa);
            losses.Qp?.set(WINISD_BOX_LOSSES.Qp);
            losses.Qicl?.set(WINISD_BOX_LOSSES.Qicl);
        }
    }

    /** Keep the recognised automatic placeholder mechanically complete and large enough
     *  for the active driver array. Real or renamed radiator records retain their own data. */
    #startDummyRadiator(): void {
        // An unfinished empty project has no active driver yet. Its dormant radiator stays blank.
        if (this.boxType.value !== 'box-passive-radiator' && this.#driver.specs.Fs_hz.value === null) return;
        const pr = this.passiveRadiator;
        const radiator = pr.radiator;
        const blank = radiator.brand.value === '' && radiator.model.value === '';
        const dummy = radiator.brand.value === STARTING.radiatorBrand
            && (radiator.model.value === STARTING.radiatorModel || radiator.model.value === 'ReplaceMe');
        if (!blank && !dummy) return;
        radiator.brand.set(STARTING.radiatorBrand);
        radiator.model.set(STARTING.radiatorModel);
        const spec = radiator.spec;
        const driverSd = this.#driver.specs.Sd_m2.value;
        if (spec.Sd_m2.value === null) spec.Sd_m2.set(driverSd !== null && driverSd > 0 ? driverSd : STARTING.radiatorSd_m2);
        const sd = spec.Sd_m2.value;
        // Sized by the engine to meet the engine's own "2×" rule shown under the radiator (T902).
        const excursion = this.#engine.pr.placeholderRadiatorXmax(this.#driver.specs.Xmax_m.value, this.#driver.specs.Vd_m3.value,
            this.#load().nDrivers, sd, pr.count.value);
        if (excursion !== null && (spec.Xmax_m.value ?? 0) < excursion) spec.Xmax_m.set(excursion);
        const displacement = this.#engine.pr.displacement(sd, spec.Xmax_m.value);
        if (displacement !== null) spec.Vd_m3.set(displacement);
        if (spec.Qms.value === null) spec.Qms.set(STARTING.radiatorQms);
        if (spec.Fs_hz.value === null) spec.Fs_hz.set(this.#engine.pr.fsWithMass(STARTING.radiatorMms_kg, 0, STARTING.radiatorCms_m_per_N));
        const air = this.#air();
        const startingVas = sd === null ? null : this.#startingVas(sd, air);
        if (spec.Vas_m3.value === null && startingVas !== null) spec.Vas_m3.set(startingVas);
    }

    /** Give the active box type its starting values where nothing is entered yet: sealed gets the
     *  flat-alignment volume, vented the QB3 design for the driver as driven plus vent geometry for
     *  its shape (50 mm round; a slot the driver's diameter wide and 3 cm high), a passive-radiator
     *  box 7 L with no mass added to a placeholder radiator sized off the driver, bandpass4 a 7 L rear and
     *  a 10 L front at 35 Hz through the same vent geometry, bandpass6 and ABC the WinISD wizard's volumes, tunings and 102 mm vents (plus the ABC connecting vent's 50 mm length).
     *  Called by `boxType.set()` and by every `ProjectBuilder` at build; ordinary starting writes are gated on
     *  their own field being unset. The recognised automatic dummy is also kept consistent and
     *  large enough for the active array; real/custom radiator data is preserved. A driver without the
     *  specs a design needs leaves that value alone. */
    applyStartingValues(): void {
        // Every new project carries a usable dummy, including a sealed project whose PR is dormant.
        this.#startDummyRadiator();
        const stored = this.#record.value;
        switch (stored.boxType) {
            case 'sealed': {
                if (isStated(this.sealed.volume_m3.value, stored.sealed.zeroVolumeEntered)) return;
                const losses = this.sealed.losses;
                const feed = this.#sealedFeed({Ql: losses.Ql.value, Qa: losses.Qa.value});
                const Vb = feed === null ? null : this.#engine.sealed.volumeForLossyQtc(feed, STARTING.sealedQtc);
                if (Vb !== null && Vb > 0) this.sealed.volume_m3.set(Vb);
                return;
            }
            case 'vented': {
                if (!isStated(this.vented.volume_m3.value, stored.vented.chamber.zeroVolumeEntered)) this.resetVentedAlignment(STARTING.ventedAlignment);
                startVentGeometry(this.vented.vent, this.#driver.specs.Dd_m.value);
                return;
            }
            case 'box-passive-radiator': {
                const pr = this.passiveRadiator;
                if (!isStated(pr.volume_m3.value, stored.passiveRadiator.zeroVolumeEntered)) pr.volume_m3.set(STARTING_SHARED_VOLUME_M3);
                // No mass added to the radiator cone; the tuning is calculated from it.
                if (!pr.addedMass_kg.entered && !pr.tuning_goal_hz.entered) pr.addedMass_kg.set(0);
                if (pr.radiator.brand.value === '') pr.radiator.brand.set(STARTING.radiatorBrand);
                if (pr.radiator.model.value === '') pr.radiator.model.set(STARTING.radiatorModel);
                const spec = pr.radiator.spec;
                const driver = this.#driver.specs;
                const driverSd = driver.Sd_m2.value, driverXmax = driver.Xmax_m.value;
                if (spec.Sd_m2.value === null) spec.Sd_m2.set(driverSd !== null && driverSd > 0 ? driverSd : STARTING.radiatorSd_m2);
                // Only a radiator with neither Xmax nor Xmech reaches here with Xmax blank (a picked record's
                // Xmech is already its Xmax, `adoptDatasheetFigures`); that one gets twice the driver's Xmax (QO327).
                if (spec.Xmax_m.value === null && driverXmax !== null && driverXmax > 0) spec.Xmax_m.set(driverXmax * STARTING.radiatorXmaxMultiple);
                // The starting radiator as the figures WinISD asks for: its mass and compliance
                // stated through Fs, Vas and the dummy mechanical Q. Mms, Cms and Rms follow by the solve.
                // Supply damping only for our dummy; an unknown Qms on a real radiator stays unknown.
                if (spec.Qms.value === null && pr.radiator.brand.value === STARTING.radiatorBrand
                    && pr.radiator.model.value === STARTING.radiatorModel) spec.Qms.set(STARTING.radiatorQms);
                const startSd = spec.Sd_m2.value;
                if (spec.Fs_hz.value === null && startSd !== null) {
                    spec.Fs_hz.set(this.#engine.pr.fsWithMass(STARTING.radiatorMms_kg, 0, STARTING.radiatorCms_m_per_N));
                }
                const startAir = this.#air();
                const startVas = startSd === null ? null : this.#startingVas(startSd, startAir);
                if (spec.Vas_m3.value === null && startVas !== null) spec.Vas_m3.set(startVas);
                return;
            }
            case 'bandpass4': {
                const {chambers, vents} = this.bandpass4;
                const start = startingChambersOf('bandpass4');
                if (!isStated(chambers.rear.volume_m3.value, stored.bandpass4.rear.zeroVolumeEntered)) chambers.rear.volume_m3.set(start.rearVolume_m3);
                if (!isStated(chambers.front.volume_m3.value, stored.bandpass4.front.zeroVolumeEntered)) chambers.front.volume_m3.set(start.frontVolume_m3);
                if (chambers.front.tuning_goal_hz.value === null) chambers.front.tuning_goal_hz.set(start.frontTuning_hz);
                startVentGeometry(vents.front, this.#driver.specs.Dd_m.value);
                return;
            }
            case 'bandpass6':
            case 'abc': {
                const {chambers, vents} = this.boxType.value === 'abc' ? this.abc : this.bandpass6;
                const start = startingChambersOf(this.boxType.value === 'abc' ? 'abc' : 'bandpass6');
                if (!isStated(chambers.rear.volume_m3.value, stored[stored.boxType].rear.zeroVolumeEntered)) chambers.rear.volume_m3.set(start.rearVolume_m3);
                if (!isStated(chambers.front.volume_m3.value, stored[stored.boxType].front.zeroVolumeEntered)) chambers.front.volume_m3.set(start.frontVolume_m3);
                if (start.rearTuning_hz !== null && chambers.rear.tuning_goal_hz.value === null) chambers.rear.tuning_goal_hz.set(start.rearTuning_hz);
                if (chambers.front.tuning_goal_hz.value === null) chambers.front.tuning_goal_hz.set(start.frontTuning_hz);
                const Dd_m = this.#driver.specs.Dd_m.value;
                startVentGeometry(vents.rear, Dd_m, STARTING.twoPortVentDiameter_m);
                startVentGeometry(vents.front, Dd_m, STARTING.twoPortVentDiameter_m);
                if (this.boxType.value === 'abc') {
                    startVentGeometry(this.abc.vents.intra, Dd_m, STARTING.twoPortVentDiameter_m);
                    if (this.abc.vents.intra.length_m.value === null) this.abc.vents.intra.length_m.set(STARTING.abcIntraVentLength_m);
                }
                return;
            }
        }
    }

    /** The volume the vented box's current alignment gives — what a cleared vented volume
     *  settles to, the same figure `resetVentedAlignment` writes. Null when
     *  the driver has no design to give, where a clear leaves the box blank as before. */
    #ventedAlignmentVolume(): number | null {
        const design = this.#driver.ventedDesign(STARTING.ventedAlignment, this.#load(), this.vented.losses.Ql.value);
        return design?.Vb ?? null;
    }

    /** See `Box.resetVentedAlignment` (box.ts) for why this exists separately from
     *  `applyStartingValues`: it must overwrite, not merely fill a gap. */
    resetVentedAlignment(alignment: VentedAlignment = STARTING.ventedAlignment): void {
        const design = this.#driver.ventedDesign(alignment, this.#load(), this.vented.losses.Ql.value);
        if (design) {
            this.vented.volume_m3.set(design.Vb);
            this.vented.tuning_goal_hz.set(design.Fb, displayedHalfWidth(NumberField.BOX_FB_HZ));
        }
    }

    volumeOf(type: BoxType): Readable<number | null> & Entered & Precise & Writable<number> & Clearable {
        switch (type) {
            case 'sealed': return this.sealed.volume_m3;
            case 'vented': return this.vented.volume_m3;
            case 'bandpass4': return this.bandpass4.chambers.rear.volume_m3;
            case 'bandpass6': return this.bandpass6.chambers.rear.volume_m3;
            case 'abc': return this.abc.chambers.rear.volume_m3;
            case 'box-passive-radiator': return this.passiveRadiator.volume_m3;
        }
    }

    /** Takes the lens onto the project's `box` slot. The project owns that slot and builds the
     *  lens, so the box needs no reference back to the project. */
    static wrap(slot: SimpleField<OpenISDBoxJson>, parts: OpenISDBoxParts): OpenISDBox {
        return new OpenISDBox(slot, parts);
    }

    /** The Vas of the starting radiator's compliance on `sd`, in `air`: the engine's solve works it out (the Vas-from-Cms route). */
    #startingVas(sd: number, air: Air): number | null {
        return this.#engine.pr.solveSpec({
            Fs_hz: null, Qms: null, Vas_m3: null, Sd_m2: sd, Mms_kg: null, Cms_m_per_N: STARTING.radiatorCms_m_per_N, Rms_kg_per_s: null,
        }, air).Vas_m3;
    }

    /** What the sealed readout runs on: the driver as the CHART runs it (the same Mms, Cms, Rms and BL, "Chart from Fs, Vas, Qms
     *  (WinISD's way)" included), with all the project's drivers in the one box. Null while the driver states too little. */
    #sealedFeed(losses: {Ql: number; Qa: number}): Omit<SealedParams, 'Vb'> | null {
        const checks = this.#engine.issues;
        const working = {Ql: boxLossInput(checks, 'Ql', losses.Ql).value, Qa: boxLossInput(checks, 'Qa', losses.Qa).value};
        return this.#driver.chartSealedFeed(this.#load(), working, this.#air(), this.#chartFromFsVasQms());
    }

    /** The selected Qtc and the Box tab use the same circuit and losses. */
    #sealedAlignmentVolume(targetQtc: number, {Ql, Qa}: SealedLosses, winisdPicker: boolean): number | null {
        const losses = {Ql: Ql.value, Qa: Qa.value};
        if (winisdPicker) return this.#driver.sealedPickerVolume(targetQtc, this.#load(), losses, true);
        const feed = this.#sealedFeed(losses);
        return feed === null ? null : this.#engine.sealed.volumeForLossyQtc(feed, targetQtc);
    }

    /** The sealed volume an entered Qtc or an entered Fsc gives; null with neither entered or when no box reaches it. */
    #sealedVolumeFromQtcOrFsc(
        qtc: Readable<number | null> & Entered, fsc: Readable<number | null> & Entered, losses: SealedLosses,
    ): number | null {
        const entered = qtc.entered && qtc.value !== null ? {kind: 'Qtc', value: qtc.value} as const
            : fsc.entered && fsc.value !== null ? {kind: 'Fsc', value: fsc.value} as const : null;
        if (entered === null) return null;
        const feed = this.#sealedFeed({Ql: losses.Ql.value, Qa: losses.Qa.value});
        if (feed === null) return null;
        // The same feed and lossy model the Box tab reads Fsc and Qtc from, so the volume gives back the value typed.
        return entered.kind === 'Qtc' ? this.#engine.sealed.volumeForLossyQtc(feed, entered.value)
            : this.#engine.sealed.volumeForResonance(feed, entered.value);
    }

    /**
     * A sealed chamber's resonance, through the INJECTED engine.
     *
     * Null whenever the driver has not stated what the feed needs, or the volume is not
     * positive — absence is `null` here as everywhere, never 0 and never a throw.
     *
     * The domain does none of the physics: it hands over the driver's SOLVED values (Fs, Vas and
     * the Q group), the volume, the chamber's losses and the project's source impedance, and the
     * engine computes the resonance.
     *
     * The FEED is parity-proven, not guessed: the engine test that matches WinISD's own sealed
     * `Box.Fr` readout bit-for-bit (`winisd-parity-goldens.test.ts` "Box.Fr") passes exactly
     * the driver's stored Vas and `sourceLoadedQts(Qms, Qes, Re, Rg, Qts)` — never the inline
     * compliance reconstruction `Cms·Sd²·ρc²` and never bare `Qts` (Rg alone moves Fsc by 0.040 Hz
     * on the golden scene; `winisd_research/spec/S04_sealed_box.md` §2). The voice coil's heating is folded in with Rg
     * (`heatedSourceLoadedQts`): WinISD's dTVC 100 moves the W5-1138SMF's Qtc 0.719 to 0.920
     * (winisd_research/spec/S04_sealed_box.md quirk Q8).
     */
    #sealedResonance(volume_m3: number | null, losses: SealedLosses,
                     form: 'lossy' | 'lossless'): { Fsc: number; Qtc: number } | null {
        if (volume_m3 === null || !(volume_m3 > 0)) return null;
        const feed = this.#sealedFeed({Ql: losses.Ql.value, Qa: losses.Qa.value});
        if (feed === null) return null;
        // WinISD displays and saves the LOSSY figure by default
        // and it MOVES with the chamber's losses: measured, `Fr` shifts 5.8 Hz
        // for a `Ql` change at fixed volume (winisd_research FINDING-007). Ql and Qa at or above
        // the lossless limit give the lossless figure. The bandpass4 rear chamber asks for
        // 'lossless' outright: that is WinISD's own fixed behaviour for that chamber.
        const resonanceFeed = {...feed, Vb: volume_m3};
        return form === 'lossless' ? this.#engine.sealed.losslessResonance(resonanceFeed) : this.#engine.sealed.resonance(resonanceFeed);
    }

}
