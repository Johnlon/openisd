import type { Air, ChartResonanceFigures, DriveLoad, DriverCircuitFieldIssue, DriverError, Engine, Wiring, DriverIssue, EbpSuitability, SealedParams, VentedAlignment, VentedDesign } from '../../engine/index.js';
import { realAppContext } from '../appContext.js';
import type { AppServices } from '../appContext.js';
import { ReadableFieldImpl, SetOnlyFieldImpl, absentCell, enteredCell, resolvingField } from '../cell.js';
import type { Calculated, Clearable, Entered, Precise, Readable, SimpleField, Writable } from '../cell.js';
import { openIsdDriverToWinIsdDriver } from '../driverRecordConverter.js';
import { asDriverDevice } from '../openisdSchema.js';
import type { DriverDeviceJson } from '../openisdSchema.js';
import { deviceWithoutImportSku } from '../project/withoutImportSku.js';
import { OpenISDDeviceJson } from '../openIsdDeviceJsonIo.js';
import { blankDeviceRecord } from './blankDeviceRecord.js';
import { OpenISDDevice } from './openISDDevice.js';
import { CURRENT_SCHEMA_VERSION } from '../schemaVersion.js';
import { DRIVER_SPEC_FIELD_NAMES } from './driverSpecFieldName.js';
import type { NumericDriverSpecFieldName } from './driverSpecFieldName.js';
import { NumberField } from '../../fields/field.js';
import { formatSignificant } from '../../fields/format.js';
import { OpenIsdDriverSpec } from './openIsdDriverSpec.js';
import { AppContext } from './driverContext.js';
import type { DriverContext, ProjectContext } from './driverContext.js';

/**
 * A real, playable driver — its record has a `woofer` section (a coaxial has a `tweeter` section beside it).
 *
 * ABSTRACT, with two concrete kinds, because "a driver in a project" and "a driver on its own"
 * are genuinely different things and the type should say so rather than one class carrying a
 * nullable project:
 *   - `OpenISDDriverEmbedded` — part of an `OpenISDProject`, holds a reference to it, and can be
 *     REPLACED wholesale via `update()`.
 *   - `OpenISDDriverStandalone` — a My Drivers entry, a bundle row, or a detached copy. No
 *     project, because it is not in one.
 * Both are WINDOWS onto a record living wherever their owner keeps it — never an internal copy.
 *
 * Neither constructs from a record with no woofer section: a record that incomplete
 * never becomes a driver at all, it is rejected before a window is opened onto it. (Flagging
 * such a record in the driver list and refusing selection is the app's job, outside this
 * package — this refusal is the safety net that check relies on, not a duplicate of it.) So
 * every field below can assume its spec section exists for the instance's whole lifetime.
 *
 * Every `Field` is built ONCE, eagerly, in the constructor, not lazily per getter access — a
 * lazy `get Fs_hz()` allocates a new `Field` per access, so `driver.Fs_hz !== driver.Fs_hz`,
 * which breaks object-identity-based reactivity by making every read look like a change.
 * Building once makes the identity stable for the instance's lifetime, while `.value` still
 * reads live off `read()` every call — the closures capture `this` and dereference at CALL
 * time, never a json snapshot, which is what makes eager construction safe even though
 * `write()` REASSIGNS the record.
 */

const NOT_A_DRIVER = 'no woofer section — this record is a passive radiator, nothing to simulate';

/** `record` with a new title dropping a wiring inferred from the old one (`OpenIsdDriverSpec.withTitleChange`); the
 *  title is written through the device's own `model` field, which knows nothing of wirings. */
function titleWatched(record: SimpleField<DriverDeviceJson>): SimpleField<DriverDeviceJson> {
    return {
        get value() { return record.value; },
        set: next => record.set(OpenIsdDriverSpec.withTitleChange(record.value, next)),
    };
}

/** A value of the quantity `key` in the field's display unit, to 3 significant figures, then its unit. */
function displayed(key: string, valueSI: number): string {
    const field = NumberField.named(key);
    if (field === undefined) return String(valueSI);
    const unit = field.unitLabel();
    return `${formatSignificant(field.toDisplay(valueSI))}${unit === '' ? '' : ` ${unit}`}`;
}

export abstract class OpenISDDriver extends OpenISDDevice {
    static fromConformingRecord(record: unknown, engine: Engine): OpenISDDriverStandalone | string[] {
        const conformed = OpenISDDeviceJson.fromConformingRecord(record);
        if ('problems' in conformed) return conformed.problems;

        const driver = asDriverDevice(conformed.json);
        if (driver === null) return [NOT_A_DRIVER];
        // A library driver saved from a WinISD import holds the model text as its short code; it opens with none (QO259).
        return OpenISDDriverStandalone.wrap(deviceWithoutImportSku(driver), engine, AppContext.of(engine));
    }

