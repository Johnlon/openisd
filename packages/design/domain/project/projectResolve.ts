import type { Engine } from '../../engine/index.js';
import {NumberField} from '../../fields/field.js';
import {boxLossInput} from '../box/boxLossInput.js';
import type { DqIssue, PrIssue, PrSpecIssue, SealedAlignmentIssue, VentIssue } from '../../engine/index.js';
import { focus, inputOf } from '../cell.js';
import type { DefaultingFieldImpl, DualWriteFieldImpl, SimpleField } from '../cell.js';
import { enteredEntry } from '../specEntry.js';
import type { OpenISDProjectJson } from '../openisdSchema.js';
import type { Vent } from '../vent.js';
import { workingVentCount } from '../box/isPortCount.js';
import type { OpenISDBox } from '../box/openISDBox.js';
import { driveLoadOf } from './driveLoad.js';
import type { OpenISDDriverEmbedded } from '../driver/openISDDriverEmbedded.js';
import { resolveAir } from './projectAir.js';
import type { AirFields } from './projectAir.js';
import type { ProjectIssues } from './projectIssues.js';
import { sealedVolumeAsSolverField } from './sealedVolumeAsSolverField.js';

/** WinISD's reference drive: 1 W — the power the signal pair settles on, entered, once a usable
 *  Re appears with nothing else stated (moved with `settleSignal`). */
const DEFAULT_DRIVE_POWER_W = 1;

/** Everything `resolveProject` needs from the project that it does not itself compute — every
 *  collaborator PASSED IN, never constructed here. `driverOver`/`boxOver`/`airFieldsOver`
 *  are the project's own private window-builders (S2-7d2: shared between a live getter and this
 *  direct-root resolve, so they stay project-owned); `powerDriveOver`/`driveVoltageOver` are its
 *  signal field-builders, the same way — `Engine.solveSignal` needs their full `SolverField`
 *  shape, not just a `value`/`entered` reading. */
export interface ProjectResolveContext {
    readonly directRoot: SimpleField<OpenISDProjectJson>;
    readonly engine: Engine;
    readonly driverOver: (root: SimpleField<OpenISDProjectJson>) => OpenISDDriverEmbedded;
    readonly boxOver: (root: SimpleField<OpenISDProjectJson>) => OpenISDBox;
    readonly airFieldsOver: (root: SimpleField<OpenISDProjectJson>) => AirFields;
    readonly powerDriveOver: (root: SimpleField<OpenISDProjectJson>) => DualWriteFieldImpl<number>;
    readonly driveVoltageOver: (root: SimpleField<OpenISDProjectJson>) => DefaultingFieldImpl<number>;
    /** The series resistance the power/voltage relation counts (Rg, or 0 with WinISD's Re-only readout). */
    readonly readoutRsOhmOver: (root: SimpleField<OpenISDProjectJson>) => number;
    /** The project's Driver wiring and where its Rg sits: what `voltage_V` (the amplifier's) means for each driver. */
    readonly driverWiringOver: (root: SimpleField<OpenISDProjectJson>) => 'parallel' | 'series';
    readonly rgAtDriverSideOver: (root: SimpleField<OpenISDProjectJson>) => boolean;
}

/** The issues of whichever box type is active; the rest stay empty. */
interface BoxSolved {
    readonly vent: readonly VentIssue[];
    readonly rearVent: readonly VentIssue[];
    readonly pr: readonly PrIssue[];
    readonly radiator: readonly PrSpecIssue[];
    readonly sealed: readonly SealedAlignmentIssue[];
    readonly ventTuningExtra: DqIssue | null;
}

