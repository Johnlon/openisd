import {isPortCount, workingVentCount} from '../box/isPortCount.js';
import type {
    Air, AirIssue, AirValues, BoxParamsIssue, EnvironmentIssue, Engine, MaxCurvesSolveResult, PrIssue, SimulatableBoxType,
    SimulationEngine, SweepDriver, SweepIssue, SweepParams, SweepSolveResult, VentIssue,
} from '../../engine/index.js';
import { FixedAir } from '../../engine/index.js';
import type { Filter, EnclosureParams } from '../../engine/index.js';
import { CalculatedFieldImpl, absentCell, calculatedCell } from '../cell.js';
import type { Calculated, Readable, SimpleField } from '../cell.js';
import type { Box, TuningField } from '../box/box.js';
import type { Vent } from '../vent.js';
import {STARTING_ABC_INTRA_VENT_LENGTH_M, startingChambersOf} from '../box/startingChambers.js';
import type { Bandpass6Box } from '../box/bandpass6Box.js';
import type { FrequencyGrid } from '../box/frequencyGrid.js';
import {NumberField} from '../../fields/field.js';
import {formatFixed} from '../../fields/format.js';
import {boxLossInput} from '../box/boxLossInput.js';
import { engineCircuitModel } from '../driver/engineCircuitModel.js';
import type { OpenISDDriverEmbedded } from '../driver/openISDDriverEmbedded.js';

/** Everything the engine's sweep/max-curves/enclosure-check needs beyond the frequency grid,
 *  read off THIS project. A structural interface, not
 *  the concrete `OpenISDProject`, so this module never imports it back (avoids the cycle
 *  `OpenISDProject` -> `projectSweep` -> `OpenISDProject` would make). `OpenISDProject` builds a
 *  fresh one on every sweep/maxCurves/boxParamsIssues/ventAchievedFb/ventMaxReachableFb call, the
 *  same "built fresh" reasoning `driver`/`box` already follow.
 *
 *  `air`/`airIssues`/`driveVoltage_V` are already-read VALUES, not
 *  fields or closures: the original private methods read them once per call too (`this.#air(this
 *  .#root())` inside `#sweepParams`/`sweep`/`maxCurves`/`ventMaxReachableFb`), so reading them
 *  once while building the source changes nothing. */
export interface ProjectSweepSource {
    readonly driver: OpenISDDriverEmbedded;
    readonly box: Box;
    readonly nDrivers: SimpleField<number>;
    readonly driverWiring: SimpleField<'parallel' | 'series'>;
    readonly winisdOneDriverImpedance: SimpleField<boolean>;
    readonly winisdOneDriverImpedanceApplies: boolean;
    readonly Rs_ohm: SimpleField<number>;
    readonly circuitModel: SimpleField<'winisd' | 'gyrator' | 'winisdGyrator'>;
    readonly winisdDriverModel: SimpleField<boolean>;
    readonly winisdVaModel: SimpleField<boolean>;
    readonly winisdWrapPhase: SimpleField<boolean>;
    readonly winisdFlatModel: SimpleField<boolean>;
    readonly winisdAbcIntraPortVelocity: SimpleField<boolean>;
    readonly winisdPrNprResonance: SimpleField<boolean>;
    readonly winisdBesselHighpass: SimpleField<boolean>;
    readonly winisdAbcGroupDelay: SimpleField<boolean>;
    readonly winisdTlPortNoEndCorrection: SimpleField<boolean>;
    readonly rgAtDriverSide: SimpleField<boolean>;
    readonly useTransmissionLinePortModel: SimpleField<boolean>;
    readonly forceFlatResponse: SimpleField<boolean>;
    readonly filters: SimpleField<readonly Filter[]>;
    readonly driverAddedMass_kg: SimpleField<number>;
    readonly vcTempRise_K: SimpleField<number>;
    readonly loading: SimpleField<'standard' | 'isobaric'>;
    readonly winisdIsobarik?: SimpleField<boolean>;
    /** The coefficient the coil is heated with, already chosen between the driver's and the project's
     *  (`OpenISDProject.driveLoad`, `Engine.driver.coilAlfaVC_per_K`). A value, read once, like `driveVoltage_V`. */
    readonly coilAlfaVC_per_K: number;
    readonly driveVoltage_V: number;
    readonly signalNotes: readonly string[];
    readonly numericNotes: () => readonly string[];
    /** The project's air. */
    readonly air: Air;
    /** What is wrong with the conditions the air runs in (an entered temperature the air model
     *  does not support, a stated pressure, sound velocity or density at or below zero); a sweep
     *  does not run while any is. */
    readonly airIssues: readonly (EnvironmentIssue | AirIssue)[];
    readonly engine: Engine;
    readonly ventIssues: readonly VentIssue[];
    /** The rear port's own vent issues: `bandpass6`/`abc` only (their rear chamber is vented). */
    readonly rearVentIssues: readonly VentIssue[];
    readonly prIssues: readonly PrIssue[];
}

/** A stated value as the engine's optional parameter takes it: absent where nothing is stated. */
function undefinedIfNull<T>(value: T | null): T | undefined {
    return value ?? undefined;
}

/** The ENCLOSURE parameters alone — what `solveBoxParams` reads (`engine/params.ts`: `Vb`, `Vf`,
 *  `Sp`, `prSd`, `prCms`, `prMmd`), with no drive level and no sweep settings. See
 *  `boxParamsIssuesOf` for why this is separate from `sweepParamsOf`. */
function enclosureParamsOf(source: ProjectSweepSource, boxType: SimulatableBoxType): EnclosureParams {
    const {Vf, Sp, prSd, prCms, prMmd} = boxSpecificParamsOf(source, boxType);
    return {Vb: undefinedIfNull(boxVolume_m3Of(source, boxType)), Vf, Sp, prSd, prCms, prMmd};
}

/** `eg` is the drive voltage the sweep runs at: `sweepOf` passes the solved `driveVoltage_V`
 *  (gated non-null first), `maxCurvesOf` the 2.83 V reference the engine runs those curves at.
 *  `Vb` is the box volume, already gated non-null by `sweepPlanOf`. */