    /** A driver stating nothing — what the editor opens on "create a new driver from scratch".
     *  Every spec field reads `not-available`, so the editor renders it blank and the consistency
     *  solver has nothing to work from until the user types. No conformance check: this record is
     *  minted here, not received from outside, so there is no untrusted input to refuse. */
    static empty(engine: Engine, appContext: AppServices = realAppContext): OpenISDDriverStandalone {
        return OpenISDDriverStandalone.wrap(blankDeviceRecord({woofer: {}}, 'woofer', appContext), engine, AppContext.of(engine));
    }

    /** `.owdr` text — openisd driver JSON — back to a driver, or the reasons it could not be
     *  read. The inverse of `toOwdrText()`. */
    static fromOwdrText(text: string, engine: Engine): OpenISDDriverStandalone | string[] {
        const result = OpenISDDriver.readOwdrText(text, engine);
        return Array.isArray(result) ? result : result.driver;
    }

    static readOwdrText(text: string, engine: Engine): {driver: OpenISDDriverStandalone; notes: DriverError[]} | string[] {
        const parsed = OpenISDDeviceJson.fromOpenisdDriverJson(text);
        if ('problems' in parsed) return parsed.problems;

        const driver = asDriverDevice(parsed.json);
        if (driver === null) return [NOT_A_DRIVER];
        return {
            driver: OpenISDDriverStandalone.wrap(driver, engine, AppContext.of(engine)),
            notes: parsed.blanked.map(path => {
                const field = path.join('.');
                return {level: 'warn', field, message: `${field} was not a number and was left blank.`};
            }),
        };
    }

    /** This driver's spec fields — the woofer section. Driver math is woofer-only in OpenISD; a
     *  coaxial's tweeter section stays in the record but has no handle. `OpenIsdDriverSpec`
     *  structurally satisfies `DriverSolverParams` (44 `Field`s + `wiring`). */
    readonly specs: OpenIsdDriverSpec;

    /** The scraper-stated roles, one or more — driver only, so it lives here rather than on
     *  `OpenISDDevice` alongside `brand`/`model`, which a box or radiator also carries. Read-only:
     *  a plain accessor, not a `Field`, because nothing writes this — it is scraper-owned data
     *  (`scrapedFieldOf`), not a value an editor enters.
     *
     *  Every value seen across the driver.yml corpus: "woofer", "subwoofer", "midrange",
     *  "mid-bass", "mid-woofer", "full-range", "coaxial", "tweeter", "amt", "passive-radiator".
     *
     *  TODO(bugs/archive/BUG_20260907_driver_type_has_no_closed_set_shared_with_python.md): this is a
     *  closed vocabulary (`driver.yml`'s own field comment says so) with no enum backing it on
     *  either side of the scraper/domain boundary. Once one exists, shared with the Python
     *  scraper the way `filter/driverType.ts` keeps `DriverType`/`Chip` in parity with
     *  `test_driver_type_enum_parity.py`, this method returns that domain type instead of the raw
     *  string — not `packages/design/filter`'s `DriverType`, which is a UI/search-only concept. */
    driverTypes(): readonly string[] {
        return this.record.value.driver_type.value;
    }

    /** A driver's record is never absent, so this stays non-null for everything below. */
    protected readonly record: SimpleField<DriverDeviceJson>;

    /** The air every calculation of THIS driver uses — its own `c`/`roo` never feed one. An embedded driver's is the project's live environment
     *  (`OpenISDDriverEmbedded.wrap()`); a standalone driver's is the app's environment defaults.
     *  `resolve()` reads it fresh on every call. */
    protected readonly context: DriverContext;

    /** The one calculation surface. INJECTED, exactly as `OpenISDProject`'s is — a driver reports
     *  derived figures, and every one of them comes from here and nowhere else. */
    protected readonly engine: Engine;

    /** The owner's cached issues when this driver is a short-lived window (an embedded driver);
     *  absent for a standalone driver, which keeps its own. */
    private readonly durableIssues: (() => readonly DriverIssue[]) | undefined;

    protected constructor(
        record: SimpleField<DriverDeviceJson>,
        engine: Engine,
        /** The air and the Cms source this driver is read with: the project's, or the standalone one. */
        context: DriverContext,
        /** See `OpenIsdDriverSpec`'s own parameter — only an embedded driver supplies one. */
        durableIssues?: () => readonly DriverIssue[],
        /** The project's "Coil wiring"; only an embedded driver supplies one. */
        myWiring?: () => Wiring | undefined,
        coilWiringReBlOnly?: () => boolean,
    ) {
        // The title is written through the device's own `model` field: a new one drops a wiring inferred from the old.
        super(titleWatched(record));
        this.engine = engine;
        this.record = record;
        this.context = context;
        this.durableIssues = durableIssues;
        this.specs = new OpenIsdDriverSpec(record, 'woofer', engine.driver, engine.issues, context, durableIssues, myWiring, coilWiringReBlOnly);
    }