/**
 * T11/S2-7d: resolve the CURRENT layer's driver — write every quantity `solveDriver` can derive
 * back into THAT layer as a `'C'` entry, and answer the result to cache.
 *
 * Reads and writes go DIRECTLY to `ctx.directRoot`, never through a notifying `#slot`/`#root`:
 * those always promote to `#edited` and notify, which would make simply LOADING a project
 * (`wrap()`) register as "modified", and would make a solve's OWN writes notify a SECOND time for
 * one user action — the exact write-on-read/write-on-solve loop that broke `OpenISDDriverEmbedded`
 * in S2-7c before its own auto-resolve was pulled out of the shared driver constructor (see that
 * class's own note).
 *
 * Moved out of `OpenISDProject#resolve()` verbatim: same control
 * flow, same reads, same writes: only the collaborators that were `this.#x` are now `ctx.x`.
 */
export function resolveProject(ctx: ProjectResolveContext): ProjectIssues {
    const { directRoot, engine, driverOver, boxOver, airFieldsOver, powerDriveOver, driveVoltageOver, readoutRsOhmOver, driverWiringOver, rgAtDriverSideOver } = ctx;

    // Before the driver: the five air quantities are worked out first, from the entered ones and
    // else from the app's values, so the driver, the box and the sweep run in a settled air.
    const {issues: airIssues, air} = resolveAir(airFieldsOver(directRoot), engine.environment);
    const driver = driverOver(directRoot);
    const driverIssues = driver.resolve();

    // The drive power/voltage pair, against the driver's just-resolved Re. Its dq is read from
    // `#issues.signal` at read time, so no `projectGroupDq` here.
    const Re_ohm = usableRe(directRoot, driverOver, engine.signal);
    settleSignal(focus(directRoot, 'signal'), Re_ohm, driver.specs.Re_ohm.value !== null);
    const signal = engine.signal.solve({
        power_W: powerDriveOver(directRoot),
        Re_ohm: inputOf(() => Re_ohm),
        voltage_V: driveVoltageOver(directRoot),
        Rs_ohm: inputOf(() => readoutRsOhmOver(directRoot)),
        nDrivers: inputOf(() => directRoot.value.driverEmbedding.nDrivers),
        driverWiring: driverWiringOver(directRoot),
        rgAtDriverSide: rgAtDriverSideOver(directRoot),
    });

    const box = boxOver(directRoot);
    // GEOMETRY IS IN, ACOUSTICS IS OUT: every port's area ↔ dims relation
    // solves here, unconditionally, for all 7 vents regardless of which box type is active —
    // geometry does not depend on that. Must run BEFORE the acoustic `solveVent` calls below,
    // which read `area_m2` as a plain input.
    const vents: readonly Vent[] = [
        box.vented.vent, box.bandpass4.vents.front,
        box.bandpass6.vents.rear, box.bandpass6.vents.front,
        box.abc.vents.rear, box.abc.vents.front, box.abc.vents.intra,
    ];
    for (const v of vents) {
        resolveVentGeometry(v);
        resolveVentCount(v);
    }
    const boxType = directRoot.value.box.boxType;
    const NONE: BoxSolved = {vent: [], rearVent: [], pr: [], radiator: [], sealed: [], ventTuningExtra: null};
    // One arm per box type; a new `BoxType` leaves a code path without a return, which the
    // compiler refuses.
    const solved = ((): BoxSolved => {
    switch (boxType) {
    case 'vented': {
        const vent = engine.vent.solve({
            tuning_goal_hz: box.vented.tuning_goal_hz,
            length_m: box.vented.vent.length_m,
            Vb_m3: inputOf(() => box.vented.volume_m3.value),
            area_m2: inputOf(() => box.vented.vent.area_m2.value),
            count: inputOf(() => workingVentCount(box.vented.vent.count.value)),
            endCorrection_m: inputOf(() => box.vented.vent.endCorrection_m.value),
            tuningField: NumberField.BOX_FB_HZ,
        }, air);
        // The designed tuning is WinISD's own answer and is not changed — it is marked. Read
        // live off `#issues.ventTuningExtra`, appended to `#issues.vent`'s own mark, never over
        // it: the two say different things (this geometry does not solve / nobody would build
        // this).
        const Fb = box.vented.tuning_goal_hz.value;
        return {...NONE, vent, ventTuningExtra: Fb === null ? null : engine.vented.tuningIssue(Fb)};
    }
    case 'bandpass4':
        return {...NONE, vent: engine.vent.solve({
            tuning_goal_hz: box.bandpass4.chambers.front.tuning_goal_hz,
            length_m: box.bandpass4.vents.front.length_m,
            Vb_m3: inputOf(() => box.bandpass4.chambers.front.volume_m3.value),
            area_m2: inputOf(() => box.bandpass4.vents.front.area_m2.value),
            count: inputOf(() => workingVentCount(box.bandpass4.vents.front.count.value)),
            endCorrection_m: inputOf(() => box.bandpass4.vents.front.endCorrection_m.value),
            tuningField: NumberField.BOX_FFC_HZ,
        }, air)};
    case 'bandpass6':
    case 'abc': {
        const {chambers, vents} = boxType === 'abc' ? box.abc : box.bandpass6;
        const solvePort = (chamber: typeof chambers.front, port: typeof vents.front, tuningField: NumberField): readonly VentIssue[] => engine.vent.solve({
            tuning_goal_hz: chamber.tuning_goal_hz,
            length_m: port.length_m,
            Vb_m3: inputOf(() => chamber.volume_m3.value),
            area_m2: inputOf(() => port.area_m2.value),
            count: inputOf(() => workingVentCount(port.count.value)),
            endCorrection_m: inputOf(() => port.endCorrection_m.value),
            tuningField,
        }, air);
        return {...NONE, rearVent: solvePort(chambers.rear, vents.rear, NumberField.BOX_FRC_HZ), vent: solvePort(chambers.front, vents.front, NumberField.BOX_FFC_HZ)};
    }
    case 'box-passive-radiator': {
        const p = box.passiveRadiator;
        const r = p.radiator;
        const radiator = r.spec.resolve(engine.pr, air);
        const mechanics = p.chartMechanics();
        const pr = engine.pr.solve({
            approximateMechanics: mechanics.warning !== null,
            addedMass_kg: p.addedMass_kg,
            tuning_goal_hz: p.tuning_goal_hz,
            resonanceWithAddedMass_hz: p.resonanceWithAddedMass_hz,
            systemTuning_hz: p.systemTuning_hz,
            Vb_m3: inputOf(() => p.volume_m3.value || box.vented.volume_m3.value),
            // Use the same radiator mechanics as the charts.
            prMmd_kg: inputOf(() => p.chartMechanics().Mms_kg),
            prSd_m2: inputOf(() => p.chartMechanics().Sd_m2),
            prCms_m_per_N: inputOf(() => p.chartMechanics().Cms_m_per_N),
            prNum: inputOf(() => p.count.value),
            tuningField: NumberField.PR_FP_HZ,
        }, air);
        return {...NONE, pr, radiator};
    }
    case 'sealed': {
        // The Box tab's readout uses the chart's driver mechanics, drive load and box losses.
        const lossQl = boxLossInput(engine.issues, 'Ql', box.sealed.losses.Ql.value).value;
        const lossQa = boxLossInput(engine.issues, 'Qa', box.sealed.losses.Qa.value).value;
        const feed = driver.chartSealedFeed(driveLoadOf(directRoot, driver), {Ql: lossQl, Qa: lossQa}, air);
        const sealed = engine.sealed.solve({
            Qts: inputOf(() => feed?.Qts ?? null),
            Vas_m3: inputOf(() => feed?.Vas ?? null),
            Fs_hz: inputOf(() => feed?.Fs ?? null),
            Fsc_hz: inputOf(() => box.sealed.resonance_hz.value),
            Ql: inputOf(() => lossQl),
            Qa: inputOf(() => lossQa),
            Qtc: box.sealed.q_tc,
            Vb_m3: sealedVolumeAsSolverField(box.sealed.volume_m3),
        });
        return {...NONE, sealed};
    }
    }
    })();

    return { driver: driverIssues, signal, ...solved, air: airIssues };
}