function sweepParamsOf(source: ProjectSweepSource, P: FrequencyGrid, eg: number, boxType: SimulatableBoxType, Vb: number): SweepJobParams {
    const box = source.box;
    let losses: {Ql?: number; Qa?: number; Qp?: number} = {};
    switch (boxType) {
        case 'sealed': losses = {Ql: box.sealed.losses.Ql.value, Qa: box.sealed.losses.Qa.value}; break;
        case 'vented': losses = {Ql: box.vented.losses.Ql.value, Qa: box.vented.losses.Qa.value, Qp: box.vented.losses.Qp.value}; break;
        case 'bandpass4': losses = {Ql: box.bandpass4.chambers.rear.losses.Ql.value, Qa: box.bandpass4.chambers.rear.losses.Qa.value}; break;
        case 'box-passive-radiator': losses = {Ql: box.passiveRadiator.losses.Ql.value, Qa: box.passiveRadiator.losses.Qa.value}; break;
        // Same "rear chamber feeds the shared slot" convention as `bandpass4` above — the
        // `winisd-lossy` branch never reads this shared `Ql`/`Qa` at all (it reads each
        // chamber's own `Qlr`/`Qar`/`Qlf`/`Qaf` off `boxSpecificParamsOf` below); this only
        // backstops `lossless`.
        case 'bandpass6': losses = {Ql: box.bandpass6.chambers.rear.losses.Ql.value, Qa: box.bandpass6.chambers.rear.losses.Qa.value}; break;
        case 'abc': losses = {Ql: box.abc.chambers.rear.losses.Ql.value, Qa: box.abc.chambers.rear.losses.Qa.value}; break;
    }

    return {
         Vb, eg,
        fmin: P.fmin,
        fmax: P.fmax,
        N: P.N,
        nDrivers: source.nDrivers.value,
        driverWiring: source.driverWiring.value,
        winisdOneDriverImpedance: source.winisdOneDriverImpedanceApplies && source.winisdOneDriverImpedance.value,
        Rs: source.Rs_ohm.value,
        circuitModel: engineCircuitModel(source.circuitModel.value, source.winisdDriverModel.value),
        winisdVaModel: source.winisdVaModel.value,
        winisdWrapPhase: source.winisdWrapPhase.value,
        winisdFlatModel: source.winisdFlatModel.value,
        winisdAbcIntraPortVelocity: source.winisdAbcIntraPortVelocity.value,
        winisdPrNprResonance: source.winisdPrNprResonance.value,
        winisdBesselHighpass: source.winisdBesselHighpass.value,
        winisdAbcGroupDelay: source.winisdAbcGroupDelay.value,
        winisdTlPortNoEndCorrection: source.winisdTlPortNoEndCorrection.value,
        Ql: losses.Ql, Qa: losses.Qa, Qp: losses.Qp,
        ...boxSpecificParamsOf(source, boxType),
        driverAddedMass: source.driverAddedMass_kg.value,
        vcTempRise: source.vcTempRise_K.value,
        loading: source.loading.value,
        winisdIsobarik: source.winisdIsobarik?.value,
        alfaVC: source.coilAlfaVC_per_K,
        rgAtDriverSide: source.rgAtDriverSide.value,
        tlPortModel: source.useTransmissionLinePortModel.value,
        forceFlatResponse: source.forceFlatResponse.value,
        filters: [...source.filters.value],
    };
}

/** This project's box volume, WHICHEVER topology is active — `Vb` in `SweepParams` is always the
 *  driver-side chamber's own volume, sealed or the equivalent for every other topology. `null`
 *  when the owner left it blank. */
function boxVolume_m3Of(source: ProjectSweepSource, boxType: SimulatableBoxType): number | null {
    const box = source.box;
    switch (boxType) {
        case 'sealed': return box.sealed.volume_m3.value;
        case 'vented': return box.vented.volume_m3.value;
        case 'bandpass4': return box.bandpass4.chambers.rear.volume_m3.value;
        case 'box-passive-radiator': return box.passiveRadiator.volume_m3.value;
        case 'bandpass6': return box.bandpass6.chambers.rear.volume_m3.value;
        case 'abc': return box.abc.chambers.rear.volume_m3.value;
    }
}

/** The fields only one box topology reads — the vent's `Sp`/`Leff` for `vented`/`bandpass4`, the
 *  passive radiator's five for `box-passive-radiator`. Geometry only (`area_m2()`,
 *  `effectiveLength_m()`), never acoustics, per the original file's header ruling. */