    /** T11/S2-7c: resolve this driver's spec — write every derivable quantity back
     *  into the record as a `'C'` entry, cache the issues, and return them. */
    resolve(): readonly DriverIssue[] {
        if (!this.#autoCalculate) return this.issues();
        return this.specs.resolve(this.context.air());
    }

    // ── DERIVED FIGURES — every one from the injected engine, none computed here ──────────────

    /** `field`'s handle, for a caller holding a NAME rather than a member — the editor's
     *  data-driven field table, which reads, writes and clears through the one it gets back.
     *  Total: every numeric spec name has a handle, so there is no null to check for. */
    specField(field: NumericDriverSpecFieldName):
        Readable<number | null> & Entered & Calculated & Precise & Writable<number> & Clearable {

        return this.specs[field];
    }

    /** Everything this driver's stated values disagree about — an over-specified driver whose
     *  numbers cannot all be true at once — or cannot yet derive, because too few of a group
     *  (e.g. Qts's Qes/Qms pair) are stated. Empty when consistent and fully solvable.
     *
     *  T11/S2-7c: the cached result of the last `resolve()` — entered-only by construction,
     *  since `resolve()`'s own working set feeds the engine only entered values (never a
     *  calculated one fed back as if it had been typed, or the group could never be reported as
     *  inconsistent no matter how wrong the user's OWN numbers are). */
    issues(): readonly DriverIssue[] {
        return this.durableIssues === undefined ? this.specs.issues() : this.durableIssues();
    }

    /** What actually blanks a chart: a quantity the solver cannot derive, or a mandatory field
     *  with no value. Never merged with `inconsistentInputReasons()`: a missing Brand does not
     *  blank a chart, and values that merely disagree blank nothing at all — every value an
     *  `inconsistent-inputs` issue names is present and plotted as stated
     *  (BUG_20260924_inconsistent-inputs-claims-charts-blank). */
    chartBlockingReasons(): readonly DqReason[] {
        const reasons: DqReason[] = this.issues().flatMap(issue => {
            // No default arm: a new `CalculationIssue` variant fails to compile here rather than
            // silently joining this list.
            switch (issue.kind) {
                case 'missing-dependencies':
                    return [{subject: this.engine.issues.plainNames(issue.target), text: this.engine.issues.plainNames(`cannot be calculated yet — needs ${issue.routes.map(r => r.missing.join(', ')).join(' or ')}`)}];
                case 'inconsistent-inputs':
                case 'approximate-charts':
                case 'result-refused':
                case 'out-of-range':
                case 'outside-normal-band':
                case 'wiring-not-stated':
                case 'wiring-inferred':
                case 'multi-coil-without-numvc':
                    return [];
            }
        });
        const mandatoryFields: readonly NumericDriverSpecFieldName[] = ['Fs_hz', 'Vas_m3', 'Re_ohm', 'Sd_m2'];
        for (const field of mandatoryFields) {
            if (this.specs[field].value === null) reasons.push({subject: this.engine.issues.plainNames(field), text: 'is not set'});
        }
        return reasons;
    }

    /** The blank figures a person types to let the charts draw, one sentence each ("Vas is blank. Enter Vas to
     *  draw the charts."): only the boxes that clear the problem, never the figures that then follow from them
     *  (Mms, Cms, Rms and BL are calculated once Vas is there). `field` is the spec's key. */
    chartFiguresToEnter(): readonly {readonly field: NumericDriverSpecFieldName; readonly text: string}[] {
        const air = this.context.air();
        const blankMandatory = (['Fs_hz', 'Vas_m3', 'Re_ohm', 'Sd_m2'] as const).filter(field => this.specs[field].value === null);
        return this.engine.driver.blankChartFigures(this.specs.sweepDriverIn(air).values, air, blankMandatory).flatMap(figure => {
            const field = DRIVER_SPEC_FIELD_NAMES.find((name): name is NumericDriverSpecFieldName => name !== 'VCCon' && name === figure.field);
            return field === undefined ? [] : [{field, text: figure.text}];
        });
    }

    /** The missing circuit figures and their guidance, for the editor's field notes. */
    chartFieldIssues(): readonly DriverCircuitFieldIssue[] {
        const air = this.context.air();
        return this.engine.driver.circuitFieldIssues(this.specs.sweepDriverIn(air).values, air);
    }

    /** Qts as the amplifier's source impedance `Rs_ohm` loads it: `Rs` folded into Qes. The bare
     *  Qts when Qms/Qes/Re cannot be resolved; null when Qts cannot. `Rs` is a parameter because
     *  the driver record has no home for it — it is the project's fact. */
    sourceLoadedQts(Rs_ohm: number): number | null {
        const ts = this.specs;
        const Qts = ts.Qts.value;
        if (Qts === null) return null;
        return this.engine.driver.sourceLoadedQts(
            ts.Qms.value ?? NaN, ts.Qes.value ?? NaN, ts.solverParams().Re_terminal_ohm.value ?? NaN,
            Rs_ohm, Qts);
    }

    /** Qts as `load` drives it on the Box tab: the source resistance `load.Rs_ohm` and the hot voice coil's extra
     *  resistance (`load.alfaVC_per_K`, chosen by `coilAlfaVC_per_K`, and the project's `vcTempRise_K`) folded into
     *  Qes. The bare Qts when Qms/Qes/Re cannot be resolved; null when Qts cannot. */
    heatedSourceLoadedQts(load: DriveLoad): number | null {
        const ts = this.specs;
        const Qts = ts.Qts.value;
        if (Qts === null) return null;
        return this.engine.driver.heatedSourceLoadedQts(
            ts.Qms.value ?? NaN, ts.Qes.value ?? NaN, ts.solverParams().Re_terminal_ohm.value ?? NaN,
            load.Rs_ohm, load.alfaVC_per_K, load.vcTempRise_K, Qts);
    }

    /** The voice-coil temperature coefficient a project heats this driver's Re with: this driver's own `alfaVC_per_K`
     *  when stated and not 0, else `projectAlfaVC_per_K`; the project's only with `winisdProjectAlfaVC` (QO953.c16,
     *  `Engine.driver.coilAlfaVC_per_K`). */
    coilAlfaVC_per_K(projectAlfaVC_per_K: number, winisdProjectAlfaVC: boolean): number {
        return this.engine.driver.coilAlfaVC_per_K(this.specs.alfaVC_per_K.value, projectAlfaVC_per_K, winisdProjectAlfaVC);
    }

    /** Efficiency bandwidth product, Fs/Qes. Null without Fs or Qes, or for Qes = 0. */
    ebp(): number | null {
        const Fs_hz = this.specs.Fs_hz.value, Qes = this.specs.Qes.value;
        return Fs_hz !== null && Qes !== null && Qes !== 0 ? this.engine.driver.ebp(Fs_hz, Qes) : null;
    }

    /** Which box type the EBP rule of thumb prefers; null when `ebp()` is. */
    ebpSuitability(): EbpSuitability | null {
        const ebp = this.ebp();
        return ebp !== null ? this.engine.driver.ebpSuitability(ebp) : null;
    }

    /** The Qtc a sealed box of `volume_m3` gives this driver as driven as `load` says (source, driver count) with box losses
     *  `losses`: the lossy figure the Box tab shows. Null without Fs/Qts/Vas or for a non-positive volume. */
    sealedQtc(volume_m3: number, load: DriveLoad, losses: SealedBoxLosses): number | null {
        const feed = this.#sealedFeed(load, losses);
        return feed === null || !(volume_m3 > 0) ? null : this.engine.sealed.resonance({...feed, Vb: volume_m3}).Qtc;
    }

    /** The sealed box resonance Fsc (Hz) of this driver in `volume_m3`, on the same footing as `sealedQtc`. */
    sealedFsc(volume_m3: number, load: DriveLoad, losses: SealedBoxLosses): number | null {
        const feed = this.#sealedFeed(load, losses);
        return feed === null || !(volume_m3 > 0) ? null : this.engine.sealed.resonance({...feed, Vb: volume_m3}).Fsc;
    }

    /** Resonance figures implied by the chart's single-BL circuit, including its Qes and Qts. */
    chartResonanceFigures(projectAir: Air | null): ChartResonanceFigures | null {
        const air = projectAir ?? this.context.air();
        const chart = this.engine.driver.winisdCircuitValues(this.specs.sweepDriverIn(air).values, air);
        return this.engine.driver.chartResonanceFigures(chart, air);
    }

    /** What the sealed-box engine takes of this driver as the CHART runs it, so the Box tab's Fsc and Qtc are the chart's impedance
     *  peak and Q: the circuit's Mms, Cms, Rms and BL (`winisdCircuitValues` in the project air) give Fs, Vas and the Q's, the source resistance and coil heating of `load` fold into Qes, and the drivers
     *  scale Vas. The stated Fs, Vas and Qts (`#sealedFeed`) while the chart's figures cannot be formed; null while those are not
     *  stated either. `air` is the project's. */
    chartSealedFeed(load: DriveLoad, losses: SealedBoxLosses, air: Air): Omit<SealedParams, 'Vb'> | null {
        const {Fs_hz, Vas_m3, Qes, Qms} = this.specs;
        const Re = this.specs.solverParams().Re_terminal_ohm;
        const Fs = Fs_hz.value, Vas = Vas_m3.value, qes = Qes.value, qms = Qms.value, re = Re.value;
        if (Fs !== null && Vas !== null && qes !== null && qms !== null && re !== null) {
            const loadedQts = this.engine.driver.heatedSourceLoadedQts(
                qms, qes, re, load.Rs_ohm, load.alfaVC_per_K, load.vcTempRise_K, this.specs.Qts.value ?? NaN);
            if (loadedQts !== null) {
                return {
                    Fs, Vas: this.engine.sealed.arrayVas(Vas, load.nDrivers, load.loading), Qts: loadedQts,
                    Ql: losses.Ql, Qa: losses.Qa,
                };
            }
        }
        const figures = this.chartResonanceFigures(air);
        if (figures === null) return this.#sealedFeed(load, losses);
        const Qts = this.engine.driver.heatedSourceLoadedQts(
            figures.Qms, figures.Qes, figures.Re_ohm, load.Rs_ohm, load.alfaVC_per_K, load.vcTempRise_K, figures.Qts);
        return {
            Fs: figures.Fs_hz, Vas: this.engine.sealed.arrayVas(figures.Vas_m3, load.nDrivers, load.loading), Qts, Ql: losses.Ql, Qa: losses.Qa,
        };
    }

    /** The sealed volume that gives this driver `targetQtc` on the Box tab, as driven through `Rs_ohm`
     *  with box losses `losses`. Null without Fs/Qts/Vas, or when no volume reaches it. */
    sealedVolumeForQtc(targetQtc: number, load: DriveLoad, losses: SealedBoxLosses): number | null {
        const feed = this.#sealedFeed(load, losses);
        return feed === null ? null : this.engine.sealed.volumeForLossyQtc(feed, targetQtc);
    }

    /** The wizard previews the chosen alignment with the same driver figures as its resonance readout. */
    wizardSealedVolume(targetQtc: number, load: DriveLoad, losses: SealedBoxLosses, air: Air, winisdPicker: boolean): number | null {
        if (winisdPicker) return this.sealedPickerVolume(targetQtc, load, losses, true);
        const feed = this.chartSealedFeed(load, losses, air);
        return feed === null ? null : this.engine.sealed.volumeForLossyQtc(feed, targetQtc);
    }

    /** The volume the sealed alignment picker gives for `targetQtc`. `winisdPicker` off (the "Sealed picker
     *  volume" bug switch unticked): the volume at which the Box tab shows `targetQtc`, as `sealedVolumeForQtc`.
     *  On: WinISD's picker volume, which ignores the load's `Rs_ohm` and `losses` for its own fixed Rg 0.1 and Qa 100,
     *  but counts the drivers as the Box tab does: WinISD's picker divides the design object's Nd·Vas (`0x4b0`, halved
     *  for Iso-barik), written by `fr_45e090` (winisd_research/archive/TECH_FINDINGS.md, "Number of drivers and placement"). */
    sealedPickerVolume(targetQtc: number, load: DriveLoad, losses: SealedBoxLosses, winisdPicker: boolean): number | null {
        if (!winisdPicker) return this.sealedVolumeForQtc(targetQtc, load, losses);
        const {Vas_m3, Qes, Qms} = this.specs;
        // The Re the amplifier sees: the picker loads Qes with Rg against it.
        const [Vas, qes, qms, Re] = [Vas_m3.value, Qes.value, Qms.value, this.specs.solverParams().Re_terminal_ohm.value];
        return Vas === null || qes === null || qms === null || Re === null
            ? null
            : this.engine.sealed.winisdPickerVolume(
                {Vas: this.engine.sealed.arrayVas(Vas, load.nDrivers, load.loading), Qes: qes, Qms: qms, Re}, targetQtc);
    }

    /** What the sealed-box engine takes of this driver, or null while Fs, Vas or Qts is unresolved. */
    #sealedFeed(load: DriveLoad, losses: SealedBoxLosses): Omit<SealedParams, 'Vb'> | null {
        const Fs = this.specs.Fs_hz.value, Vas = this.specs.Vas_m3.value, Qts = this.heatedSourceLoadedQts(load);
        return Fs === null || Vas === null || Qts === null
            ? null
            : {Fs, Vas: this.engine.sealed.arrayVas(Vas, load.nDrivers, load.loading), Qts, Ql: losses.Ql, Qa: losses.Qa};
    }