/** The driver's Re at the project's coil temperature rise, or null when Re is unusable — read
 *  off `driverOver`, the permanent facade collaborator every caller of `resolveProject` already supplies. Exported: also
 *  used by the facade's own `#signalOver` to build the `usableRe` callback `ProjectSignal` needs */
export function usableRe(root: SimpleField<OpenISDProjectJson>, driverOver: ProjectResolveContext['driverOver'], signal: Engine['signal']): number | null {
    const driver = driverOver(root);
    const {alfaVC_per_K, vcTempRise_K} = driveLoadOf(root, driver);
    const re = driver.hotRe_ohm(alfaVC_per_K, vcTempRise_K);
    const {loading, driverWiring, winisdIsobarik} = root.value.driverEmbedding;
    return signal.isobarikDriveResistance(re, {loading, driverWiring, winisdIsobarik: winisdIsobarik === true});
}

/**
 * The signal pair's entered-value rules the solve does not make. Re stated but unusable (0 or below): the entered end of the
 * pair stays and the calculated end goes, so no figure worked out from an earlier Re is held. Re removed (a power is still
 * stored, which only a known Re allows): the voltage keeps its value as entered and the power goes. Re known with nothing
 * entered: the power is the 1 W reference, entered.
 */
function settleSignal(signal: SimpleField<OpenISDProjectJson['signal']>, Re_ohm: number | null, reStated: boolean): void {
    const {power_W, voltage_V} = signal.value;
    if (Re_ohm === null) {
        if (reStated) {
            if (power_W?.state === 'C') signal.set({...signal.value, power_W: undefined});
            else if (power_W?.state === 'E' && voltage_V !== undefined) signal.set({...signal.value, voltage_V: undefined});
        } else if (power_W !== undefined) {
            signal.set({...signal.value, power_W: undefined, voltage_V: voltage_V && enteredEntry(voltage_V.value)});
        }
        return;
    }
    if (power_W?.state !== 'E' && voltage_V?.state !== 'E') {
        signal.set({...signal.value, power_W: enteredEntry(DEFAULT_DRIVE_POWER_W)});
    }
}