function boxSpecificParamsOf(source: ProjectSweepSource, boxType: SimulatableBoxType): Partial<SweepParams> {
    const box = source.box;
    switch (boxType) {
        case 'vented': {
            const Sp = box.vented.vent.totalArea_m2();
            const Leff = box.vented.vent.effectiveLength_m();
            // Fb for circuit.ts's winisd-lossy port mass (Map = 1/(ωb²·Cab), never from Leff).
            // Null only when the vent's tuning ↔ length pair is itself unsolved, which
            // ventSweepIssuesOf already refuses the sweep over before this is read.
            const Fb = box.vented.tuning_goal_hz.value;
            const portEndCorrection_m = undefinedIfNull(box.vented.vent.endCorrectionLength_m());
            return {Sp: undefinedIfNull(Sp), Leff: undefinedIfNull(Leff), Fb: undefinedIfNull(Fb), portEndCorrection_m};
        }
        case 'bandpass4': {
            const Sp = box.bandpass4.vents.front.totalArea_m2();
            const Leff = box.bandpass4.vents.front.effectiveLength_m();
            const rear = box.bandpass4.chambers.rear.losses;
            const front = box.bandpass4.chambers.front;
            // circuit.ts's bandpass4 `winisd-lossy` branch reads each chamber's OWN losses and
            // the front's own tuning — never the shared Ql/Qa/Qp above (engine/types.ts
            // `SweepParams.Qlr` doc, bugs/archive/BUG_20260927_bandpass4-box-not-winisd-form.md).
            return {
                Vf: undefinedIfNull(front.volume_m3.value), Sp: undefinedIfNull(Sp), Leff: undefinedIfNull(Leff),
                Qlr: rear.Ql.value, Qar: rear.Qa.value, Qiclfr: box.bandpass4.Qiclfr.value,
                Qlf: front.losses.Ql.value, Qaf: front.losses.Qa.value, Qpf: front.losses.Qp.value,
                Ff: undefinedIfNull(front.tuning_goal_hz.value),
                portEndCorrection_m: undefinedIfNull(box.bandpass4.vents.front.endCorrectionLength_m()),
            };
        }
        case 'box-passive-radiator': {
            // Fr for circuit.ts's winisd-lossy Ral/Raa (fixed at the box's own tuning, never
            // per-frequency). Null only when the volume/radiator/tuning-pair is itself unsolved,
            // which prSweepIssuesOf already refuses the sweep over before this is read.
            const Fr = box.passiveRadiator.systemTuning_hz.value;
            // The radiator mechanics used for the charts and tuning readouts.
            const mech = box.passiveRadiator.chartMechanics();
            return {
                prSd: undefinedIfNull(mech.Sd_m2),
                prNum: box.passiveRadiator.workingCount(),
                prMmd: undefinedIfNull(mech.Mms_kg),
                prMadd: undefinedIfNull(box.passiveRadiator.addedMass_kg.value),
                prCms: undefinedIfNull(mech.Cms_m_per_N),
                prRms: undefinedIfNull(mech.Rms_kg_per_s),
                Fr: undefinedIfNull(Fr),
            };
        }
        case 'bandpass6': {
            const rear = box.bandpass6.chambers.rear;
            const front = box.bandpass6.chambers.front;
            const Sp = box.bandpass6.vents.front.totalArea_m2();
            const Spr = box.bandpass6.vents.rear.totalArea_m2();
            const ends = ventEndCorrections_m(box.bandpass6.vents);
            // Same "each chamber's own losses, never the shared Ql/Qa/Qp" reasoning as
            // `bandpass4` above — `Bandpass6Box`'s `winisd-lossy` branch reads these directly
            // (`SweepParams.Qpr`'s own doc).
            return {
                Vf: undefinedIfNull(front.volume_m3.value), Sp: undefinedIfNull(Sp), Spr: undefinedIfNull(Spr),
                Qlr: rear.losses.Ql.value, Qar: rear.losses.Qa.value, Qpr: rear.losses.Qp.value,
                Qiclfr: box.bandpass6.Qiclfr.value,
                Qlf: front.losses.Ql.value, Qaf: front.losses.Qa.value, Qpf: front.losses.Qp.value,
                Fr: undefinedIfNull(rear.tuning_goal_hz.value), Ff: undefinedIfNull(front.tuning_goal_hz.value),
                ...ends,
            };
        }
        case 'abc': {
            const rear = box.abc.chambers.rear;
            const front = box.abc.chambers.front;
            const Sp = box.abc.vents.front.totalArea_m2();
            const Spr = box.abc.vents.rear.totalArea_m2();
            const SpIntra = box.abc.vents.intra.totalArea_m2();
            const LeffIntra = box.abc.vents.intra.effectiveLength_m();
            const ends = ventEndCorrections_m(box.abc.vents);
            return {
                Vf: undefinedIfNull(front.volume_m3.value), Sp: undefinedIfNull(Sp), Spr: undefinedIfNull(Spr),
                Qlr: rear.losses.Ql.value, Qar: rear.losses.Qa.value, Qpr: rear.losses.Qp.value,
                Qiclfr: box.abc.Qiclfr.value,
                Qlf: front.losses.Ql.value, Qaf: front.losses.Qa.value, Qpf: front.losses.Qp.value,
                Fr: undefinedIfNull(rear.tuning_goal_hz.value), Ff: undefinedIfNull(front.tuning_goal_hz.value),
                SpIntra: undefinedIfNull(SpIntra), LeffIntra: undefinedIfNull(LeffIntra),
                ...ends,
            };
        }
        // sealed has no vent or radiator.
        case 'sealed':
            return {};
    }
}

/** Which of the engine's simulable topologies this project is. */
function engineBoxTypeOf(source: ProjectSweepSource): SimulatableBoxType {
    return source.engine.box.simulatableBoxType(source.box.boxType.value);
}

/** The front and rear vents' end corrections, for WinISD's transmission-line port model. */
function ventEndCorrections_m(vents: Bandpass6Box['vents']): Pick<SweepParams, 'portEndCorrection_m' | 'rearPortEndCorrection_m'> {
    return {
        portEndCorrection_m: undefinedIfNull(vents.front.endCorrectionLength_m()),
        rearPortEndCorrection_m: undefinedIfNull(vents.rear.endCorrectionLength_m()),
    };
}

/** One port's own "neither tuning nor length stated" check — the body `ventSweepIssuesOf` used
 *  to run inline for `vented`'s single port, generalised so `bandpass6`/`abc` can run it once per
 *  chamber (each of their two ports is a `VentedChamber`/`Vent` pair on the SAME terms as
 *  `vented`'s own). `solveVent`'s issues deliberately stay empty when NO target is stated at all
 *  (pinned by `engine/vent-consistency.test.ts`: "no target chosen yet" is not a per-field
 *  error), so this guard adds the no-resonance case on top: a port that still has neither
 *  `tuning_goal_hz` nor `length_m` blocks the whole sweep, in the terms the sweep's `Leff`
 *  actually runs by. */
function portTuningIssuesOf(
    engine: ProjectSweepSource['engine'], tuningCell: {value: number | null}, vent: Box['vented']['vent'], Vb: number | null,
): readonly VentIssue[] {
    if (tuningCell.value != null || vent.length_m.value != null) return [];
    const area = vent.area_m2.value;
    const required = ['tuning_goal_hz', 'Vb_m3', 'area_m2'] as const;
    const values: Readonly<Record<typeof required[number], number | null>> =
        { tuning_goal_hz: null, Vb_m3: Vb, area_m2: area };
    const missing = required.filter((f) => !(typeof values[f] === 'number' && values[f]! > 0));
    return [engine.issues.missingInputs('length_m',
        [{formula: 'length_m from tuning_goal_hz + Vb_m3 + area_m2 (Helmholtz)', required, missing}])];
}