    /** The vented box `alignment` designs for this driver as `load` drives it (source resistance, driver count, placement) with box
     *  losses `Ql` — WinISD designs for the source-loaded Qts, not the datasheet Qts, and for all the project's drivers:
     *  the proposed volume scales with the array Vas (N·Vas, halved for Iso-barik, the engine's `arrayVas`) while the tuning
     *  stays the same (winisd_research/runs/vented-picker-ndrivers-20261118/RESULT.md). Null without Fs/Qts/Vas. */
    ventedDesign(alignment: VentedAlignment, load: DriveLoad, Ql: number): VentedDesign | null {
        return this.ventedAlignmentResult(alignment, load, Ql).design;
    }

    /** A proposed alignment, or the driver figures needed to calculate it. */
    ventedAlignmentResult(alignment: VentedAlignment, load: DriveLoad, Ql: number): VentedAlignmentResult {
        const Fs_hz = this.specs.Fs_hz.value, Vas_m3 = this.specs.Vas_m3.value;
        const QtsLoaded = this.sourceLoadedQts(load.Rs_ohm);
        if (Fs_hz === null || QtsLoaded === null || Vas_m3 === null) {
            const missing: string[] = [];
            if (Fs_hz === null) missing.push('Fs');
            if (QtsLoaded === null) missing.push('Qts');
            if (Vas_m3 === null) missing.push('Vas');
            return { design: null, notice: `Missing driver figures: ${missing.join(', ')}.` };
        }
        return {
            design: this.engine.vented.alignment(
                alignment, Fs_hz, QtsLoaded, this.engine.sealed.arrayVas(Vas_m3, load.nDrivers, load.loading), Ql),
            notice: null,
        };
    }

