import {type Engine} from '../../engine/index.js';
import type { Air, BoxParamsIssue, DriveLoad, ChartId, DriverError, Filter, MaxCurvesResult, MaxCurvesSolveResult, SweepPeaks, SweepResult, SweepSolveResult } from '../../engine/index.js';
import { driveLoadOf } from './driveLoad.js';
import { dateStamp, realAppContext } from '../appContext.js';
import type { AppServices } from '../appContext.js';
import { defaultedField, focus, simpleField } from '../cell.js';
import type { Calculatable, Calculated, Clearable, Entered, Precise, Readable, SimpleField, Unsolvable, Writable } from '../cell.js';
import type { AirIssue, EnvironmentIssue } from '../../engine/index.js';
import { airOf } from './projectAir.js';
import { DEFAULT_SOURCE_RESISTANCE_OHM } from '../../fields/defaults.js';
import {NumberField} from '../../fields/field.js';
import type { OpenISDProjectJson, OpenISDProjectSessionJson } from '../openisdSchema.js';
import type { Box } from '../box/box.js';
import type { FrequencyGrid } from '../box/frequencyGrid.js';
import { OpenISDBox } from '../box/openISDBox.js';
import { OpenISDDriver } from '../driver/openISDDriver.js';
import { OpenISDDriverEmbedded } from '../driver/openISDDriverEmbedded.js';
import type { DiscardChallenge } from './discardChallenge.js';
import { stringifyWithOverflow } from '../../json/stringifyWithOverflow.js';
import type { DragRange } from './dragRange.js';
import { errorSwitchStatesOf } from './errorSwitches.js';
import type { ErrorSwitchStates } from './errorSwitches.js';
import { ProjectAdvanced } from './projectAdvanced.js';
import { ProjectChartsView, type OpenCharts } from './projectChartsView.js';
import { airFieldsOver } from './projectAir.js';
import type { AirField, AirFields } from './projectAir.js';
import { storedTextOf, owprTextOf, parseOwprSession, parseOwprSessionRepairing, sessionOf } from './projectSerialization.js';
import type { FieldPath } from '../schemaRepair.js';
import { boxParamsIssuesOf, maxCurvesOf, sweepOf, sweepPlanOf, ventAchievedFbOf, ventMaxReachableFbOf } from './projectSweep.js';
import type { ProjectSweepSource, SweepPlan } from './projectSweep.js';
import { ProjectContext, type WhatIfReference } from '../driver/driverContext.js';
import {numericProjectProblems, projectProblemsOf, type ProjectProblem} from './projectProblems.js';

import { withNullEmbeddedDriverId } from './nullDriverId.js';
import type { ProjectIssues } from './projectIssues.js';
import { ProjectCoilWiring } from './projectCoilWiring.js';
import { ProjectMeta } from './projectMeta.js';
import { ProjectListeners } from './projectListeners.js';
import { resolveProject, usableRe } from './projectResolve.js';
import { PROJECT_DEFAULT_DRIVER_WIRING } from './driverWiringDefault.js';
import { ProjectSignal } from './projectSignal.js';
import { enteredEntry } from '../specEntry.js';
import { TuneLimits } from './tuneLimits.js';
import { tuneViewOf } from './tuneView.js';
import type { TuneView } from './tuneView.js';

// The domain declares its state here. JSON shapes live in `openisdSchema.ts`.
// Internal JSON types are never re-exported from `domain/index.ts`.
//
// A module-scoped WeakMap bridge (`notifyProject`/`subscribeToProject`) lets
// `ManagedProject` observe internal `OpenISDProject` changes without exposing
// state publicly.
//
// This class holds the record (`#saved`/`#edited`/`#whatif`/`#engine` — see
// `architecture-project-has-three-fields.test.ts`) and the public surface built fresh from it on
// every access, same as `driver`/`box` always have. Responsibility split across sibling modules
// by area: `projectResolve.ts` (the solve cascade),
// `projectMeta.ts` (name/creator/description), `projectEnvironment.ts` (temp/humidity/pressure),
// `projectSignal.ts` (drive power/voltage), `projectAdvanced.ts` (filters and the WinISD
// compatibility switches), `projectChartsView.ts` (which charts, trace colour, sweep N),
// `projectSerialization.ts` (.wpr/.owpr text), `projectSweep.ts` (the engine sweep/max-curves
// call and its enclosure/box-specific parameter building). Each is built fresh over a lens/source
// this class hands it, never held as a stored collaborator — `cursorF`/`pinnedF`/`cursorLocked`/
// `dragRange` are the one documented exception, staying as this class's own private fields.

/** A project as it opened. */
export interface OpenedProject {
    readonly project: OpenISDProject;
}

/** The port-velocity limit line where a project does not state one. */
const DEFAULT_PORT_VELOCITY_LIMIT_M_PER_S = 17;

export class OpenISDProject {
    /** THE project's identity, and IN-MEMORY ONLY — deliberately a class field rather than a
     *  member of `OpenISDProjectJson`, which is what makes "internal only" structural instead of
     *  a rule someone has to remember: the record is the only thing that is ever serialised, so
     *  an id that is not in it CANNOT reach a file or a link.
     *
     *  It exists so the running app can tell two open projects apart when their names collide,
     *  and so a store — or a focus pointer — can key on something stable. */
    #uuid: string;

    /** The project as of the last save. Never mutated: every write builds a new record. */
    #saved: OpenISDProjectJson;

    /** The project including every change since the last save, or null when no change has been
     *  made. Always a COMPLETE record, never a partial one. */
    #edited: OpenISDProjectJson | null = null;