/** The ACTIVE vent(s)' cached issues (S2-7d2: `#resolve()` already ran `solveVent` for whichever
 *  is active, so this is a thin read, not a second solve) plus `portTuningIssuesOf`'s own guard —
 *  `vented`'s single port, `bandpass4`'s front, or BOTH of `bandpass6`/`abc`'s (their rear port is
 *  vented too, unlike `bandpass4`'s sealed rear chamber). */
function unusableTuningPorts(b: Box, box: 'vented' | 'bandpass4' | 'bandpass6' | 'abc'): number {
    const tunings: readonly TuningField[] = box === 'vented' ? [b.vented.tuning_goal_hz]
        : box === 'bandpass4' ? [b.bandpass4.chambers.front.tuning_goal_hz]
            : box === 'bandpass6' ? [b.bandpass6.chambers.rear.tuning_goal_hz, b.bandpass6.chambers.front.tuning_goal_hz]
                : [b.abc.chambers.rear.tuning_goal_hz, b.abc.chambers.front.tuning_goal_hz];
    return tunings.filter(isUnusableTuning).length;
}

/** The resolve's sentence about a port tuning stated at or below zero, reported with the sweep, which runs at a working
 *  tuning: an approximate-charts issue, so the chart is drawn and the sentence shown beside it. */
function statedTuningIssues(source: ProjectSweepSource, box: SimulatableBoxType): readonly SweepIssue[] {
    if (box !== 'vented' && box !== 'bandpass4' && box !== 'bandpass6' && box !== 'abc') return [];
    if (unusableTuningPorts(source.box, box) === 0) return [];
    return [...source.rearVentIssues, ...source.ventIssues]
        .filter(issue => issue.kind === 'inconsistent-inputs' && issue.target === 'tuning_goal_hz')
        .map(issue => source.engine.issues.approximateCharts('tuning_goal_hz', ['tuning_goal_hz'], issue.text));
}

function ventSweepIssuesOf(source: ProjectSweepSource, box: 'vented' | 'bandpass4' | 'bandpass6' | 'abc'): readonly VentIssue[] {
    const b = source.box;
    // A port tuning stated at or below zero is charted with a working tuning (`workingTuning`), so what the
    // resolve reports about that port's tuning and the length it could not give does not stop the sweep. Another
    // port's issues are kept.
    const tuningOf = (port: 'rear' | 'front'): TuningField => box === 'vented' ? b.vented.tuning_goal_hz
        : box === 'bandpass4' ? b.bandpass4.chambers.front.tuning_goal_hz
            : (box === 'bandpass6' ? b.bandpass6 : b.abc).chambers[port].tuning_goal_hz;
    const stopping = (issues: readonly VentIssue[], port: 'rear' | 'front'): readonly VentIssue[] => {
        const tuning = tuningOf(port);
        const vent = box === 'vented' ? b.vented.vent
            : box === 'bandpass4' ? b.bandpass4.vents.front
                : (box === 'bandpass6' ? b.bandpass6 : b.abc).vents[port];
        const usesFallbackTuning = isUnusableTuning(tuning);
        const hasWorkingTuning = usesFallbackTuning
            || (tuning.value !== null && Number.isFinite(tuning.value) && tuning.value > 0);
        const badEnteredLengthWithTuning = hasWorkingTuning
            && vent.length_m.entered && vent.length_m.value !== null && vent.length_m.value < 0;
        return issues.filter(issue => !((usesFallbackTuning
            && ((issue.kind === 'inconsistent-inputs' && issue.target === 'tuning_goal_hz')
                || (issue.kind === 'missing-dependencies' && issue.target === 'length_m')))
            || (badEnteredLengthWithTuning && issue.kind === 'result-refused' && issue.target === 'length_m')));
    };
    const solved = box === 'bandpass6' || box === 'abc'
        ? [...stopping(source.rearVentIssues, 'rear'), ...stopping(source.ventIssues, 'front')]
        : stopping(source.ventIssues, 'front');
    if (solved.length) return solved;
    switch (box) {
        case 'vented':
            return portTuningIssuesOf(source.engine, b.vented.tuning_goal_hz, b.vented.vent, b.vented.volume_m3.value);
        case 'bandpass4':
            return portTuningIssuesOf(source.engine, b.bandpass4.chambers.front.tuning_goal_hz,
                b.bandpass4.vents.front, b.bandpass4.chambers.front.volume_m3.value);
        case 'bandpass6':
        case 'abc': {
            const twoChamber = box === 'bandpass6' ? b.bandpass6 : b.abc;
            return [
                ...portTuningIssuesOf(source.engine, twoChamber.chambers.rear.tuning_goal_hz,
                    twoChamber.vents.rear, twoChamber.chambers.rear.volume_m3.value),
                ...portTuningIssuesOf(source.engine, twoChamber.chambers.front.tuning_goal_hz,
                    twoChamber.vents.front, twoChamber.chambers.front.volume_m3.value),
            ];
        }
    }
}

/** The PR equivalent of `ventSweepIssuesOf` — the cached issues from `#resolve()`'s own
 *  `solvePr` call. A configured radiator with NEITHER target stated still sweeps — that un-tuned
 *  state is simulable (pinned by `test/domain/project-sweep.test.ts` "a passive-radiator box
 *  simulates"), and `solvePr`'s own issues already stay empty on that terms, so there is
 *  deliberately no extra gate here, unlike `ventSweepIssuesOf`. */
function prSweepIssuesOf(source: ProjectSweepSource): readonly PrIssue[] {
    return source.prIssues.filter(issue => issue.kind !== 'approximate-charts'
        && (!('cause' in issue) || issue.target !== 'resonanceWithAddedMass_hz'));
}