    /** Stated values that contradict each other, each stated against what the other stated
     *  values imply. Every value involved exists and every chart plots from the values AS
     *  STATED — a data-quality conflict to resolve, not a blocker. */
    inconsistentInputReasons(): readonly DqReason[] {
        return this.issues().flatMap(issue => {
            switch (issue.kind) {
                case 'inconsistent-inputs':
                    return [{
                        subject: this.engine.issues.plainNames(issue.target),
                        text: `${this.specs.solverParams()[issue.target].entered ? 'stated' : 'calculated'} as ${displayed(issue.target, issue.actual)}, the others imply ${displayed(issue.target, issue.expected)}, ${this.engine.issues.percentApart(issue.expected, issue.actual)} apart`,
                    }];
                case 'missing-dependencies':
                case 'approximate-charts':
                case 'result-refused':
                case 'out-of-range':
                case 'outside-normal-band':
                case 'wiring-not-stated':
                case 'wiring-inferred':
                case 'multi-coil-without-numvc':
                    return [];
            }
        });
    }

    /** The range and calc quality checks (a value outside its field's plausible band; stated
     *  values that disagree beyond their printed precision) as `warn` entries, one per issue,
     *  named by the field it is about. A blank a solve still needs is not a quality finding and is
     *  left out. */
    dataQualityWarnings(): DriverError[] {
        return this.issues().flatMap((issue): DriverError[] => {
            switch (issue.kind) {
                case 'out-of-range':
                case 'wiring-not-stated':
                case 'multi-coil-without-numvc':
                    return [{level: 'warn', field: issue.field, message: issue.text}];
                case 'inconsistent-inputs':
                case 'approximate-charts':
                case 'outside-normal-band':
                    return [{level: 'warn', field: issue.target, message: issue.text}];
                // A note, not a warning: the wiring was inferred, and the issue says from what.
                // A refused calculation is a note too: the field says why it is empty, and the data
                // quality count does not move for a value the app declined to invent.
                case 'result-refused':
                case 'wiring-inferred':
                case 'missing-dependencies':
                    return [];
            }
        });
    }