    /** The transient tuning session. It is never promoted or serialized. */
    #whatif: {
        record: OpenISDProjectJson;
        reference?: NonNullable<Parameters<WhatIfReference>[0]>;
    } | null = null;

    readonly #listeners = new ProjectListeners();

    /** The one calculation surface this project uses. INJECTED — never constructed here, never
     *  reached through a module-scoped instance. Every acoustic figure the project reports comes
     *  from this reference and from nowhere else. */
    readonly #engine: Engine;

    /** The clock `modified` is stamped from. */
    readonly #appContext: AppServices;

    /** The current layer's cached issues — see the class doc comment's "ONE EXCEPTION". */
    #issues: ProjectIssues = { driver: [], signal: [], vent: [], rearVent: [], pr: [], radiator: [], sealed: [], ventTuningExtra: null, air: [] };

    private constructor(saved: OpenISDProjectJson, uuid: string, engine: Engine, appContext: AppServices) {
        this.#saved = saved;
        this.#uuid = uuid;
        this.#engine = engine;
        this.#appContext = appContext;
        this.#resolve();
    }

    /** Editing the same What-if input again changes it from the same starting parts.
     *  The sweep always uses the current record, including an unusable entered value. */
    #referenceForWhatIf(edit: Parameters<WhatIfReference>[0]): ReturnType<WhatIfReference> {
        const session = this.#whatif;
        if (session === null) return undefined;
        if (edit === null) {
            delete session.reference;
            return undefined;
        }
        if (session.reference?.field !== edit.field) session.reference = edit;
        return session.reference.shown;
    }

    /** A window onto a driver embedded in `root`'s whole record — `get driver()` below is
     *  `#driverOver(this.#root())`; `#resolve()` calls it with a DIRECT (non-notifying) root of
     *  its own instead. One construction, parameterised by which lens backs it. */
    #driverOver(root: SimpleField<OpenISDProjectJson>): OpenISDDriverEmbedded {
        return OpenISDDriverEmbedded.wrap(
            focus(focus(root, 'driverEmbedding'), 'device'),
            this.#engine,
            ProjectContext.of(() => this.#airOver(root), () => this.isWhatIfActive(), edit => this.#referenceForWhatIf(edit)),
            () => this.#issues.driver,
            () => this.#appContext.newId(),
            () => root.value.driverEmbedding.VCCon,
            () => root.value.advanced.winisdCoilWiringReBlOnly === true,
        );
    }

    /** The five air fields of `root`, over its environment record. Their marks are read live from
     *  the last resolve. */
    #airFieldsOver(root: SimpleField<OpenISDProjectJson>) {
        return airFieldsOver(focus(root, 'environment'), () => this.#issues.air);
    }

    /** `root`'s air: its c and ρ, which every resolve settles. */
    #airOver(root: SimpleField<OpenISDProjectJson>): Air {
        return airOf(this.#airFieldsOver(root), this.#engine.environment);
    }

    /** The embedded driver — built fresh from the current record on every access, never held: the
     *  project has exactly three stored fields (`#saved`/`#edited`/`#engine`;
     *  `#issues` is a derived cache, not project state — see
     *  the class doc comment), and every other public member is a getter mirroring the record's
     *  own structure. */
    get driver(): OpenISDDriverEmbedded {
        return this.#driverOver(this.#root());
    }

    /** A window onto the box embedded in `root`'s whole record — `get box()` below is
     *  `#boxOver(this.#root())`; `#resolve()` calls it with a DIRECT (non-notifying) root of its
     *  own instead. Mirrors `#driverOver` exactly (S2-7d2). */
    #boxOver(root: SimpleField<OpenISDProjectJson>): OpenISDBox {
        return OpenISDBox.wrap(focus(root, 'box'), {
            driver: this.#driverOver(root),
            engine: this.#engine,
            load: () => driveLoadOf(root, this.#driverOver(root)),
            issues: () => this.#issues,
            ventTuningExtra: () => this.#issues.ventTuningExtra,
            air: () => this.#airOver(root),
        });
    }

    /** Apply an edit to the project's driver while keeping the project's coil wiring choice. */
    applyDriverEdit(source: OpenISDDriver): void {
        this.driver.update(source.copyAsNew(() => this.#appContext.newId()));
    }

    /** Install a replacement driver and follow its measured coil wiring. */
    setDriver(source: OpenISDDriver): void {
        this.applyDriverEdit(source);
        this.coilWiring.clear();
    }

    /** Adopt a driver that came from outside this project — a library pick, or a `.wdr`/`.owdr`
     *  file just parsed. Same write as `setDriver`, with a name that says where the driver came
     *  from. Deep-clones — the file's/library's driver and this project's share no nested object
     *  afterward. */
    loadDriver(source: OpenISDDriver): void {
        if (source instanceof OpenISDDriverEmbedded) {
            throw new Error('loadDriver(): source must be a standalone OpenISDDriver, not an embedded project driver');
        }
        this.setDriver(source);
    }

    /** How many units of the embedded driver this project's array uses, and how they're wired
     *  together — array-level facts, not facts about the driver itself. A clear
     *  goes back to one driver. */
    get nDrivers(): SimpleField<number> & Clearable {
        return defaultedField(focus(this.#slot('driverEmbedding'), 'nDrivers'), 1);
    }

    /** Driver wiring connects the array members and, in the physical Iso-Barik model, the two drivers in each pair. */
    get driverWiring(): SimpleField<'parallel' | 'series'> {
        const lens = focus(this.#slot('driverEmbedding'), 'driverWiring');
        return {
            get value() { return lens.value ?? PROJECT_DEFAULT_DRIVER_WIRING; },
            set: (wiring: 'parallel' | 'series') => lens.set(wiring),
        };
    }

    /** "Coil wiring": how the user wires a multi-coil driver's own coils, beside the wiring it was
     *  measured in. The amplifier-side figures use it; the stored ones stay as published. */
    get coilWiring(): ProjectCoilWiring {
        return new ProjectCoilWiring(this.#slot('driverEmbedding'), this.driver, this.#engine);
    }

    /** Thermal power compression: coil temperature rise under drive, Kelvin. */
    get vcTempRise_K(): SimpleField<number> {
        return focus(this.#slot('driverEmbedding'), 'vcTempRise_K');
    }

    /** The amplifier's own source/output resistance loading this array. A clear goes back to
     *  0.1 ohm. */
    get Rs_ohm(): SimpleField<number> & Clearable {
        return defaultedField(focus(this.#slot('driverEmbedding'), 'Rs_ohm'), DEFAULT_SOURCE_RESISTANCE_OHM);
    }

    /** Mass this project's array adds to the driver — its own hardware, not a fact about the
     *  driver itself. */
    get driverAddedMass_kg(): SimpleField<number> {
        return focus(this.#slot('driverEmbedding'), 'driverAddedMass_kg');
    }

    /** This array's own voice-coil resistance temperature coefficient, SI 1/K — independent of
     *  the driver's own datasheet `driver.alfaVC_per_K` (WinISD stores these separately, and
     *  they can diverge). The sums heat the coil with the driver's own value when it is not 0, and with this one
     *  otherwise or with "Coil coefficient from project" ticked (QO953.c16; `driveLoad.alfaVC_per_K`). */
    get alfaVC_per_K(): SimpleField<number> {
        return focus(this.#slot('driverEmbedding'), 'alfaVC_per_K');
    }

    /** What loads this project's driver beyond the driver itself (source resistance, driver count, loading and coil heating): the
     *  figures the Box tab's sealed readout, the sealed volume a typed Qtc gives, the charts and the Signal tab's power are
     *  worked out under. */
    get driveLoad(): DriveLoad {
        const root = this.#root();
        return driveLoadOf(root, this.#driverOver(root));
    }

    /** WinISD Driver tab "Standard" / "Iso-Barik" radio. */
    get loading(): SimpleField<'standard' | 'isobaric'> {
        return focus(this.#slot('driverEmbedding'), 'loading');
    }

    /** Reproduce WinISD’s Iso-Barik bug only when the project explicitly opts in. */
    get winisdIsobarik(): SimpleField<boolean> {
        const lens = focus(this.#slot('driverEmbedding'), 'winisdIsobarik');
        return {
            get value() { return lens.value === true; },
            set: (value: boolean) => lens.set(value),
        };
    }

    /** The box — handed the DRIVER and the ENGINE: a chamber's resonance depends on the driver it
     *  loads, and the box reads the driver through its PUBLIC field surface, never its record.
     *  Built fresh on every access, same reasoning as `driver`. */
    get box(): Box {
        return this.#boxOver(this.#root());
    }

    /** The port air velocity, m/s, every port-velocity chart draws as its limit line. 17 m/s
     *  where the project does not say. Whether WinISD has such a setting is unverified. */
    get portVelocityLimit_m_per_s(): SimpleField<number> {
        const lens = focus(this.#slot('box'), 'portVelocityLimit_m_per_s');
        return {
            get value() { return lens.value ?? DEFAULT_PORT_VELOCITY_LIMIT_M_PER_S; },
            set: (v: number) => lens.set(v),
        };
    }

    /** This project's metadata window, built fresh on every access — same reasoning as
     *  `driver`/`box` above. */
    #meta(): ProjectMeta {
        return ProjectMeta.wrap(this.#slot('meta'));
    }

    /** What the user calls this project. A LABEL, not an identity — two projects may share one,
     *  which is exactly why `uuid()` exists. */
    get name(): SimpleField<string> {
        return this.#meta().name;
    }

    /** The name a layout shows for this project: its own name, else its driver's brand and model. */
    title(): string {
        const name = this.name.value;
        if (name) return name;
        return [this.driver.brand.value, this.driver.model.value].filter(x => x.length > 0).join(' ');
    }

    /** WinISD Project tab: who made this project, and when. */
    get creator(): SimpleField<string> {
        return this.#meta().creator;
    }

    get created(): SimpleField<string> {
        return this.#meta().created;
    }

    get modified(): SimpleField<string> {
        return this.#meta().modified;
    }

    /** WinISD Project tab: the user's own note about this project. Stored, never interpreted. */
    get description(): Readable<string> & Entered & Writable<string> {
        return this.#meta().description;
    }

    /** The signal-chain filter list. */
    get filters(): SimpleField<readonly Filter[]> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).filters;
    }

    /** Force-flat auto-EQ — WinISD Advanced "Force flat response". */
    get forceFlatResponse(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).forceFlatResponse;
    }

    /** Model ports as a lossy transmission line instead of a lumped mass — WinISD Advanced
     *  "Use transmission line-model for port simulation". */
    get useTransmissionLinePortModel(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).useTransmissionLinePortModel;
    }

    /** WinISD Advanced "Rg is at driver side" — whether the amplifier's source resistance
     *  (`Rs_ohm`) is applied per driver or once across the whole array. */
    get rgAtDriverSide(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).rgAtDriverSide;
    }

    /** WinISD Advanced "Simulate voice coil inductance" — includes Le in the acoustic circuit
     *  model (gyrator) rather than just the impedance plot (winisd). 'winisdGyrator' is WinISD's
     *  own inductance-on model. */
    get circuitModel(): SimpleField<'winisd' | 'gyrator' | 'winisdGyrator'> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).circuitModel;
    }

    /** WinISD Advanced "SPL graph is Xmax limited" — whether the SPL chart shows the
     *  Xmax-backed-off curve instead of the unclamped one. Display only. */
    get splGraphIsXmaxLimited(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).splGraphIsXmaxLimited;
    }

    /** WinISD Advanced / Compatibility "Two-BL driver" — whether engine sweeps
     *  substitute the driver WinISD's own simulation acts on, `Mms = 1/((2π·Fs)²·Cms)`,
     *  `Rms = 2π·Fs·Mms/Qms` and `BL = √(Re/(2π·Fs·Qes·Cms))`, for entered values that conflict
     *  with them (measured 2026-09-26, docs/research/WINISD_PARITY.md). Off where a project does
     *  not say. */
    get winisdDriverModel(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdDriverModel;
    }

    /** WinISD Compatibility "Re without Rg": Re where Re + Rg belongs, as WinISD
     *  does — the amplifier apparent load power chart P·Re·|Hf|²/|Z + Rg|, and the power/voltage
     *  relation P = N·V²/Re (BUG_20260927_winisd-va-uses-re-not-re-plus-rg). Off: the apparent
     *  power the amplifier delivers, P·(Re + Rg)·|Hf|²/|Z_amp|, and P = N·V²/(Re + Rg). Off where
     *  a project does not say. */
    get winisdVaModel(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdVaModel;
    }

    /** WinISD Compatibility "Phase wrapping" — see `ProjectAdvanced.winisdWrapPhase`. */
    get winisdWrapPhase(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdWrapPhase;
    }

    /** WinISD Compatibility "Sealed picker volume" — see `ProjectAdvanced.winisdSealedPicker`. */
    get winisdSealedPicker(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdSealedPicker;
    }

    /** WinISD Compatibility "Simplified ABC intra-port velocity" — see `ProjectAdvanced.winisdAbcIntraPortVelocity`. */
    get winisdAbcIntraPortVelocity(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdAbcIntraPortVelocity;
    }

    /** Wiring applies to an array or to the two motors of a physical Iso-Barik pair. */
    get driverWiringApplies(): boolean {
        return this.nDrivers.value >= 2 || (this.loading.value === 'isobaric' && !this.winisdIsobarik.value);
    }

    /** The physical Iso-Barik model already shows the impedance of one pair. */
    get winisdOneDriverImpedanceApplies(): boolean {
        return this.nDrivers.value >= 2 && (this.loading.value === 'standard' || this.winisdIsobarik.value);
    }

    /** "Simplified ABC intra-port velocity" acts on the open box: an ABC box only. */
    get winisdAbcIntraPortVelocityApplies(): boolean {
        return this.box.boxType.value === 'abc';
    }

    /** WinISD Compatibility "PR Npr resonance" — see `ProjectAdvanced.winisdPrNprResonance`. */
    get winisdPrNprResonance(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdPrNprResonance;
    }

    /** WinISD Compatibility "Bessel high-pass" — see `ProjectAdvanced.winisdBesselHighpass`. */
    get winisdBesselHighpass(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdBesselHighpass;
    }

    /** WinISD Compatibility "ABC group delay" — see `ProjectAdvanced.winisdAbcGroupDelay`. */
    get winisdAbcGroupDelay(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdAbcGroupDelay;
    }

    /** WinISD Compatibility "TL port without end correction" — see `ProjectAdvanced.winisdTlPortNoEndCorrection`. */
    get winisdTlPortNoEndCorrection(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdTlPortNoEndCorrection;
    }

    /** WinISD Compatibility "Coil wiring: Re and BL only" — see `ProjectAdvanced.winisdCoilWiringReBlOnly`. */
    get winisdCoilWiringReBlOnly(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdCoilWiringReBlOnly;
    }

    /** The controls that reproduce a known WinISD error: which carry the warning look, whether each
     *  applies to the open box, and whether it is reproducing the error now. */
    get errorSwitches(): ErrorSwitchStates {
        return errorSwitchStatesOf({
            boxType: this.box.boxType.value,
            winisdDriverModel: this.winisdDriverModel.value,
            winisdVaModel: this.winisdVaModel.value,
            winisdPrNprResonance: this.winisdPrNprResonance.value,
            winisdBesselHighpass: this.winisdBesselHighpass.value,
            nDrivers: this.nDrivers.value,
            nPassiveRadiators: this.box.passiveRadiator.count.value,
            hasBesselHighpass: this.filters.value.some(f => f.type === 'highpass' && f.family === 'bessel' && f.enabled),
            winisdAbcGroupDelay: this.winisdAbcGroupDelay.value,
            winisdSealedPicker: this.winisdSealedPicker.value,
            winisdTlPortNoEndCorrection: this.winisdTlPortNoEndCorrection.value,
            winisdCoilWiringReBlOnly: this.winisdCoilWiringReBlOnly.value,
            coilWiringApplies: this.coilWiring.canChoose,
            tlPortModel: this.useTransmissionLinePortModel.value,
            winisdIsobarik: this.winisdIsobarik.value,
            isobarik: this.loading.value === 'isobaric',
            winisdProjectAlfaVC: this.winisdProjectAlfaVC.value,
            coilAlfaVCChoiceMatters: this.vcTempRise_K.value !== 0
                && this.driver.coilAlfaVC_per_K(this.alfaVC_per_K.value, false) !== this.driver.coilAlfaVC_per_K(this.alfaVC_per_K.value, true),
        });
    }

    /** WinISD Compatibility "Coil coefficient from project" — see `ProjectAdvanced.winisdProjectAlfaVC`. */
    get winisdProjectAlfaVC(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdProjectAlfaVC;
    }

    /** WinISD Compatibility "Impedance of one driver" — see `ProjectAdvanced.winisdOneDriverImpedance`. Saved and loaded only. */
    get winisdOneDriverImpedance(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdOneDriverImpedance;
    }

    /** WinISD Compatibility "Uncapped flat response" — see `ProjectAdvanced.winisdFlatModel`. */
    get winisdFlatModel(): SimpleField<boolean> {
        return ProjectAdvanced.wrap(this.#slot('advanced'), this.#slot('filters')).winisdFlatModel;
    }

    /** Which charts are open (S10/QO130) — PROJECT-scoped, reversing QO90 for this field.
     *  Empty when absent (a project saved before S10, or a fresh one). Plain strings, not
     *  `ChartId`: this is PERSISTED project data (`.owpr`), so it must stay readable across a
     *  version skew that adds/removes chart ids — `parseChartId` (`chart/series.ts`)
     *  does the string↔member conversion at the UI boundary. */
    get graphs(): SimpleField<readonly string[]> {
        return this.#chartsView().graphs;
    }

    /** Which charts this project's box type shows, in WinISD's own chart-menu order — a design
     *  decision, not a UI one (bugs/archive/BUG_20260927_winisd-charts-missing.md): port charts only
     *  for a ported box, PR charts only for a radiator, the ten system charts and the three
     *  EQ/filter charts always. The UI shows exactly the ids this returns, never a second list
     *  of "which charts apply". */
    get charts(): readonly ChartId[] {
        return this.#chartsView().charts;
    }

    #chartsView(): ProjectChartsView {
        return new ProjectChartsView(this.#slot('charts'), this.#engine.box, () => this.box.boxType.value);
    }

    /** The charts shown at once, stacked (see `OpenCharts`). */
    get openCharts(): OpenCharts {
        return this.#chartsView().openCharts;
    }

    /** The graph cursor/selection (S10/QO130) — PROJECT-scoped, reversing QO90: two open
     *  projects must not share one cursor. Written on every mousemove during hover/drag, so
     *  QO168 keeps these four OUT of the saved record entirely: plain private
     *  instance fields, never `OpenISDProjectJson`/`.owpr` (unlike `graphs` above,
     *  which DO persist) — a documented exception in
     *  `architecture-project-has-three-fields.test.ts`. `#notify()` alone on write — no
     *  `#slot()`, no `#edited` clone, no `#resolve()` cascade; a mousemove has nothing for the
     *  solver to recompute. */
    #cursorF: number | null = null;
    #pinnedF: number | null = null;
    #cursorLocked = false;
    #dragRange: DragRange | null = null;

    get cursorF(): SimpleField<number | null> {
        return simpleField(() => this.#cursorF, (v) => { this.#cursorF = v; this.#notify(); });
    }

    /** The crosshair's pinned/snapped frequency — see `cursorF` above. */
    get pinnedF(): SimpleField<number | null> {
        return simpleField(() => this.#pinnedF, (v) => { this.#pinnedF = v; this.#notify(); });
    }

    /** Whether the crosshair is locked to `pinnedF` rather than following the pointer. */
    get cursorLocked(): SimpleField<boolean> {
        return simpleField(() => this.#cursorLocked, (v) => { this.#cursorLocked = v; this.#notify(); });
    }

    /** The dragged frequency-band selection, or null when none is active. */
    get dragRange(): SimpleField<DragRange | null> {
        return simpleField(() => this.#dragRange, (v) => { this.#dragRange = v; this.#notify(); });
    }

    /** The project's trace/legend colour (a CSS colour), saved in the project file; null until
     *  first assigned. Chart view state, so `isModified()` ignores it. */
    get traceColor(): SimpleField<string | null> {
        return this.#chartsView().traceColor;
    }

    /** Give the project its trace colour as ground state: written to the saved record, and to the
     *  unsaved edits when there are any, so being given a colour is never itself an unsaved change
     *  and every tab stores the same record. */
    stampTraceColor(color: string): void {
        const coloured = (json: OpenISDProjectJson): OpenISDProjectJson => ({...json, charts: {...json.charts, traceColor: color}});
        this.#saved = coloured(this.#saved);
        if (this.#edited) this.#edited = coloured(this.#edited);
        if (this.#whatif) this.#whatif.record = coloured(this.#whatif.record);
        this.#notify();
    }

    /** A record ENTERS the process here. A record carries no identity, so one is minted — two
     *  wraps of one record are two independently editable projects, which is what opening a FILE
     *  twice should give. */
    static wrap(json: OpenISDProjectJson, engine: Engine, appContext: AppServices = realAppContext): OpenISDProject {
        return this.wrapWithIdentity(withNullEmbeddedDriverId(json), appContext.newId(), engine, appContext);
    }

    /**
     * Wrap a record under an identity the caller already holds. FOR A STORE READ, AND NOTHING
     * ELSE: a store key was minted in this process, so adopting it back is restoring an identity,
     * not importing a foreign one. Without this, a project loaded from the store gets a new
     * identity and its next save writes to a NEW key, orphaning the entry it came from
     * (`bugs/archive/BUG_20260826_reopening_a_stored_project_duplicates_its_store_entry.md`).
     *
     * NOT for a file: a file's id was minted by another process and is provenance, never a key
     * (the driver precedent, QO81).
     */
    static wrapWithIdentity(json: OpenISDProjectJson, uuid: string, engine: Engine, appContext: AppServices = realAppContext): OpenISDProject {
        return new OpenISDProject(json, uuid, engine, appContext);
    }

    /** Wrap a stored session (saved and edited states) under an adopted identity. */
    static wrapSession(session: OpenISDProjectSessionJson, engine: Engine, appContext: AppServices = realAppContext): OpenISDProject {
        return OpenISDProject.#restoreSession(session, engine, appContext).project;
    }

    static #restoreSession(session: OpenISDProjectSessionJson, engine: Engine, appContext: AppServices): OpenedProject {
        const project = new OpenISDProject(withNullEmbeddedDriverId(session.saved), session.id, engine, appContext);
        if (session.edited) {
            project.#edited = withNullEmbeddedDriverId(session.edited);
            // The constructor's own resolve() only reached `#saved`, set just above — the
            // edited layer just assigned needs its own (S7-d: recompute on load).
            project.#resolve();
        }
        return {project};
    }

    /** A project text from before ids as the text this build writes for the same project, carrying
     *  `id`: loaded and written again, so the driver id is the null GUID, the keys are in the
     *  canonical order and the calculated values are present. Keeps the indent the text had
     *  (`.owpr` indented, stored on one line). Null for a text that is not a JSON object. A project the strict read refuses gets
     *  its id and nothing else, so the repo that owns it can still repair it with a durable id. The store's layout step uses it
     *  once per stored project. */
    static textWithId(text: string, id: string, engine: Engine): string | null {
        let parsed: unknown;
        try {
            parsed = JSON.parse(text);
        } catch {
            return null;
        }
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
        const rest = Object.fromEntries(Object.entries(parsed).filter(([key]) => key !== 'id'));
        const project = OpenISDProject.fromOwprText(stringifyWithOverflow({id, ...rest}, {}), engine);
        // A text the strict read refuses (a field to repair) still keeps its content; only the id is added.
        if (Array.isArray(project)) return stringifyWithOverflow({id, ...rest}, {indent: /^\{\r?\n/.test(text) ? 2 : undefined});
        return /^\{\r?\n/.test(text) ? project.toOwprText() : project.toStoredText();
    }

    /** Give this project a new id: what a second copy of an already open or stored file gets. */
    assignNewId(): void {
        this.#uuid = this.#appContext.newId();
        this.#notify();
    }

    /** Take `id` as this project's id: a project saved over an already saved one is that one. */
    adoptId(id: string): void {
        this.#uuid = id;
        this.#notify();
    }

    /** This project's durable id: in its stored and `.owpr` text, never in a `.wpr`. */
    uuid(): string {
        return this.#uuid;
    }

    /** The committed/ordinary-edit record. What-if never becomes the persistence source. */
    #committed(): OpenISDProjectJson {
        return this.#edited ?? this.#saved;
    }

    /** The record every live project read goes to. */
    #current(): OpenISDProjectJson {
        return this.#whatif?.record ?? this.#committed();
    }

    /** Enter the edited state if not already in it, and answer the record a write must build on. */
    #ensureEditing(): OpenISDProjectJson {
        if (!this.#edited) this.#edited = structuredClone(this.#saved);
        return this.#edited;
    }

    /** A get/set pair addressing ONE top-level field of the record. Reads whichever record is
     *  current; every write lands in the active what-if, otherwise in `#edited`.
     *
     *  The write REPLACES the record rather than mutating one, so a caller holding an earlier
     *  record sees no change through it — copy-on-write, with the copy being the spread that a
     *  write performs anyway. */
    #slot<K extends keyof OpenISDProjectJson>(key: K): SimpleField<OpenISDProjectJson[K]> {
        return simpleField(() => this.#current()[key], (value) => {
            const base = this.#whatif?.record ?? this.#ensureEditing();
            if (this.#whatif) this.#whatif.record = {...base, [key]: value};
            else this.#edited = this.#stampModified(base, {...base, [key]: value});
            this.#resolveAfterWrite();
            this.#notify();
        });
    }

    /** `next` with `meta.modified` stamped from the app context's clock when the write it carries
     *  is the one that takes the project from saved to having unsaved changes. Later writes leave
     *  the stamp alone until the next save. A write to `modified` itself is kept as written; a
     *  chart-view write is not a change (`isModified()`). */
    #stampModified(before: OpenISDProjectJson, next: OpenISDProjectJson): OpenISDProjectJson {
        if (next.meta.modified !== before.meta.modified) return next;
        const wasModified = this.isModified();
        this.#edited = next;
        if (wasModified || !this.isModified()) return next;
        return {...next, meta: {...next.meta, modified: dateStamp(this.#appContext.now())}};
    }

    /** A get/set pair over the WHOLE current record — what `get driver()` builds its embedded
     *  driver window on, since a driver's own fields nest many levels below any single top-level
     *  `OpenISDProjectJson` key and `#slot` only ever addresses one. Promotes/notifies exactly
     *  like `#slot` (S2-7d1: also resolves before it notifies), for the same reason: a nested
     *  `focus()` write always reads the whole object a lens is over, then replaces it whole —
     *  here that whole object is the entire project record. */
    #root(): SimpleField<OpenISDProjectJson> {
        return simpleField(() => this.#current(), (json) => {
            if (this.#whatif) this.#whatif.record = json;
            else this.#edited = this.#stampModified(this.#ensureEditing(), json);
            this.#resolveAfterWrite();
            this.#notify();
        });
    }

    /**
     * T11/S2-7d: resolve the CURRENT layer and cache the result in `#issues`. The actual solve
     * lives in `resolveProject` (`./projectResolve.js`) — reads and writes go DIRECTLY to the
     * layer object below, never through `#slot`/`#root`: those always promote to `#edited` and
     * notify, which would make simply LOADING a project (`wrap()`) register as "modified", and
     * would make a solve's OWN writes notify a SECOND time for one user action — the exact
     * write-on-read/write-on-solve loop that broke `OpenISDDriverEmbedded` in S2-7c before its
     * own auto-resolve was pulled out of the shared driver constructor (see that class's own
     * note). `driverOver`/`boxOver`/`air`/`envFieldsOver`/`powerDriveOver`/`driveVoltageOver` are
     * passed in as closures rather than let `resolveProject` reach `this`: they are this
     * project's own window-builders, shared with the live getters below (S2-7d2).
     */
    /** The current layer, read and written directly: no promotion to `#edited`, no notify. */
    #directRoot(): SimpleField<OpenISDProjectJson> {
        return simpleField<OpenISDProjectJson>(
            () => this.#whatif?.record ?? this.#edited ?? this.#saved,
            (json) => {
                if (this.#whatif) this.#whatif.record = json;
                else if (this.#edited) this.#edited = json;
                else this.#saved = json;
            });
    }

    #resolve(): void {
        const directRoot = this.#directRoot();
        this.#issues = resolveProject({
            directRoot,
            engine: this.#engine,
            driverOver: (root) => this.#driverOver(root),
            boxOver: (root) => this.#boxOver(root),
            airFieldsOver: (root) => this.#airFieldsOver(root),
            powerDriveOver: (root) => this.#signalOver(root).powerDrive_W,
            driveVoltageOver: (root) => this.#signalOver(root).driveVoltage_V,
            readoutRsOhmOver: (root) => this.#signalOver(root).readoutRs_ohm,
            driverWiringOver: () => this.driverWiring.value,
            rgAtDriverSideOver: () => this.rgAtDriverSide.value,
        });
    }

    /** @internal The record a save writes, deep-cloned — the persisted payload's one route to
     *  this project's state, never field by field. Reads `#saved`, NEVER `#edited`: a file/share
     *  write must never persist unsaved changes on its own — `save()` is a distinct, explicit
     *  user action (the Save button), and this method must not promote `#edited` to `#saved` as a
     *  side effect of being called. A caller writing out an edited project calls `save()` first,
     *  itself, in response to the user's own action. Clones before handing it out, so the stored
     *  copy cannot drift when this project is edited afterward — a shallow `{...}` spread is not
     *  enough, since every nested field object (`box`, `driver`, `environment`, …) would still be
     *  the same reference as the live record. No code outside `packages/design` may call this. */
    cloneSavedProject(): OpenISDProjectJson {
        return structuredClone(this.#saved);
    }

    /** An independent project holding this one's committed state — the edited layer, or the
     *  saved one when nothing is edited — under the same identity, with no what-if. A snapshot for
     *  an export or a comparison: the converter that reads it keeps no hold on this project. */
    committedSnapshot(): OpenISDProject {
        return OpenISDProject.wrapWithIdentity(structuredClone(this.#committed()), this.#uuid, this.#engine, this.#appContext);
    }

    /** A detached comparison of the active design, including a live What-if if present. */
    comparisonSnapshot(): OpenISDProject {
        return OpenISDProject.wrapWithIdentity(structuredClone(this.#current()), this.#uuid, this.#engine, this.#appContext);
    }

    /** Opaque in-memory history. A saved checkpoint or closed What-if invalidates its edits. */
    captureEdit() {
        const record = this.#current();
        const saved = this.#saved;
        const whatIf = this.#whatif;
        const scope: object = whatIf ?? saved;
        const active = () => this.#saved === saved && this.#whatif === whatIf;
        const designText = (value: OpenISDProjectJson): string => {
            const {charts: _charts, meta: {modified: _modified, ...meta}, ...design} = value;
            return stringifyWithOverflow({...design, meta}, {});
        };
        return {
            scope,
            active,
            changed: () => {
                const current = this.#current();
                return current !== record && designText(current) !== designText(record);
            },
            restore: () => {
                if (!active()) return;
                const current = this.#current();
                const restored = {...record, charts: current.charts};
                if (whatIf) whatIf.record = restored;
                else this.#edited = restored;
                this.#resolve();
                if (!whatIf && record === saved && current.charts === saved.charts) this.#edited = null;
                this.#notify();
            },
        };
    }

    /** This project as `.owpr` text — openisd project JSON, the form
     *  `OpenISDProject.fromOwprText` reads back. Carries the saved state, the edited state and
     *  the name, so reopening the file restores unsaved edits exactly as they were.
     *
     *  Lossless, unlike `toWprText()`: this is openisd's own format, so there is nothing to drop
     *  and no error to report. */
    toOwprText(): string {
        return owprTextOf(this.cloneSession());
    }

    /** This project as browser storage holds it: the `.owpr` content on one line, without the
     *  `dq_calculated` marks that loading works out again. */
    toStoredText(): string {
        return storedTextOf(this.cloneSession());
    }

    /** `.owpr` text back to a project, or everything wrong with the text. The inverse of
     *  `toOwprText()`.
     *
     *  The project keeps the id its text carries (a text from before ids gets one minted here).
     *  Opening the same file twice gives two projects with one id: whoever opens the second
     *  gives it a new one (`assignNewId`) when the first is open or stored. */
    static fromOwprText(text: string, engine: Engine, appContext: AppServices = realAppContext): OpenISDProject | string[] {
        const parsed = parseOwprSession(text, () => appContext.newId());
        if ('errors' in parsed) return parsed.errors;
        return OpenISDProject.wrapSession(parsed.session, engine, appContext);
    }

    /** Like `fromOwprText`, but a field that fails the schema is removed so its default applies
     *  instead of refusing the project; `repaired` names every field that was reset, for the
     *  user to be told. Refused only when the text is not a project at all. */
    static fromOwprTextRepairing(text: string, engine: Engine, appContext: AppServices = realAppContext): OpenedProject & { repaired: readonly FieldPath[]; blanked: readonly FieldPath[] } | string[] {
        const parsed = parseOwprSessionRepairing(text, () => appContext.newId());
        if (Array.isArray(parsed)) return parsed;
        return { ...OpenISDProject.#restoreSession(parsed.value, engine, appContext), repaired: parsed.repaired, blanked: parsed.blanked };
    }

    /** Serialises saved and ordinary edited states for persistence. The transient what-if is absent. */
    cloneSession(): OpenISDProjectSessionJson {
        return sessionOf(this.#uuid, this.#committed().meta.name, this.#saved, this.#edited);
    }

    /** Whether unsaved changes exist. `charts` (chart zoom/sweep range) is excluded: dragging a
     *  chart axis writes through the same `#slot().set()` path as every other field, but it is
     *  view state, not a change the user should be asked to save — see BACKLOG.md "Round-trip
     *  chart view state". Every other field still counts. */
    isModified(): boolean {
        if (!this.#edited) return false;
        const {charts: _editedCharts, ...editedRest} = this.#edited;
        const {charts: _savedCharts, ...savedRest} = this.#saved;
        return stringifyWithOverflow(editedRest, {}) !== stringifyWithOverflow(savedRest, {});
    }

    // ── THE SIGNAL ────────────────────────────────────────────────────────────────────────────

    /** This project's signal window, built over `root` — `#resolve()` writes through its direct
     *  root, same split `driverOver`/`boxOver` have (S2-7d2). `usableRe`/`Rs_ohm`/`#issues.signal`
     *  are this project's own facts, passed in rather than let `ProjectSignal` reach for them. */
    #signalOver(root: SimpleField<OpenISDProjectJson>): ProjectSignal {
        return new ProjectSignal(
            focus(root, 'signal'),
            this.#engine.signal,
            () => usableRe(root, (r) => this.#driverOver(r), this.#engine.signal),
            () => this.Rs_ohm.value,
            () => this.winisdVaModel.value,
            () => this.nDrivers.value,
            () => this.driverWiring.value,
            () => this.rgAtDriverSide.value,
            () => this.#issues.signal,
        );
    }

    /** The drive power — WinISD's Signal-tab "System input power", shared by all N drivers. While
     *  the driver has a usable Re, `power_W = N · voltage_V² / Re` holds and whichever of the pair was entered last is entered;
     *  the other is calculated. Without a usable Re it is not available and cannot be entered —
     *  its dq names the missing Re. */
    get powerDrive_W(): Readable<number | null> & Precise & Entered & Calculated & Writable<number> & Clearable & Calculatable<number> & Unsolvable {
        return this.#signalOver(this.#root()).powerDrive_W;
    }

    /**
     * The drive voltage each driver gets — the `eg` every sweep runs at. Never absent: an empty slot reads
     * the default as calculated. Entering it needs no Re.
     * `.clear()` empties the
     * pair; the resolve then fills it back from its defaults.
     */
    get driveVoltage_V(): Readable<number> & Entered & Precise & Calculated & Writable<number> & Clearable & Calculatable<number> {
        return this.#signalOver(this.#root()).driveVoltage_V;
    }

    /** The Signal tab's drive level, working voltage and power range. Built fresh on every access. */
    get signal(): ProjectSignal {
        return this.#signalOver(this.#root());
    }

    /** A drive power read from a WinISD `.wpr` (`[SignalSource] P`): stored exactly as the file states it,
     *  never repaired (QO972); a power of 0 W or below, or one driving below 10 mV, is marked by the
     *  Signal tab's data-quality marks. Needs a usable Re. */
    loadPowerDrive_W(v: number): void {
        const signal = focus(this.#root(), 'signal');
        signal.set({...signal.value, power_W: enteredEntry(v), voltage_V: undefined});
        this.#notify();
    }

    // ── ENVIRONMENT ───────────────────────────────────────────────────────────────────────────

    /** The project's own air: what every calculation of this project runs in. */
    get air(): Air {
        return this.#airOver(this.#root());
    }

    /** The five air fields over the notifying environment slot. */
    #airFields(): AirFields {
        return airFieldsOver(this.#slot('environment'), () => this.#issues.air);
    }

    /** This project's air temperature, WinISD Advanced "Temperature". E when typed, else C: from
     *  a typed c or ρ, else the app's Options value. Clearing it just empties it. */
    get envTempK(): AirField {
        return this.#airFields().tempK;
    }

    /** This project's relative humidity, WinISD Advanced "Humidity". Stored the same way as
     *  `envTempK`. */
    get envHumidityPct(): AirField {
        return this.#airFields().humidityPct;
    }

    /** This project's atmospheric pressure, WinISD Advanced "Pressure". Stored the same way as
     *  `envTempK`. */
    get envPressurePa(): AirField {
        return this.#airFields().pressurePa;
    }

    /** This project's speed of sound. C from the other air quantities unless typed. */
    get envC_m_per_s(): AirField {
        return this.#airFields().c;
    }

    /** This project's air density. C from the other air quantities unless typed. */
    get envRoo_kg_per_m3(): AirField {
        return this.#airFields().rho;
    }

    /** Empties all five air fields; the air solver then fills each one again, from what is left
     *  typed or else from the app's Options values. The Advanced tab's reset button. */
    clearAir(): void {
        const fields = this.#airFields();
        for (const field of [fields.tempK, fields.humidityPct, fields.pressurePa, fields.c, fields.rho]) field.clear();
    }

    // ── SIMULATION — the engine's sweep, run on THIS project's driver and box ──────────────────
    //
    // Everything the engine's `SweepParams` needs beyond the frequency grid is already stored
    // somewhere on this project's own record — the box's volume/vent/losses/PR-chamber fields,
    // the driver embedding's wiring/count/thermal fields, the Advanced-tab settings. A caller
    // asking for a sweep supplies only what it actually decides: the grid to sweep over. Passing
    // any of the rest back in would let a caller override a fact the project already states about
    // itself, which is not allowed.

    /** What is wrong with the air the sweep runs in: a temperature outside the range the air model
     *  supports, or a stated pressure, sound velocity or density at or below zero (QO953). */
    #airRangeIssues(root: SimpleField<OpenISDProjectJson>): readonly (EnvironmentIssue | AirIssue)[] {
        const fields = this.#airFieldsOver(root);
        const stated = [fields.tempK.value].filter(tempK => tempK !== null);
        const environment = this.#engine.environment;
        const floors = ([['pressurePa', fields.pressurePa.value], ['c', fields.c.value], ['rho', fields.rho.value]] as const)
            .flatMap(([name, value]) => value === null ? [] : environment.airFloorIssues(name, value));
        return [...stated.flatMap(tempK => environment.temperatureIssues(tempK)), ...floors];
    }

    /** Everything `projectSweep.ts`'s free functions need to read off this project — built fresh
     *  on every sweep/maxCurves/boxParamsIssues/ventAchievedFb/ventMaxReachableFb call, same
     *  reasoning as `driver`/`box`. A structural
     *  interface, not `OpenISDProject` itself, so `projectSweep.ts` never imports this class back. */
    #sweepSource(): ProjectSweepSource {
        const root = this.#root();
        return {
            driver: this.driver,
            box: this.box,
            nDrivers: this.nDrivers,
            driverWiring: this.driverWiring,
            winisdOneDriverImpedance: this.winisdOneDriverImpedance,
            winisdOneDriverImpedanceApplies: this.winisdOneDriverImpedanceApplies,
            Rs_ohm: this.Rs_ohm,
            circuitModel: this.circuitModel,
            winisdDriverModel: this.winisdDriverModel,
            winisdVaModel: this.winisdVaModel,
            winisdWrapPhase: this.winisdWrapPhase,
            winisdFlatModel: this.winisdFlatModel,
            winisdAbcIntraPortVelocity: this.winisdAbcIntraPortVelocity,
            winisdPrNprResonance: this.winisdPrNprResonance,
            winisdBesselHighpass: this.winisdBesselHighpass,
            winisdAbcGroupDelay: this.winisdAbcGroupDelay,
            winisdTlPortNoEndCorrection: this.winisdTlPortNoEndCorrection,
            rgAtDriverSide: this.rgAtDriverSide,
            useTransmissionLinePortModel: this.useTransmissionLinePortModel,
            forceFlatResponse: this.forceFlatResponse,
            filters: this.filters,
            driverAddedMass_kg: this.driverAddedMass_kg,
            vcTempRise_K: this.vcTempRise_K,
            loading: this.loading,
            winisdIsobarik: this.winisdIsobarik,
            coilAlfaVC_per_K: this.driveLoad.alfaVC_per_K,
            driveVoltage_V: this.#signalOver(root).sweepVoltage_V,
            signalNotes: this.#signalOver(root).sweepNotes,
            numericNotes: () => numericProjectProblems(this).map(problem => problem.text),
            air: this.#airOver(root),
            airIssues: this.#airRangeIssues(root),
            engine: this.#engine,
            ventIssues: this.#issues.vent,
            rearVentIssues: this.#issues.rearVent,
            prIssues: this.#issues.pr,
        };
    }

    /** The sweep this project asks the engine for, as plain data: ready (a `SweepJob`) or
     *  blocked (the issues `sweep()` reports). A job runs the same in a Worker. */
    sweepPlan(P: FrequencyGrid): SweepPlan {
        return sweepPlanOf(this.#sweepSource(), P);
    }

    /** The frequency response, impedance and excursion this design produces — or the issues that
     *  stopped it, each NAMING the quantity the driver does not state. A bare null would say only
     *  "cannot simulate", which is what a caller cannot act on. `value` is null with an empty
     *  `errors` when the active topology is one the engine has no model for, or a field this
     *  project itself needs to sweep (its box volume, its drive voltage) is not yet stated. */
    sweep(P: FrequencyGrid): SweepSolveResult {
        return sweepOf(this.#sweepSource(), P);
    }

    get passiveRadiatorOneWayXmax_m(): number | null {
        return this.box.passiveRadiator.radiator.spec.excursionLimit('Xmax', this.#engine.pr).value;
    }

    /** Simulate the radiator at this signal and filter setting, including each suggested count. */
    passiveRadiatorExcursionAdvice(): {readonly text: string; readonly warning: boolean} | null {
        if (this.box.boxType.value !== 'box-passive-radiator') return null;
        const radiator = this.box.passiveRadiator;
        const xmax = this.passiveRadiatorOneWayXmax_m;
        const power = this.powerDrive_W.value;
        if (xmax === null || power === null || !Number.isFinite(power) || !(power > 0)) return null;
        const count = radiator.count.value;
        const assessment = this.#engine.pr.assessExcursion(count, xmax, NumberField.PR_NUM.limits.max, n => {
            const candidate = OpenISDProject.wrapWithIdentity(structuredClone(this.#root().value), this.#uuid, this.#engine, this.#appContext);
            candidate.box.passiveRadiator.count.set(n);
            const result = candidate.sweep({fmin: 10, fmax: 20000, N: 400});
            if (result.values === null || result.issues.some(issue => issue.kind === 'approximate-charts')) return null;
            return {frequency_hz: result.values.fs, excursion_mm: result.values.excPR};
        });
        return assessment === null ? null : {text: this.#engine.pr.excursionAdvice(assessment, power, count),
            warning: assessment.kind === 'exceeded'};
    }

    /** Input data-quality problems across the active project. */
    problems(): readonly ProjectProblem[] {
        return projectProblemsOf(this, this.#engine.issues, this.#engine.filters, this.#engine.pr);
    }

    /** The excursion- and power-limited maximum SPL curves. Reports on the same terms as `sweep`,
     *  but does not need a stated drive level: the engine runs these curves at the 2.83 V
     *  reference whatever `eg` it is handed, so that reference is passed here outright. */
    maxCurves(P: FrequencyGrid): MaxCurvesSolveResult {
        return maxCurvesOf(this.#sweepSource(), P);
    }

    /** What is wrong with this project's enclosure parameters — checked BEFORE a sweep, so a
     *  caller can refuse rather than plot nonsense. Empty when nothing is wrong, and also empty
     *  (rather than a false accusation) when the topology cannot be simulated at all. */
    boxParamsIssues(): readonly BoxParamsIssue[] {
        return boxParamsIssuesOf(this.#sweepSource());
    }

    /** The passband level a response is measured against — the reference every dB figure below is
     *  relative to. */
    passbandRef(spl: number[]): number {
        return this.#engine.simulation.passbandRef(spl);
    }

    /** The frequency where the response has fallen `dropDb` below its passband — F3 at 3 dB, F6 at
     *  6, and so on. Null when the response never falls that far inside the swept range. */
    rolloffFreq(sw: SweepResult, dropDb: number): number | null {
        return this.#engine.simulation.rolloffFreq(sw, dropDb);
    }

    /** The largest port air speed and cone excursion in the sweep, with where each happens: what the
     *  Tune meters read. Speed is null for a box with no port. */
    peaks(sw: SweepResult): SweepPeaks {
        return this.#engine.simulation.peaks(sw);
    }

    /** What the Tune view shows for this design over `grid`: curves, F3/F10, the readings, and
     *  where each stands against `limits` (blank unless given). `applies` is false when the box is
     *  not vented or will not sweep. */
    tune(grid: FrequencyGrid, limits: TuneLimits = TuneLimits.NONE): TuneView {
        return tuneViewOf(this, grid, limits);
    }

    /** A non-finite value anywhere in the response, or null. A sweep that produced NaN is a fault
     *  to report, never a curve to draw. */
    classifyFinite(sw: SweepResult): DriverError | null {
        return this.#engine.simulation.classifyFinite(sw);
    }

    /** Finiteness issues split by plotted output, for a caller that renders one chart at a time
     *  and needs one specific cause (BUG_20260906: without this delegate, that caller had no way
     *  to ask the project and reached around it to construct its own `Engine`). */
    classifyFiniteIssues(sw: SweepResult): DriverError[] {
        return this.#engine.simulation.classifyFiniteIssues(sw);
    }

    /** A response clamped flat against a limit, or null — a shape that looks like a valid answer
     *  and is not. */
    classifyFlatClamp(sw: SweepResult): DriverError | null {
        return this.#engine.simulation.classifyFlatClamp(sw);
    }

    /** The same finiteness check for the max-SPL curves. */
    classifyMaxFinite(mx: MaxCurvesResult): DriverError | null {
        return this.#engine.simulation.classifyMaxFinite(mx);
    }

    /**
     * The impedance peak of a swept response — the resonance the design ACTUALLY exhibits, read
     * off the curve rather than predicted from a formula.
     *
     * Reads `Re` off this project's own driver, which is why it lives here and not on the caller.
     * Null when the driver has no usable `Re`, or the curve has no peak.
     */
    impedancePeak(sw: SweepResult | null): { Fsc: number; Qtc: number } | null {
        const Re_ohm = this.driver.specs.solverParams().Re_terminal_ohm.value;
        return Re_ohm === null ? null : this.#engine.driver.findImpedancePeak(sw, Re_ohm);
    }

    /** Start a transient what-if session from the current committed design. */
    beginWhatIf(): void {
        if (this.#whatif) return;
        this.#whatif = {record: structuredClone(this.#committed())};
        // Rebuild the layer's field diagnostics as it opens.
        this.#resolve();
        this.#notify();
    }

    /**
     * An application setting changed under this open project — re-derive and repaint.
     *
     * A notification, a recall and a repaint are required when an app-level setting
     * changes. The engine reads its `AppSettings` at call time, so nothing is rebuilt: the
     * recall is `#resolve()` (rewriting the stored marks, such as the vented tuning's
     * plausibility) and the repaint is `#notify()`. Neither touches the DESIGN, so the project
     * does not become edited — changing what you consider plausible is not a change to the box.
     */
    appSettingsChanged(): void {
        this.#resolve();
        this.#notify();
    }

    /** Whether this project currently has a transient what-if layer. */
    isWhatIfActive(): boolean {
        return this.#whatif !== null;
    }

    /** Whether the What-if layer holds values that differ from the design. A What-if is never saved
     *  with the session, so these values are gone when the page reloads. False when none is open, and
     *  when one is open but untouched. */
    hasWhatIfChanges(): boolean {
        const whatIf = this.#whatif;
        return whatIf !== null && stringifyWithOverflow(whatIf.record, {}) !== stringifyWithOverflow(this.#committed(), {});
    }

    /** Keep the What-if layer: its values become ordinary unsaved edits of the design and the
     *  layer closes. A no-op when no What-if is open. */
    commitWhatIf(): void {
        const whatIf = this.#whatif;
        if (!whatIf) return;
        this.#whatif = null;
        this.#edited = this.#stampModified(this.#committed(), whatIf.record);
        this.#resolve();
        this.#notify();
    }

    /** Discard the what-if layer without touching saved or ordinary edited state. The current
     *  layer changes (back to committed) — its 'C' entries are already right, but `#resolve()`
     *  rebuilds `#issues` to match: while the what-if was active every resolve targeted IT, not
     *  the committed layer this reverts to. */
    cancelWhatIf(): void {
        if (!this.#whatif) return;
        this.#whatif = null;
        this.#resolve();
        this.#notify();
    }

    /** Reset the what-if to the committed design while keeping the session open. The current
     *  layer's CONTENT changes (a fresh clone), so `#issues` is rebuilt the same way. */
    resetWhatIf(): void {
        if (!this.#whatif) return;
        this.#whatif = {record: structuredClone(this.#committed())};
        this.#resolve();
        this.#notify();
    }

    /** Promote the edited record. A no-op when nothing has been edited. The layer swap itself
     *  changes nothing a resolve would derive differently, but rebuilding `#issues` here keeps
     *  the "always current" invariant simple to trust rather than relying on that observation. */
    save(): void {
        if (!this.#edited) return;
        this.#saved = this.#edited;
        this.#edited = null;
        this.#resolve();
        this.#notify();
    }

    /**
     * Discard every change since the last save, after `confirm` agrees.
     *
     * The challenge is a PARAMETER because the caller — the Cancel button on the project bar —
     * already owns the warning dialog and holds the answer at the moment of the call. Threading a
     * callback through every construction path would deliver a value that one caller already has.
     *
     * Answers whether anything was discarded: false when nothing was edited, and false when the
     * user declined.
     */
    async cancel(confirm: DiscardChallenge): Promise<boolean> {
        if (!this.#edited) return false;
        if (!await confirm()) return false;
        this.#edited = null;
        this.#resolve();
        this.#notify();
        return true;
    }

    // ── vent-group / PR-group solve ───────────────────────────────────────────────────────────
    //
    // FIXME(QO126, bugs/archive/BUG_20260908_six_vent_and_pr_group_solve_methods_are_throwing_stubs.md):
    // these six answer the tuning ↔ paired-quantity relation — vent length on a vented box, added
    // cone mass on a passive-radiator one — which is NOT WIRED. `tuning_goal_hz` is a stored value no
    // calculation consumes, and the forward/inverse methods that would close the loop
    // (`Vent.tuningIn_hz`/`lengthForTuning_m`, `PassiveRadiatorBox.systemTuning_hz`/
    // `addedMassForTuning_kg`) have no callers.
    //
    // Until that relation exists, these report "nothing solved, nothing known" rather than
    // throwing: `recalc` runs on EVERY project change (`appState.ts`), so a throw here
    // means no project can be opened at all. Doing nothing is what the app did before the
    // migration, when neither direction had a caller — this is the pre-existing behaviour, not
    // a new one, and the feature is ruled and scoped in QO126.

    /** Manual "Recalc" diagnostic safety net — force-recalculates the whole graph and notifies
     *  subscribers. Every field reads lazily, so the subscriber notification IS the force-solve:
     *  it makes every consumer re-read, which recomputes any derived cell whose sources moved. */
    recalc(): void {
        this.#notify();
    }

    /** The tuning the vent as built actually produces. A precomputed readout — null, with a
     *  not-available cell, when the box is not vented or the geometry is incomplete. */
    get ventAchievedFb(): Readable<number | null> & Calculated {
        return ventAchievedFbOf(this.#sweepSource());
    }

    /** The highest tuning this vent can reach in this volume (its L=0 ceiling). A precomputed
     *  readout — not-available when the box is not vented or the geometry is incomplete. */
    get ventMaxReachableFb(): Readable<number | null> & Calculated {
        return ventMaxReachableFbOf(this.#sweepSource());
    }

    /** Several writes as one update: each value written is stored and readable at once, and the
     *  project is solved once, when the outermost update ends, with one subscriber notification.
     *  Inside it a CALCULATED value is the one from before the update, so `fn` reads none. */
    bulkUpdate<T>(fn: () => T): T {
        return this.#listeners.bulk(fn, () => this.#resolve());
    }

    /** Solve after a write, or leave it to the end of the bulk update the write is part of. */
    #resolveAfterWrite(): void {
        this.#listeners.solveNowOrAfterBulk(() => this.#resolve());
    }

    /** Batch multiple mutations into a single subscriber notification. */
    batch<T>(fn: () => T): T {
        return this.#listeners.batch(fn);
    }

    /** Register a listener, fired on every change to the current record and on entering or
     *  leaving the edited state. Returns an unsubscribe function. */
    subscribe(fn: () => void): () => void {
        this.#listeners.add(fn);
        return () => {
            this.#listeners.delete(fn);
        };
    }

    #notify(): void {
        this.#listeners.notify();
    }
}