/** What the box's own parameter check (`boxParamsIssuesOf`) already names, in the solvers' own keys. An issue that is only
 *  "this cannot be worked out because that is blank or not above 0" repeats it, so the one sentence about the value says it. */
function namedByBoxParams(source: ProjectSweepSource): ReadonlySet<string> {
    const keys: Readonly<Record<string, string>> = {Vb: 'Vb_m3', Vf: 'Vb_m3', Sp: 'area_m2', prSd: 'prSd_m2', prCms: 'prCms_m_per_N', prMmd: 'prMmd_kg'};
    return new Set(boxParamsIssuesOf(source).flatMap(issue => keys[issue.target] ?? []));
}

/** The active box's own sweep-level blockers, beyond what `solveBoxParams()` already reports: a
 *  vented/bandpass4 port with neither a stated tuning nor a stated port length, or a
 *  passive-radiator mismatch target with neither a stated added mass nor a stated tuning. */
function boxSweepIssuesOf(source: ProjectSweepSource, box: SimulatableBoxType): readonly SweepIssue[] {
    const issues: readonly SweepIssue[] = box === 'vented' || box === 'bandpass4' || box === 'bandpass6' || box === 'abc'
        ? ventSweepIssuesOf(source, box)
        : box === 'box-passive-radiator' ? prSweepIssuesOf(source) : [];
    const named = namedByBoxParams(source);
    // Only the tuning: a derived readout that has nothing to say beyond the value that stops it.
    return issues.filter(issue => !(issue.kind === 'missing-dependencies' && issue.target === 'tuning_goal_hz'
        && issue.routes.every(route => route.missing.length > 0 && route.missing.every(key => named.has(key)))));
}

/** A port tuning the sweep cannot use: stated, and not a finite number above zero. */
function isUnusableTuning(tuning: TuningField): boolean {
    const stated = tuning.value;
    return tuning.entered && stated !== null && !(Number.isFinite(stated) && stated > 0);
}

/** `value` as the box shows it: the number in the field's own unit, then the unit. */
function shownIn(field: NumberField, value: number): string {
    return `${field.toDisplay(value)} ${field.unitLabel()}`.trim();
}

/** A port tuning stated at or below zero is kept on the box as stated. The sweep takes the tuning the
 *  port length gives when that length is stated and above zero, else `fallback_hz`, and reports it as an
 *  approximate-charts issue. */
function workingTuning(
    checks: Engine['issues'], key: 'Fb' | 'Ff' | 'Fr', field: NumberField,
    tuning: TuningField, vent: Vent, Vb: number | null, fallback_hz: number,
): {readonly tuning_hz: number; readonly Leff_m: number | undefined; readonly issue: SweepIssue} | null {
    if (!isUnusableTuning(tuning)) return null;
    const length = vent.length_m.value;
    const lengthUsable = length !== null && Number.isFinite(length) && length > 0;
    const fromLength = lengthUsable ? vent.tuningIn_hz(Vb) : null;
    const tuning_hz = fromLength !== null && Number.isFinite(fromLength) && fromLength > 0 ? fromLength : fallback_hz;
    const end = vent.endCorrectionLength_m();
    const length_m = fromLength === tuning_hz && length !== null ? length : vent.lengthForTuning_m(Vb, tuning_hz);
    const Leff_m = end === null || length_m === null ? undefined : Math.max(0, length_m) + end;
    const basis = fromLength === tuning_hz ? `${formatFixed(tuning_hz, 1)} Hz, the tuning the port length gives` : `${tuning_hz} Hz`;
    const stated = tuning.value ?? 0;
    const text = checks.positiveValueIssue(stated, {label: field.label, shown: shownIn(field, stated), standIn: `The dashed curve is for ${basis}.`})?.text ?? '';
    return {tuning_hz, Leff_m, issue: checks.approximateCharts(key, [key], text)};
}

/** Replace the working values a stated port tuning, passive-radiator count or added mass, or intra-port length, that no design can
 *  use, and say so as an approximate-charts issue; the stated value itself stays on the box. */