    /** An INDEPENDENT driver carrying this one's current values — and, with `update()`, the whole
     *  of how an editor works: take a copy, let the user edit THAT, and on OK write it back with
     *  `update()`; on Cancel simply drop it. The original never sees an intermediate value, so
     *  Cancel needs no layer, no session object and no adapter, and the same code serves an
     *  embedded driver and a standalone one alike — which is what a generic editor wants. What makes "Save to My Drivers",
     *  "edit a bundle entry" and "fork this entry" possible without any of them reaching into the
     *  storage this window points at. Always STANDALONE — a copy belongs to nothing until
     *  something adopts it (via `OpenISDDriverEmbedded.update()`, or a repo save). */
    /** ON: every write derives. OFF: a write still lands, but `resolve()` stops deriving and every field stays frozen at what it reads. */
    #autoCalculate = true;

    get autoCalculate(): boolean {
        return this.#autoCalculate;
    }

    /** Flipping ON resolves immediately, catching up on every write made while OFF in one pass. Flipping OFF makes no write of its own. */
    setAutoCalculate(enabled: boolean): void {
        this.#autoCalculate = enabled;
        if (enabled) this.resolve();
    }

    /** The id a copy of this driver (`detach()`) carries: a standalone driver keeps its own, a driver in a project gets a new one. */
    protected abstract readonly idForCopy: () => string;

    /** The id this driver holds after `update()` adopts a record whose id is `adopted`: a standalone driver keeps it, a project's driver has none. */
    protected abstract idAfterAdopting(adopted: string): string;

    /** The stable identity carried by the record. */
    uuid(): string {
        return this.record.value.uuid.value;
    }