/** Solves `vent.area_m2` against whichever dimension its own `shape` uses: `diameter_m` round,
 *  `height_m` (times the live `width_m`) slotted. PLAIN GEOMETRY — πr² and width × height involve
 *  no air, compliance, resonance or end correction, so this belongs in the domain, not the engine.
 *
 *  Entering either side of a pair already atomically clears the other (`pairedField`'s own
 *  `commitPair`), so this only ever has one side entered, or neither. `setNotAvailable()` on the
 *  "neither" branch wipes a stale calculated echo left over from a shape the vent has since
 *  switched away from — a plain `shape.set()` does not itself touch `area_m2`. */
function resolveVentGeometry(vent: Vent): void {
    if (vent.shape.value === 'round') {
        if (vent.diameter_m.entered) {
            vent.area_m2.setCalculated(Math.PI * (vent.diameter_m.value! / 2) ** 2);
        } else if (vent.area_m2.entered) {
            vent.diameter_m.setCalculated(2 * Math.sqrt(vent.area_m2.value! / Math.PI));
        } else {
            vent.area_m2.setNotAvailable();
            vent.diameter_m.setNotAvailable();
        }
        return;
    }
    const width = vent.width_m.value;
    if (vent.height_m.entered) {
        if (width === null) vent.area_m2.setNotAvailable();
        else vent.area_m2.setCalculated(width * vent.height_m.value!);
    } else if (vent.area_m2.entered) {
        if (width === null || width === 0) vent.height_m.setNotAvailable();
        else vent.height_m.setCalculated(vent.area_m2.value! / width);
    } else {
        vent.area_m2.setNotAvailable();
        vent.height_m.setNotAvailable();
    }
}

/** Store the default count when there is no entered count. */
function resolveVentCount(vent: Vent): void {
    if (!vent.count.entered) vent.count.setCalculated(workingVentCount(vent.count.value));
}