function workingBoxInputs(checks: Engine['issues'], source: ProjectSweepSource, boxType: SimulatableBoxType, sweep: SweepJobParams): readonly SweepIssue[] {
    const box = source.box;
    const issues: SweepIssue[] = [];
    const apply = (found: ReturnType<typeof workingTuning>, key: 'Fb' | 'Ff' | 'Fr', leff: boolean): void => {
        if (found === null) return;
        sweep[key] = found.tuning_hz;
        if (leff) sweep.Leff = found.Leff_m;
        issues.push(found.issue);
    };
    switch (boxType) {
        case 'vented':
            apply(workingTuning(checks, 'Fb', NumberField.BOX_FB_HZ, box.vented.tuning_goal_hz, box.vented.vent,
                box.vented.volume_m3.value, startingChambersOf('bandpass4').frontTuning_hz), 'Fb', true);
            apply(workingEnteredPortLength(checks, box.vented.tuning_goal_hz, box.vented.vent,
                box.vented.volume_m3.value, 'Fb'), 'Fb', true);
            break;
        case 'bandpass4': {
            const front = box.bandpass4.chambers.front;
            apply(workingTuning(checks, 'Ff', NumberField.BOX_FFC_HZ, front.tuning_goal_hz, box.bandpass4.vents.front,
                front.volume_m3.value, startingChambersOf('bandpass4').frontTuning_hz), 'Ff', true);
            apply(workingEnteredPortLength(checks, front.tuning_goal_hz, box.bandpass4.vents.front,
                front.volume_m3.value, 'Ff'), 'Ff', true);
            break;
        }
        case 'bandpass6':
        case 'abc': {
            const two = boxType === 'abc' ? box.abc : box.bandpass6;
            const starting = startingChambersOf(boxType);
            apply(workingTuning(checks, 'Fr', NumberField.BOX_FRC_HZ, two.chambers.rear.tuning_goal_hz, two.vents.rear,
                two.chambers.rear.volume_m3.value, starting.rearTuning_hz ?? starting.frontTuning_hz), 'Fr', false);
            apply(workingTuning(checks, 'Ff', NumberField.BOX_FFC_HZ, two.chambers.front.tuning_goal_hz, two.vents.front,
                two.chambers.front.volume_m3.value, starting.frontTuning_hz), 'Ff', false);
            apply(workingEnteredPortLength(checks, two.chambers.rear.tuning_goal_hz, two.vents.rear,
                two.chambers.rear.volume_m3.value, 'Fr'), 'Fr', false);
            apply(workingEnteredPortLength(checks, two.chambers.front.tuning_goal_hz, two.vents.front,
                two.chambers.front.volume_m3.value, 'Ff'), 'Ff', false);
            if (boxType === 'abc') {
                const intra = box.abc.vents.intra;
                const length = intra.length_m.value;
                const end = intra.endCorrectionLength_m();
                if (intra.length_m.entered && length !== null && !(Number.isFinite(length) && length > 0) && end !== null) {
                    sweep.LeffIntra = STARTING_ABC_INTRA_VENT_LENGTH_M + end;
                    const field = NumberField.VENT_L_CM;
                    issues.push(checks.approximateCharts('LeffIntra', ['LeffIntra'], checks.positiveValueIssue(length,
                        {label: `${field.label} (connecting port)`, shown: shownIn(field, length), standIn: `The dashed curve is for ${shownIn(field, STARTING_ABC_INTRA_VENT_LENGTH_M)}.`})?.text ?? ''));
                }
            }
            break;
        }
        case 'box-passive-radiator': {
            const pr = box.passiveRadiator;
            const mass = pr.addedMass_kg.value;
            if (pr.addedMass_kg.entered && mass !== null && !(mass >= 0)) {
                sweep.prMadd = 0;
                const field = NumberField.PR_MADD_G;
                issues.push(checks.approximateCharts('prMadd', ['prMadd'], checks.nonNegativeValueIssue(mass,
                    {label: field.label, shown: shownIn(field, mass), standIn: `The dashed curve is for ${shownIn(field, 0)}.`})?.text ?? ''));
            }
            break;
        }
        case 'sealed': break;
    }
    return issues;
}

/** Keep a positive saved tuning for charts when its entered physical port length is impossible. */
function workingEnteredPortLength(
    checks: Engine['issues'], tuning: TuningField, vent: Vent, Vb: number | null, key: 'Fb' | 'Ff' | 'Fr',
): ReturnType<typeof workingTuning> {
    const fb = tuning.value;
    const length = vent.length_m.value;
    if (fb === null || !Number.isFinite(fb) || fb <= 0 || !vent.length_m.entered || length === null || !(length < 0)) return null;
    const physicalLength = vent.lengthForTuning_m(Vb, fb);
    const end = vent.endCorrectionLength_m();
    const Leff_m = physicalLength === null || end === null ? undefined : Math.max(0, physicalLength) + end;
    const field = NumberField.VENT_L_CM;
    return {tuning_hz: fb, Leff_m, issue: checks.approximateCharts(key, [key], checks.nonNegativeValueIssue(length,
        {label: field.label, shown: shownIn(field, length), standIn: `The dashed curve is for the port length that gives ${formatFixed(fb, 1)} Hz.`})?.text ?? '')};
}

const SWEEP_LOSSES = Object.freeze({
    Ql: 'Ql', Qa: 'Qa', Qp: 'Qp',
    Qlr: 'Ql', Qar: 'Qa', Qpr: 'Qp',
    Qlf: 'Ql', Qaf: 'Qa', Qpf: 'Qp', Qiclfr: 'Qicl',
} satisfies Partial<Record<keyof SweepParams, Parameters<typeof boxLossInput>[1]>>);

/** Replace each stated loss that is not greater than zero with WinISD's default in the sweep, and
 *  say so as an approximate-charts issue; the stated value itself stays on the box. */
function workingLosses(checks: Engine['issues'], sweep: SweepJobParams): readonly SweepIssue[] {
    const issues: SweepIssue[] = [];
    for (const [key, loss] of Object.entries(SWEEP_LOSSES)) {
        if (!isSweepLoss(key)) continue;
        const stated = sweep[key];
        if (stated === undefined) continue;
        const {value, dq} = boxLossInput(checks, loss, stated);
        sweep[key] = value;
        for (const issue of dq) issues.push(checks.approximateCharts(key, [key], issue.text));
    }
    return issues;
}

/** Keep invalid saved values in the project, using named working values only for charts. */
function workingDriverInputs(checks: Engine['issues'], sweep: SweepJobParams): readonly SweepIssue[] {
    const issues: SweepIssue[] = [];
    if (sweep.Rs !== undefined && !(Number.isFinite(sweep.Rs) && sweep.Rs >= 0)) {
        const field = NumberField.SIGNAL_RS_OHM;
        const stated = sweep.Rs;
        sweep.Rs = 0;
        issues.push(checks.approximateCharts('Rs', ['Rs'], checks.nonNegativeValueIssue(stated,
            {label: field.fullLabel, shown: shownIn(field, stated), standIn: `The dashed curve is for ${shownIn(field, 0)}.`})?.text ?? ''));
    }
    return issues;
}

function isSweepLoss(key: string): key is keyof typeof SWEEP_LOSSES {
    return Object.hasOwn(SWEEP_LOSSES, key);
}

/** A sweep's settings without its air: the job carries the air once, as plain numbers. */
export type SweepJobParams = Omit<SweepParams, 'air' | 'driverWiring' | 'winisdOneDriverImpedance'> & Required<Pick<SweepParams, 'driverWiring' | 'winisdOneDriverImpedance'>>;

/** A sweep the engine runs through `runSweepJob` and `runMaxCurvesJob`. Plain data, so it crosses
 *  a Worker boundary: the air is its c and ρ as numbers, since a structured clone drops an `Air`'s
 *  methods. */