    /** A standalone copy in this driver's own context, so its Cms, Vas and air read as this driver's do. */
    detach(): OpenISDDriverStandalone {
        const copy = this.cloneDriver();
        copy.uuid = {value: this.idForCopy()};
        return this.wrapCopy(copy);
    }

    /** `copy` as a standalone driver read with this driver's own kind of context: a project's driver passes the project's on, a managed one its managed context. */
    protected abstract wrapCopy(copy: DriverDeviceJson): OpenISDDriverStandalone;


    /** An independent standalone copy with a new record identity. Used when a driver crosses into
     * a new owner, such as a project embedding or an explicit user copy. */
    copyAsNew(newId: () => string): OpenISDDriverStandalone {
        const copy = this.cloneDriver();
        copy.uuid = { value: newId() };
        return this.wrapCopy(copy);
    }

    /** @internal The record a save writes, deep-cloned. Same seam as
     *  `OpenISDProject.cloneProject()` — the persistence layer's one way to reach the raw record
     *  it stores, never field by field. Clones before handing it out, so the caller can store or
     *  hand the result elsewhere without aliasing this driver's own live record — a shallow
     *  `{...}` spread is not enough, since every nested field object (`brand`, `driver_type`,
     *  `specs.woofer.Fs`, …) would still be the same reference as the live record. */
    cloneDriver(): DriverDeviceJson {
        return {...structuredClone(this.record.value), schemaVersion: CURRENT_SCHEMA_VERSION};
    }

    /** Replace this driver's whole record with `source`'s current values. The write-back
     *  primitive: a project adopting a different driver, or an edit made on a detached copy being
     *  put back.
     *
     *  Reads `source.record` directly. Legal because `record` is PROTECTED and this method belongs
     *  to the class that declares it, so one driver may read another's — and no consumer can,
     *  because a protected member is not on the public surface.
     *
     *  Deep-cloned: after this call the two records share no nested object, so neither driver's
     *  later edits reach the other regardless of how the storage layer applies writes. */
    update(source: OpenISDDriver): void {
        const copy = structuredClone(source.record.value);
        this.record.set({...copy, uuid: {...copy.uuid, value: this.idAfterAdopting(copy.uuid.value)}});
    }

    /** Make this driver a copy: its `model` states so, so `<brand>/<model>` differs from the
     *  driver it was copied from and the two stand side by side rather than one replacing the
     *  other. Called on a detached copy, before it is saved; a copy is a new record identity. */
    renameToCopy(newId: () => string): void {
        this.model.set('Copy of ' + this.model.value);
        const copy = this.cloneDriver();
        copy.uuid = { value: newId() };
        this.record.set(copy);
    }

    /** The product series this driver belongs to (e.g. "Reference Series"), or null. Descriptive
     *  only — the picker's preview text, never a simulated quantity. Null when the record omits
     *  it. */
    get series(): Readable<string | null> {
        return new ReadableFieldImpl<string | null>(() => {
            const v = this.record.value.series?.value ?? null;
            return v === null ? absentCell<string>('series') : enteredCell<string | null>('series', v);
        });
    }

    /** The nominal size the maker prints, in cm, or null where none is printed. Read for the library's size search and
     *  its list; never a simulated quantity. */
    get nominalSize_cm(): Readable<number | null> {
        return new ReadableFieldImpl<number | null>(() => {
            const v = this.record.value.nominal_size_cm?.value ?? null;
            return v === null ? absentCell<number>('nominal_size_cm') : enteredCell<number | null>('nominal_size_cm', v);
        });
    }

    /** The manufacturer's own part number — scraper-derived for a bundled record, editor-entered
     *  for a My Driver. `sku` is `derivedFieldOf(z.string())` — schema-guaranteed, `.value`
     *  typed `string`, never null, unlike `series`/`description`, and with no "not entered"
     *  state to clear to: emptying it is `set('')`, the same as `brand`/`model`. */
    get sku(): Readable<string> & Entered & Writable<string> {
        return new SetOnlyFieldImpl<string>(
            () => enteredCell('sku', this.record.value.sku.value),
            {
                entered: (v: string) => {
                    this.record.set({...this.record.value, sku: {value: v}});
                },
            },
        );
    }

    /** Free-text description from the datasheet, or null. Preview text only. */
    get description(): Readable<string | null> {
        return new ReadableFieldImpl<string | null>(() => {
            const v = this.record.value.description?.value ?? null;
            return v === null ? absentCell<string>('description') : enteredCell<string | null>('description', v);
        });
    }

    toOpenIsdDeviceJson(): DriverDeviceJson {
        return this.record.value;
    }

    /** This driver as `.owdr` text — openisd driver JSON, the form `OpenISDDriver.fromOwdrText` reads
     *  back. The serialisation stays inside the domain so the record type never crosses the
     *  package boundary. */
    toOwdrText(): string {
        return OpenISDDeviceJson.toOpenisdDriverJson(this.record.value);
    }