export interface SweepJob {
    readonly driver: SweepDriver;
    readonly Le_H: number | undefined;
    readonly box: SimulatableBoxType;
    /** The project's c and ρ at the time the job was made. */
    readonly air: AirValues;
    readonly sweep: SweepJobParams;
    /** At the 2.83 V reference: the engine runs max curves there whatever `eg` it is handed. */
    readonly maxCurves: SweepJobParams;
    readonly issues: readonly SweepIssue[];
}

/** The job's frequency response, impedance and excursion. */
export function runSweepJob(simulation: SimulationEngine, job: SweepJob): SweepSolveResult {
    const result = simulation.sweep(job.driver, job.Le_H, job.box, {...job.sweep, air: new FixedAir(job.air)});
    const published = simulation.publishSweep(result);
    return {...published, issues: [...job.issues, ...published.issues]};
}

/** The job's excursion- and power-limited maximum SPL curves. */
export function runMaxCurvesJob(simulation: SimulationEngine, job: SweepJob): MaxCurvesSolveResult {
    const result = simulation.maxCurves(job.driver, job.Le_H, job.box, {...job.maxCurves, air: new FixedAir(job.air)});
    const published = simulation.publishMaxCurves(result);
    return {...published, issues: [...job.issues, ...published.issues]};
}

/** The job this project's sweep runs, or the issues that stop it. */
export type SweepPlan =
    | { readonly kind: 'ready'; readonly job: SweepJob }
    | { readonly kind: 'blocked'; readonly issues: readonly SweepIssue[] };

/** The driver as the sweep reads it. "Two-BL driver" ticked is WinISD's bug: the typed BL sets the motor's
 *  push while Qes sets the damping. Unticked there is one BL derived from Qes. */
function sweepDriverOf(source: ProjectSweepSource, air: Air): SweepDriver {
    const entered = source.driver.specs.sweepDriverIn(air);
    return source.winisdDriverModel.value ? entered : {...entered, winisdBL_Tm: null};
}

export function sweepPlanOf(source: ProjectSweepSource, P: FrequencyGrid): SweepPlan {
    const filterIssues = source.engine.filters.orderIssues(source.filters.value);
    if (filterIssues.length) return {kind: 'blocked', issues: filterIssues};
    const box = engineBoxTypeOf(source);
    if (source.airIssues.length) return {kind: 'blocked', issues: source.airIssues};
    // A driver count below 1 has no design to draw: no stand-in, the charts are refused and the box keeps what was stated.
    const driverCount = source.nDrivers.value;
    if (!(Number.isFinite(driverCount) && driverCount >= 1)) {
        const field = NumberField.DRIVER_NDRIVERS;
        const issue = source.engine.issues.positiveValueIssue(Number.isFinite(driverCount) && driverCount > 0 ? 0 : driverCount,
            {label: field.fullLabel, shown: String(driverCount), least: '1'});
        return {kind: 'blocked', issues: [source.engine.issues.resultRefused('nDrivers', `Can't draw: ${issue?.text ?? 'Num. of drivers must be at least 1.'}`)]};
    }
    const air = source.air;
    // Radiator figures of zero or less that the radiator's other figures cannot replace: the charts are not drawn.
    const radiatorRefusal = box === 'box-passive-radiator' ? source.box.passiveRadiator.chartMechanics().refusal : null;
    if (radiatorRefusal !== null) return {kind: 'blocked', issues: [source.engine.issues.resultRefused('prMmd_kg', radiatorRefusal)]};
    const boxIssues = boxSweepIssuesOf(source, box);
    if (boxIssues.length) return {kind: 'blocked', issues: boxIssues};
    // A voice-coil count the driver states below 1 has no design to draw either: refused, the box keeps what was stated.
    const coils = source.driver.specs.numVC;
    if (coils.entered && coils.value !== null && !(Number.isFinite(coils.value) && coils.value >= 1)) {
        const field = NumberField.NUMVC;
        const issue = source.engine.issues.positiveValueIssue(Number.isFinite(coils.value) && coils.value > 0 ? 0 : coils.value,
            {label: field.fullLabel, shown: String(coils.value)});
        return {kind: 'blocked', issues: [source.engine.issues.resultRefused('numVC', `Can't draw: ${issue?.text ?? 'Voicecoils must be greater than 0.'}`)]};
    }
    // A vent count below 1 (or not a whole number) has no design to draw either: refused, the box keeps what was stated.
    for (const port of source.box.ventPortsOf(box)) {
        const count = port.vent.count.value;
        if (!isPortCount(count)) {
            const field = NumberField.VENT_COUNT;
            const issue = source.engine.issues.positiveValueIssue(Number.isFinite(count) && count > 0 ? 0 : count,
                {label: field.fullLabel, shown: String(count), least: '1'});
            return {kind: 'blocked', issues: [source.engine.issues.resultRefused('Fb', `Can't draw: ${issue?.text ?? 'Number of vents must be at least 1.'}`)]};
        }
    }
    // A radiator count below 1 has no design to draw, like a driver count below 1: refused, nothing stands in for it.
    if (box === 'box-passive-radiator') {
        const count = source.box.passiveRadiator.count.value;
        if (!(Number.isFinite(count) && count >= 1)) {
            const field = NumberField.PR_NUM;
            const issue = source.engine.issues.positiveValueIssue(Number.isFinite(count) && count > 0 ? 0 : count,
                {label: field.fullLabel, shown: String(count), least: '1'});
            return {kind: 'blocked', issues: [source.engine.issues.resultRefused('prNum', `Can't draw: ${issue?.text ?? 'Num. of PRs must be at least 1.'}`)]};
        }
    }
    // A radiator box with neither an added mass nor a tuning to work one out from has nothing to draw from:
    // one plain sentence, where every chart would otherwise report an undefined number.
    if (box === 'box-passive-radiator' && source.box.passiveRadiator.addedMass_kg.value === null) {
        return {kind: 'blocked', issues: [source.engine.issues.resultRefused('prMadd',
            "Can't draw: Passive radiator added mass is blank and there is no target tuning to work it out from. Enter an added mass or a target tuning.")]};
    }
    // A blank or non-positive box volume, front volume, vent area, radiator or intra port: the
    // engine's own precondition names it ("Box volume (Vb) must be greater than zero").
    const paramIssues = boxParamsIssuesOf(source);
    const Vb = boxVolume_m3Of(source, box);
    if (paramIssues.length || Vb === null) return {kind: 'blocked', issues: paramIssues};
    const sweep = sweepParamsOf(source, P, source.driveVoltage_V, box, Vb);
    const maxCurves = sweepParamsOf(source, P, 2.83, box, Vb);
    if (box === 'box-passive-radiator') {
        maxCurves.prXmax = undefinedIfNull(source.box.passiveRadiator.radiator.spec.excursionLimit('Xmax', source.engine.pr).value);
    }
    const checks = source.engine.issues;
    const issues = [...workingLosses(checks, sweep), ...workingDriverInputs(checks, sweep), ...statedTuningIssues(source, box), ...workingBoxInputs(checks, source, box, sweep)];
    for (const filter of source.filters.value) {
        const issue = source.engine.filters.issue(filter);
        if (issue !== null && filter.enabled) issues.push(checks.approximateCharts('filters', ['filters'], issue.text));
    }
    const hasUnusablePortTuning = (box === 'vented' || box === 'bandpass4' || box === 'bandpass6' || box === 'abc')
        && unusableTuningPorts(source.box, box) > 0;
    for (const note of source.numericNotes()) {
        if (hasUnusablePortTuning && note.startsWith('Tuning freq ')) continue;
        issues.push(checks.approximateCharts('numeric-entry', ['numeric-entry'], note));
    }
    for (const note of source.signalNotes) issues.push(checks.approximateCharts('eg', ['eg'], note));
    workingLosses(checks, maxCurves);
    workingDriverInputs(checks, maxCurves);
    workingBoxInputs(checks, source, box, maxCurves);
    // The air, counts, series resistance, grid, losses and tunings: the engine's own rules.
    const radiatorWarning = box === 'box-passive-radiator' ? source.box.passiveRadiator.chartMechanics().warning : null;
    if (radiatorWarning !== null) issues.push(checks.approximateCharts('prMmd_kg', ['prMmd_kg'], radiatorWarning));
    if (box === 'box-passive-radiator') issues.push(...source.prIssues.filter(issue => issue.kind === 'approximate-charts'));
    const settings = source.engine.simulation.solveSweepSettings(box, {...sweep, air});
    if (settings.issues.length) return {kind: 'blocked', issues: settings.issues};
    return {kind: 'ready', job: {
        driver: sweepDriverOf(source, air),
        Le_H: undefinedIfNull(source.driver.specs.terminalMotor().Le_H),
        box,
        air: {c: air.c(), rho: air.rho()},
        sweep,
        maxCurves,
        issues,
    }};
}

/** The frequency response, impedance and excursion this design produces — or the issues that
 *  stopped it, each NAMING the quantity the driver does not state. A bare null would say only
 *  "cannot simulate", which is what a caller cannot act on. `values` is null when a field this
 *  project itself needs to sweep (its box volume, its drive voltage) is not yet stated. */
export function sweepOf(source: ProjectSweepSource, P: FrequencyGrid): SweepSolveResult {
    const plan = sweepPlanOf(source, P);
    if (plan.kind === 'blocked') return {values: null, issues: [...plan.issues]};
    return runSweepJob(source.engine.simulation, plan.job);
}

/** The excursion- and power-limited maximum SPL curves. Reports on the same terms as `sweepOf`,
 *  but does not need a stated drive level: the engine runs these curves at the 2.83 V reference
 *  whatever `eg` it is handed, so that reference is passed here outright. */
export function maxCurvesOf(source: ProjectSweepSource, P: FrequencyGrid): MaxCurvesSolveResult {
    const plan = sweepPlanOf(source, P);
    if (plan.kind === 'blocked') return {values: null, issues: [...plan.issues], driverPrerequisites: []};
    return runMaxCurvesJob(source.engine.simulation, plan.job);
}

/** What is wrong with this project's enclosure parameters — checked BEFORE a sweep, so a caller
 *  can refuse rather than plot nonsense. Empty when nothing is wrong. */
export function boxParamsIssuesOf(source: ProjectSweepSource): readonly BoxParamsIssue[] {
    const box = engineBoxTypeOf(source);
    return source.engine.simulation.solveBoxParams(box, enclosureParamsOf(source, box)).issues;
}

/** The tuning the vent as built actually produces. A precomputed readout — null, with a
 *  not-available cell, when the box is not vented or the geometry is incomplete. */
export function ventAchievedFbOf(source: ProjectSweepSource): Readable<number | null> & Calculated {
    return new CalculatedFieldImpl<number | null>(() => {
        if (source.box.boxType.value !== 'vented') {
            return absentCell<number>('ventAchievedFb');
        }
        const Vb = source.box.vented.volume_m3.value;
        const v = source.box.vented.vent.tuningIn_hz(Vb);
        return v === null
            ? absentCell<number>('ventAchievedFb')
            : calculatedCell<number | null>('ventAchievedFb', v);
    });
}

/** The highest tuning this vent can reach in this volume (its L=0 ceiling). A precomputed
 *  readout — not-available when the box is not vented or the geometry is incomplete. */
export function ventMaxReachableFbOf(source: ProjectSweepSource): Readable<number | null> & Calculated {
    return new CalculatedFieldImpl<number | null>(() => {
        if (source.box.boxType.value !== 'vented') {
            return absentCell<number>('ventMaxReachableFb');
        }
        const Vb = source.box.vented.volume_m3.value;
        const Sp = source.box.vented.vent.area_m2.value;
        if (Vb === null || !(Vb > 0) || Sp === null) {
            return absentCell<number>('ventMaxReachableFb');
        }
        const count = workingVentCount(source.box.vented.vent.count.value);
        const v = source.engine.vent.tuningFromLength(Vb, 0, Sp, count, source.air, source.box.vented.vent.endCorrection_m.value);
        return calculatedCell<number | null>('ventMaxReachableFb', v);
    });
}