    /** This driver as WinISD `.wdr` text — the form `DriverRecordConverter.winIsdDriverToOpenIsdDriver` reads back.
     *
     *  `.wdr` states far less than an openisd record does: a field WinISD has no key for is
     *  dropped, so this is a lossy write and the round trip is not an identity. `errors` carries
     *  every such loss the converter reported. */
    toWdrIniText(): { value: string | null; errors: DriverError[] } {
        const errors: DriverError[] = [];
        const wdr = openIsdDriverToWinIsdDriver(this, errors);
        return {value: wdr.toWdrIni(), errors};
    }

}

// `OpenISDDriverStandalone` stays in THIS file, alongside its base — never its own module. Their
// static methods (`OpenISDDriver.empty()`/`fromConformingRecord()`/`fromOwdrText()`/`detach()`
// all delegate to `OpenISDDriverStandalone.wrap()`) and its `extends OpenISDDriver` clause make
// each a compile-time dependency of the other. Splitting them into separate files makes that a
// circular MODULE import: whichever file loads first hits `extends OpenISDDriver` (or a static
// call on `OpenISDDriverStandalone`) before the other module has finished evaluating —
// `TypeError: Class extends value undefined is not a constructor or null`, reproduced by
// `npx vitest run packages/design/test/domain/driver-record.test.ts` when the two lived in separate files.
// Kept together, the cycle never crosses a module boundary.

/** A driver that belongs to no project — a My Drivers entry, a bundle row, a detached copy.
 *  `wrap()` windows onto a record the caller owns; the record is not copied, it is referenced.
 *
 *  `export`ed for `openisdTransforms.ts` (`conformingRecordToOpenIsdDriver` calls `wrap()`);
 *  `domain/index.ts` does not re-export it, so no consumer outside `packages/design` sees it. */
/** One data-quality reason: `subject` is the field name to highlight, `text` the rest of the
 *  sentence. Kept apart so a renderer can show the subject distinctly without scraping it back
 *  out of an assembled sentence. */
export interface DqReason {
    readonly subject: string;
    readonly text: string;
}

type VentedAlignmentResult = { design: VentedDesign; notice: null } | { design: null; notice: string };

/** The box losses a sealed box is judged under: leakage `Ql` and absorption `Qa`. */
export interface SealedBoxLosses {
    readonly Ql: number;
    readonly Qa: number;
}

/** A record held in a variable, as a lens. */
function heldRecord(json: DriverDeviceJson): SimpleField<DriverDeviceJson> {
    let current = json;
    return {
        get value() { return current; },
        set: (j) => {
            current = j;
        },
    };
}

export class OpenISDDriverStandalone extends OpenISDDriver {
    protected readonly idForCopy = (): string => this.uuid();

    protected idAfterAdopting(adopted: string): string {
        return adopted;
    }

    protected wrapCopy(copy: DriverDeviceJson): OpenISDDriverStandalone {
        return OpenISDDriverStandalone.#over(heldRecord(copy), this.engine, this.context);
    }

    /** A driver the app manages outside any project (My Drivers, the catalogue, the New Driver editor). */
    static wrap(json: DriverDeviceJson, engine: Engine, context: AppContext): OpenISDDriverStandalone {
        return OpenISDDriverStandalone.#over(heldRecord(json), engine, context);
    }

    /** A copy of a project's driver: it is read with the project's context: its air, and whether a What-if is open. */
    static wrapProjectCopy(json: DriverDeviceJson, engine: Engine, context: ProjectContext): OpenISDDriverStandalone {
        return OpenISDDriverStandalone.#over(heldRecord(json), engine, context);
    }

    static #over(raw: SimpleField<DriverDeviceJson>, engine: Engine, context: DriverContext): OpenISDDriverStandalone {
        // S2-7c: every write resolves from here on — a solve's own `setCalculated` writes
        // travel through this same lens and must not re-trigger (`resolvingField`'s reentrancy
        // guard). `driver` is assigned before `onWrite` can ever run: the guarded callback only
        // fires from a `.set()` call, and construction itself performs none (see the base
        // constructor's own note on why it does not resolve itself).
        // eslint-disable-next-line prefer-const
        let driver!: OpenISDDriverStandalone;
        const record = resolvingField(raw, () => driver.resolve());
        driver = new OpenISDDriverStandalone(record, engine, context);
        // The one-shot cache-on-load (S7-d): a standalone driver is a genuine single long-lived
        // instance, so — unlike an embedded one, rebuilt fresh on every access — resolving once
        // here is exactly the "'C' is a cache, recomputed on load" contract, not a write-on-read
        // hazard. Goes through the wrapped lens like any other write, so it is guarded the same
        // way and reachable from `driver.resolve()` above without recursing.
        driver.resolve();
        return driver;
    }

}
