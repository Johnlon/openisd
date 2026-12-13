/**
 * `OpenISDProject` <-> WinISD `.wpr` — the project-level counterpart to
 * `driverRecordConverter.ts`'s `openIsdDriverToWinIsdDriver`/`winISDDriverToOpenISDDeviceJson`
 * pair. Free functions, not methods on `OpenISDProject` — `packages/design/AGENTS.md` "expose
 * only the class surface from domain/index.ts": these live beside `WinISDProject`, which does no
 * physics and no unit conversion of its own (its own doc comment), and take the already-computed
 * numbers from the domain.
 *
 * Scope: all six box types. `sealed`/`vented`/`bandpass4`/`box-passive-radiator` are verified
 * against the golden corpus under `packages/design/test/winisd/fixtures/winisd-parity/goldens/`.
 * `bandpass6` (`BType=3`) and `abc` (`BType=5`) are verified against two real WinISD-written
 * `.wpr` files each — a live debugger capture and a `docs/samples/` sample — in
 * `packages/design/test/winisd/winIsdProjectToOpenIsdProject.test.ts` and `openIsdProjectToWinIsdProject.test.ts`; both chambers on both box types are vented
 * and independently tunable, so their `[Box]` keys are `Vr`/`Fr`/`Vf`/`Ff` plus a loss triple per
 * chamber, identical in layout to `bandpass4`'s pair with an added `Fr`/rear-port triple; `abc`
 * additionally carries a `[VentIntra]` section for the port connecting its two chambers.
 *
 * `phi` (`.wpr`'s `[Box]` humidity key) is WinISD's FRACTION, 0.0-1.0; `OpenISDProject`'s own
 * `envHumidityPct()`/`setEnvHumidityPct()` is a PERCENTAGE, 0-100 (confirmed at its own doc
 * comment and call sites in `project.ts`) — the ÷100/×100 conversion happens ONLY here, never
 * inside `WinISDProject` or `OpenISDProject` themselves.
 */
import type {Box} from './box/box.js';
import type {Vent} from './vent.js';
import {OpenISDDriver} from './driver/openISDDriver.js';
import {type DriverFromRecord} from './driverRoundTripDiffs.js';
import {OpenISDPassiveRadiatorStandalone} from './passiveRadiator/openISDPassiveRadiatorStandalone.js';
import {OpenISDProject} from './project/openISDProject.js';
import {ProjectBuilder} from './openisdTransforms.js';
import {type DriverError, type Engine, type Filter} from '../engine/index.js';
import {ToggleField} from '../fields/field.js';
import {WINISD_MAX_FILTER_ORDER} from '../fields/filterLimits.js';

import {openIsdDriverToWinIsdDriver} from './driverRecordConverter.js';
import {WinISDDriver} from '../winisd/winisdDriver.js';
import {WinISDProject} from '../winisd/winisdProject.js';
import {type OpenISDProjectJson, type OpenISDProjectSessionJson, type RadiatorDeviceJson, type SpecEntryJson} from './openisdSchema.js';
import {winISDDriverToOpenISDDeviceJson} from './winIsdDriverImport.js';
import {dateStamp} from './appContext.js';

/** `WinISDProject.build()`'s value shape: section name -> key -> value. */
type WprValues = Record<string, Record<string, string | number>>;




/** What a blank volume is written as: 1 L. WinISD opens a project with `Vr=0`, but a volume of 0
 *  is not a box, and WinISD has no way to mark a box value as not stated (its `[Box]` section has
 *  no ParState). A blank volume is saved as 1 (litre) when not stated. */
const BLANK_VOLUME_EXPORT_M3 = 0.001;

/** `volume_m3` as `.wpr` writes it, warning in `errors` when it is blank. */
function exportVolume(key: 'Vr' | 'Vf', volume_m3: number | null, errors: DriverError[]): number {
  if (volume_m3 !== null) return volume_m3;
  const name = key === 'Vr' ? 'Box volume' : 'Front chamber volume';
  errors.push({level: 'warn', field: `Box ${key}`, message: `${name} was blank; written as 1 L so WinISD can open the file`});
  return BLANK_VOLUME_EXPORT_M3;
}

/** `[Box]`'s own values, per box type — every `BoxType` is covered. A blank volume is written as
 *  1 L with a warning in `errors`. */
function boxSectionValues(
  box: Box, boxType: Box['boxType']['value'], errors: DriverError[],
): Record<string, string | number> {
  switch (boxType) {
    case 'sealed': {
      const v: Record<string, string | number> = {BType: 0, Vr: exportVolume('Vr', box.sealed.volume_m3.value, errors)};
      const fr = box.sealed.resonance_hz.value;
      if (fr != null) v.Fr = fr;
      v.Qlr = box.sealed.losses.Ql.value;
      v.Qar = box.sealed.losses.Qa.value;
      return v;
    }
    case 'vented': {
      const v: Record<string, string | number> = {
        BType: 1,
        Vr: exportVolume('Vr', box.vented.volume_m3.value, errors),
        Fr: box.vented.tuning_goal_hz.value ?? 0,
      };
      v.Qlr = box.vented.losses.Ql.value;
      v.Qar = box.vented.losses.Qa.value;
      v.Qpr = box.vented.losses.Qp.value;
      const area = box.vented.vent.area_m2.value;
      if (area != null) v.Sdrport = area;
      return v;
    }
    case 'bandpass4': {
      const v: Record<string, string | number> = {
        BType: 2,
        Vr: exportVolume('Vr', box.bandpass4.chambers.rear.volume_m3.value, errors),
        Vf: exportVolume('Vf', box.bandpass4.chambers.front.volume_m3.value, errors),
        Ff: box.bandpass4.chambers.front.tuning_goal_hz.value ?? 0,
      };
      const frc = box.bandpass4.chambers.rear.resonance_hz.value;
      if (frc != null) v.Fr = frc;
      v.Qlr = box.bandpass4.chambers.rear.losses.Ql.value;
      v.Qar = box.bandpass4.chambers.rear.losses.Qa.value;
      v.Qiclfr = box.bandpass4.Qiclfr.value;
      v.Qlf = box.bandpass4.chambers.front.losses.Ql.value;
      v.Qaf = box.bandpass4.chambers.front.losses.Qa.value;
      v.Qpf = box.bandpass4.chambers.front.losses.Qp.value;
      const area = box.bandpass4.vents.front.area_m2.value;
      if (area != null) v.Sdfport = area;
      return v;
    }
    case 'box-passive-radiator': {
      const v: Record<string, string | number> = {
        BType: 4,
        Vr: exportVolume('Vr', box.passiveRadiator.volume_m3.value, errors),
        Npr: box.passiveRadiator.count.value,
      };
      const fr = box.passiveRadiator.systemTuning_hz.value;
      if (fr != null) v.Fr = fr;
      v.Qlr = box.passiveRadiator.losses.Ql.value;
      v.Qar = box.passiveRadiator.losses.Qa.value;
      return v;
    }
    case 'bandpass6': {
      const v: Record<string, string | number> = {
        BType: 3,
        Vr: exportVolume('Vr', box.bandpass6.chambers.rear.volume_m3.value, errors),
        Fr: box.bandpass6.chambers.rear.tuning_goal_hz.value ?? 0,
        Vf: exportVolume('Vf', box.bandpass6.chambers.front.volume_m3.value, errors),
        Ff: box.bandpass6.chambers.front.tuning_goal_hz.value ?? 0,
      };
      v.Qlr = box.bandpass6.chambers.rear.losses.Ql.value;
      v.Qar = box.bandpass6.chambers.rear.losses.Qa.value;
      v.Qpr = box.bandpass6.chambers.rear.losses.Qp.value;
      v.Qiclfr = box.bandpass6.Qiclfr.value;
      v.Qlf = box.bandpass6.chambers.front.losses.Ql.value;
      v.Qaf = box.bandpass6.chambers.front.losses.Qa.value;
      v.Qpf = box.bandpass6.chambers.front.losses.Qp.value;
      const rearArea = box.bandpass6.vents.rear.area_m2.value;
      if (rearArea != null) v.Sdrport = rearArea;
      const frontArea = box.bandpass6.vents.front.area_m2.value;
      if (frontArea != null) v.Sdfport = frontArea;
      return v;
    }
    case 'abc': {
      const v: Record<string, string | number> = {
        BType: 5,
        Vr: exportVolume('Vr', box.abc.chambers.rear.volume_m3.value, errors),
        Fr: box.abc.chambers.rear.tuning_goal_hz.value ?? 0,
        Vf: exportVolume('Vf', box.abc.chambers.front.volume_m3.value, errors),
        Ff: box.abc.chambers.front.tuning_goal_hz.value ?? 0,
      };
      v.Qlr = box.abc.chambers.rear.losses.Ql.value;
      v.Qar = box.abc.chambers.rear.losses.Qa.value;
      v.Qpr = box.abc.chambers.rear.losses.Qp.value;
      v.Qiclfr = box.abc.Qiclfr.value;
      v.Qlf = box.abc.chambers.front.losses.Ql.value;
      v.Qaf = box.abc.chambers.front.losses.Qa.value;
      v.Qpf = box.abc.chambers.front.losses.Qp.value;
      const rearArea = box.abc.vents.rear.area_m2.value;
      if (rearArea != null) v.Sdrport = rearArea;
      const frontArea = box.abc.vents.front.area_m2.value;
      if (frontArea != null) v.Sdfport = frontArea;
      return v;
    }
  }
}

/** `[VentFront]`/`[VentRear]`/`[VentIntra]` values for box types that have a single port whose
 *  geometry this bridge can read directly. WinISD's `Shape` is 1 (round, `dia1` = diameter) or 2
 *  (rectangle, `dia1` = width and `dia2` = height here); see `docs/research/WPR_VENT_SHAPES.md`.
 *  `crosscalc` changes nothing in WinISD, so `WinISDProject.TEMPLATE`'s own default is left in
 *  place, as for everything this function does not explicitly state. */
function ventSectionValues(
  box: Box, boxType: Box['boxType']['value'],
): Record<string, Record<string, string | number>> {
  const out: Record<string, Record<string, string | number>> = {};
  const oneVent = (vent: Box['vented']['vent'], fb_hz: number | null): Record<string, string | number> => {
    const v: Record<string, string | number> = {};
    // A resolved project always states a port count — its resolve stores the default as a 'C'
    // entry — so null reaches here only from an unresolved one, and writes the same default.
    v.Num = vent.count.value;
    if (vent.shape.value === 'round') {
      v.Shape = 1;
      const diameter = vent.diameter_m.value;
      if (diameter != null) v.dia1 = diameter;
    } else {
      v.Shape = 2;
      const width = vent.width_m.value;
      if (width != null) v.dia1 = width;
      const height = vent.height_m.value;
      if (height != null) v.dia2 = height;
    }
    if (fb_hz != null) v.Fb = fb_hz;
    const area = vent.area_m2.value;
    if (area != null) v.carea = area;
    const length = vent.length_m.value;
    if (length != null) v.len = length;
    v.endcorrection = vent.endCorrection_m.value;
    return v;
  };

  if (boxType === 'vented') {
    out.VentRear = oneVent(box.vented.vent, box.vented.tuning_goal_hz.value);
  } else if (boxType === 'bandpass4') {
    out.VentFront = oneVent(box.bandpass4.vents.front, box.bandpass4.chambers.front.tuning_goal_hz.value);
  } else if (boxType === 'bandpass6') {
    out.VentRear = oneVent(box.bandpass6.vents.rear, box.bandpass6.chambers.rear.tuning_goal_hz.value);
    out.VentFront = oneVent(box.bandpass6.vents.front, box.bandpass6.chambers.front.tuning_goal_hz.value);
  } else if (boxType === 'abc') {
    out.VentRear = oneVent(box.abc.vents.rear, box.abc.chambers.rear.tuning_goal_hz.value);
    out.VentFront = oneVent(box.abc.vents.front, box.abc.chambers.front.tuning_goal_hz.value);
    // The connecting port between the two chambers, not tuned to either — no `fb_hz`.
    out.VentIntra = oneVent(box.abc.vents.intra, null);
  }
  return out;
}

/** The one message for a `BType` this importer does not read — absent, or a code WinISD writes
 *  that has no OpenISD topology yet. */
function unsupportedBType(bType: number | null | undefined): string {
  return `Unsupported or missing box type (BType=${String(bType)}): WinISD import supports sealed (0), vented (1), 4th-order bandpass (2), passive radiator (4), 6th-order bandpass (3) and ABC (5) boxes.`;
}

/** One `[VentRear]`/`[VentFront]`/`[VentIntra]` block's `Shape`/`dia1`/`dia2`/`endcorrection` -> a
 *  `VentWindow`'s shape, sizes and `endCorrection_m` (`docs/research/WPR_VENT_SHAPES.md`).
 *  `Shape=1` is round: `dia1` is the diameter, `dia2` is stale and ignored. `Shape=2` is a
 *  rectangle: `dia1` is the width and `dia2` the height. Any other stated `Shape` is a warn and
 *  leaves the geometry alone (WinISD calculates nothing for it). `endcorrection` is a coefficient
 *  (×D) in the file and in `endCorrection_m` alike. A missing or non-numeric key leaves the
 *  vent's own default in place (older files omit keys) — never an error. Called BEFORE
 *  `vent.count.set(Num)`: the geometry write is what the vent's own length ends up computed
 *  from, so it must land first. */
function importVentGeometry(
  wpr: WinISDProject, section: string, vent: Vent, errors: DriverError[],
): void {
  const shapeRaw = wpr.number(section, 'Shape');
  if (shapeRaw == null || shapeRaw === 1) {
    const dia1 = wpr.number(section, 'dia1');
    if (dia1 != null) vent.diameter_m.set(dia1);
  } else if (shapeRaw === 2) {
    vent.shape.set('slotted');
    const dia1 = wpr.number(section, 'dia1');
    if (dia1 != null) vent.width_m.set(dia1);
    const dia2 = wpr.number(section, 'dia2');
    if (dia2 != null) vent.height_m.set(dia2);
  } else {
    errors.push({
      level: 'warn', field: `${section} Shape`,
      message: `vent shape ${shapeRaw} not imported: WinISD knows only round (1) and rectangular (2) vents`,
    });
  }
  const endcorrection = wpr.number(section, 'endcorrection');
  if (endcorrection != null) vent.endCorrection_m.set(endcorrection);
}

/** WinISD tunes from the chamber's tuning on load and writes `len` only as a read-out, so a usable
 *  tuning decides the length and the saved `len` is dropped. The saved length is kept when the tuning
 *  gives no finite positive length (0.25 m saved at Fr = 1000 Hz, or Fr = 0). */
function keepSavedLengthWithoutTuning(wpr: WinISDProject, section: string, vent: Vent): void {
  const length = wpr.number(section, 'len');
  if (length == null) return;
  const derived = vent.length_m.value;
  const tuningDecides = derived !== null && Number.isFinite(derived) && derived > 0;
  if (!tuningDecides) vent.length_m.set(length);
}

/** One tuned port of a box: its `.wpr` vent section, and where its chamber and vent sit in the project and in the record. */
interface TunedPort {
  readonly section: 'VentRear' | 'VentFront';
  readonly vent: (project: OpenISDProject) => Vent;
  /** `box` with this port's chamber tuning and vent length both stated as entered. */
  readonly stated: (box: OpenISDProjectJson['box'], tuning: SpecEntryJson, length: SpecEntryJson) => OpenISDProjectJson['box'];
}

const VENTED_PORT: TunedPort = Object.freeze({
  section: 'VentRear',
  vent: (p: OpenISDProject) => p.box.vented.vent,
  stated: (box: OpenISDProjectJson['box'], tuning_goal_hz: SpecEntryJson, length_m: SpecEntryJson) => ({...box, vented: {
    ...box.vented, chamber: {...box.vented.chamber, tuning_goal_hz}, vent: {...box.vented.vent, length_m}}}),
});
const BANDPASS4_FRONT_PORT: TunedPort = Object.freeze({
  section: 'VentFront',
  vent: (p: OpenISDProject) => p.box.bandpass4.vents.front,
  stated: (box: OpenISDProjectJson['box'], tuning_goal_hz: SpecEntryJson, length_m: SpecEntryJson) => ({...box, bandpass4: {
    ...box.bandpass4, front: {...box.bandpass4.front, tuning_goal_hz}, frontVent: {...box.bandpass4.frontVent, length_m}}}),
});
const BANDPASS6_REAR_PORT: TunedPort = Object.freeze({
  section: 'VentRear',
  vent: (p: OpenISDProject) => p.box.bandpass6.vents.rear,
  stated: (box: OpenISDProjectJson['box'], tuning_goal_hz: SpecEntryJson, length_m: SpecEntryJson) => ({...box, bandpass6: {
    ...box.bandpass6, rear: {...box.bandpass6.rear, tuning_goal_hz}, rearVent: {...box.bandpass6.rearVent, length_m}}}),
});
const BANDPASS6_FRONT_PORT: TunedPort = Object.freeze({
  section: 'VentFront',
  vent: (p: OpenISDProject) => p.box.bandpass6.vents.front,
  stated: (box: OpenISDProjectJson['box'], tuning_goal_hz: SpecEntryJson, length_m: SpecEntryJson) => ({...box, bandpass6: {
    ...box.bandpass6, front: {...box.bandpass6.front, tuning_goal_hz}, frontVent: {...box.bandpass6.frontVent, length_m}}}),
});
const ABC_REAR_PORT: TunedPort = Object.freeze({
  section: 'VentRear',
  vent: (p: OpenISDProject) => p.box.abc.vents.rear,
  stated: (box: OpenISDProjectJson['box'], tuning_goal_hz: SpecEntryJson, length_m: SpecEntryJson) => ({...box, abc: {
    ...box.abc, rear: {...box.abc.rear, tuning_goal_hz}, rearVent: {...box.abc.rearVent, length_m}}}),
});
const ABC_FRONT_PORT: TunedPort = Object.freeze({
  section: 'VentFront',
  vent: (p: OpenISDProject) => p.box.abc.vents.front,
  stated: (box: OpenISDProjectJson['box'], tuning_goal_hz: SpecEntryJson, length_m: SpecEntryJson) => ({...box, abc: {
    ...box.abc, front: {...box.abc.front, tuning_goal_hz}, frontVent: {...box.abc.frontVent, length_m}}}),
});

/** `session` with `port`'s tuning and port length both stated, as a file that states both is read. */
function withTuningAndLength(session: OpenISDProjectSessionJson, port: TunedPort, tuning_hz: number, length_m: number): OpenISDProjectSessionJson {
  const stated = (record: OpenISDProjectJson): OpenISDProjectJson =>
    ({...record, box: port.stated(record.box, {state: 'E', value: tuning_hz}, {state: 'E', value: length_m})});
  return {...session, saved: stated(session.saved), edited: session.edited === null ? null : stated(session.edited)};
}

/** A `.wpr` imported: the project (null when it could not be read), what was wrong with the file, and notes for the user. */
export interface ImportedWinIsdProject {
  readonly value: OpenISDProject | null;
  readonly errors: DriverError[];
  readonly notes?: readonly string[];
}

/** Project file conversion — a project to WinISD's `.wpr` model and `.wpr` text back to a
 *  project — holding the one engine every project it builds is given. */
export class WinIsdProjectConverter {
  constructor(
    private readonly engine: Engine,
    private readonly driverFromRecord: DriverFromRecord = OpenISDDriver.fromConformingRecord,
  ) {}

  /** When a tuning cannot determine a positive port length, retain the file's tuning beside its saved length:
   *  writing the length through the project's fields takes the tuning's entry, so both are stated through the saved record. */
  #keepUnusableTuningBesideLength(project: OpenISDProject, wpr: WinISDProject, port: TunedPort, tuning_hz: number, tuningCanSetLength: boolean, errors: DriverError[]): OpenISDProject {
    const length = wpr.number(port.section, 'len');
    if (length == null || !(Number.isFinite(length) && length > 0)) return project;
    if (tuningCanSetLength) return project;
    if (port.vent(project).length_m.value !== length) return project;
    errors.push({
      level: 'warn', field: `${port.section} Fr`,
      message: `${tuning_hz} Hz cannot determine a positive port length; the stated tuning and saved port length were kept.`,
    });
    return OpenISDProject.wrapSession(withTuningAndLength(project.cloneSession(), port, tuning_hz, length), this.engine);
  }

  /** The saved length of a tuned port whose tuning gives none, and an unusable tuning kept beside it: the two steps
   *  every tuned port's import ends with, after its geometry and count are in. */
  #withSavedPortLength(project: OpenISDProject, wpr: WinISDProject, port: TunedPort, tuning_hz: number, errors: DriverError[]): OpenISDProject {
    const derivedLength = port.vent(project).length_m.value;
    const tuningCanSetLength = Number.isFinite(tuning_hz) && tuning_hz > 0
      && derivedLength !== null && Number.isFinite(derivedLength) && derivedLength > 0;
    keepSavedLengthWithoutTuning(wpr, port.section, port.vent(project));
    return this.#keepUnusableTuningBesideLength(project, wpr, port, tuning_hz, tuningCanSetLength, errors);
  }

  /**
   * `OpenISDProject` -> a `WinISDProject` ready to render as `.wpr` text.
   *
   * Never throws for bad input: a driver spec that will not convert (e.g. a value out of `.wdr`'s
   * range) comes back as warn/error entries in `errors`, `value` still populated where possible.
   */
  openIsdProjectToWinIsdProject(
    live: OpenISDProject
  ): { value: WinISDProject | null; errors: DriverError[] } {
    // A SNAPSHOT of the committed state: an open what-if never reaches a file, and this converter
    // keeps no hold on the live project.
    const project = live.committedSnapshot();
    const errors: DriverError[] = [];

    const driverErrors: DriverError[] = [];
    const wdrDriver = openIsdDriverToWinIsdDriver(project.coilWiring.driverAtMine(), driverErrors);
    errors.push(...driverErrors);

    // WinISD's [Box] has a driver count and an isobaric flag, but no array wiring field. Its
    // default connection is parallel, so a series array cannot be represented faithfully.
    if (project.nDrivers.value > 1 && project.driverWiring.value === 'series') {
      errors.push({level: 'warn', field: 'Box driver wiring', message: 'Series driver wiring is not represented in WinISD .wpr files; WinISD will use its default parallel wiring'});
    }

    const box = project.box;
    const boxType = box.boxType.value;
    const boxValues = boxSectionValues(box, boxType, errors);

    // No usable Re, no power: P is left out rather than invented.
    const power_W = project.powerDrive_W.value;
    if (power_W === null) {
      errors.push({level: 'warn', field: 'SignalSource P', message: 'P not written: the driver has no usable Re, so P = V²/Re cannot be stated'});
    }

    const nowStamp = dateStamp(new Date());
    const tempK = project.envTempK.value;
    const pressurePa = project.envPressurePa.value;
    const humidityPct = project.envHumidityPct.value;

    const values: WprValues = {
      ProjectInfo: {
        Description: project.description.value,
        Creator: project.creator.value,
        CreateDate: project.created.value || nowStamp,
        ModifyDate: project.modified.value || nowStamp,
      },
      Box: {
        ...boxValues,
        // The current air; a quantity with no value is left to the template's own.
        ...(tempK === null ? {} : {T: tempK}),
        ...(pressurePa === null ? {} : {p: pressurePa}),
        ...(humidityPct === null ? {} : {phi: humidityPct / 100}),
        // The coil's temperature coefficient and its modelled rise. Left out, the template writes
        // WinISD's own defaults over whatever the design states (BUG_20260817 F3).
        alfaVC: project.alfaVC_per_K.value,
        dTVC: project.vcTempRise_K.value,
        Nd: project.nDrivers.value,
        Med: project.driverAddedMass_kg.value,
        Isobarik: project.loading.value === 'isobaric' ? 1 : 0,
      },
      SimulatorOptions: {
        VCInd: project.circuitModel.value === 'winisd' ? 0 : 1,
        FlatResponse: project.forceFlatResponse.value ? 1 : 0,
        TLPorts: project.useTransmissionLinePortModel.value ? 1 : 0,
      },
      SignalSource: {
        Rg: project.Rs_ohm.value,
        ...(power_W === null ? {} : {P: power_W}),
      },
    };

    const ventValues = ventSectionValues(box, boxType);
    for (const [section, kv] of Object.entries(ventValues)) values[section] = kv;

    if (boxType === 'box-passive-radiator') {
      const radiator = box.passiveRadiator.radiator;
      const prValues: Record<string, string | number> = {};
      const vas = radiator.spec.Vas_m3.value;
      const qms = radiator.spec.Qms.value;
      const fs = radiator.spec.Fs_hz.value;
      const sd = radiator.spec.Sd_m2.value;
      const xmax = radiator.spec.excursionLimit('Xmax', this.engine.pr).value;
      if (vas != null) prValues.Vas = vas;
      if (qms != null) prValues.Qms = qms;
      if (fs != null) prValues.Fs = fs;
      if (sd != null) prValues.Sd = sd;
      if (xmax != null) prValues.Xmax = xmax;
      prValues.Me = box.passiveRadiator.addedMass_kg.value ?? 0;
      const radiatorComment = radiator.comment.value;
      if (radiatorComment != null) prValues.Comment = radiatorComment;
      values.PassiveRadiator = prValues;
    }

    values.Filters = this.#filtersSectionValues(project.filters.value,  errors);

    const wpr = WinISDProject.build(wdrDriver.toWdrIni(), values);
    return {value: wpr, errors};
  }

  /**
   * WinISD `.wpr` text -> `OpenISDProject`.
   *
   * Never throws for bad input. Builds the driver from the embedded `[Driver]` block via the same
   * chain `wdr-to-openisd-record.test.ts` exercises (`WinISDDriver.fromWdrIni` ->
   * `winISDDriverToOpenISDDeviceJson` -> `conformingRecordToDriver`), then the box from `[Box]`
   * (and, for a passive-radiator box, `[PassiveRadiator]`).
   */
  winIsdProjectToOpenIsdProject(
    text: string
  ): ImportedWinIsdProject {
    const errors: DriverError[] = [];
    const wpr = WinISDProject.fromWprIni(text);

    const wdrDriver = WinISDDriver.fromWdrIni(wpr.driverWdrText());
    const {record, warnings} = winISDDriverToOpenISDDeviceJson(wdrDriver);
    errors.push(...warnings);

    const driverOrErrors = this.driverFromRecord(record, this.engine);
    if (Array.isArray(driverOrErrors)) {
      for (const problem of driverOrErrors) errors.push({level: 'error', field: 'driver', message: problem});
      return {value: null, errors};
    }
    const driver: OpenISDDriver = driverOrErrors;

    const bTypeRaw = wpr.number('Box', 'BType');
    const builder = new ProjectBuilder(driver, this.engine);
    let project: OpenISDProject;
    // `BType` arrives from a file, so it is `number | null` before this point and the switch below
    // cannot be exhaustive over it. Absence is rejected here; the switch then decides over a plain
    // number, where its `default` is the boundary's answer to a code WinISD writes and we do not
    // read yet.
    if (bTypeRaw == null) {
      errors.push({level: 'error', field: 'BType', message: unsupportedBType(bTypeRaw)});
      return {value: null, errors};
    }
    switch (bTypeRaw) {
      case 0: {
        const Vr = wpr.number('Box', 'Vr');
        if (Vr == null) {
          errors.push({level: 'error', field: 'Vr', message: 'Closed box: [Box] Vr is missing or not numeric'});
          return {value: null, errors};
        }
        project = builder.sealed().volume_m3(Vr).build();
        const Qlr = wpr.number('Box', 'Qlr');
        if (Qlr != null) project.box.sealed.losses.Ql.set(Qlr);
        const Qar = wpr.number('Box', 'Qar');
        if (Qar != null) project.box.sealed.losses.Qa.set(Qar);
        break;
      }
      case 1: {
        const Vr = wpr.number('Box', 'Vr');
        const Fr = wpr.number('Box', 'Fr');
        if (Vr == null || Fr == null) {
          errors.push({
            level: 'error', field: 'Vr/Fr',
            message: 'Vented box: [Box] Vr and/or Fr is missing or not numeric',
          });
          return {value: null, errors};
        }
        project = builder.vented().volume_m3(Vr).tuning_goal_hz(Fr).build();
        const Qlr = wpr.number('Box', 'Qlr');
        if (Qlr != null) project.box.vented.losses.Ql.set(Qlr);
        const Qar = wpr.number('Box', 'Qar');
        if (Qar != null) project.box.vented.losses.Qa.set(Qar);
        const Qpr = wpr.number('Box', 'Qpr');
        if (Qpr != null) project.box.vented.losses.Qp.set(Qpr);
        // Diameter must land before the port count: the count write is what triggers the vent's
        // own length to be read next, and that has to see the real area, not the default one.
        importVentGeometry(wpr, 'VentRear', project.box.vented.vent, errors);
        const Num = wpr.number('VentRear', 'Num');
        if (Num != null) project.box.vented.vent.count.set(Num);
        project = this.#withSavedPortLength(project, wpr, VENTED_PORT, Fr, errors);
        break;
      }
      case 2: {
        const Vr = wpr.number('Box', 'Vr');
        const Vf = wpr.number('Box', 'Vf');
        const Ff = wpr.number('Box', 'Ff');
        if (Vr == null || Vf == null || Ff == null) {
          errors.push({
            level: 'error', field: 'Vr/Vf/Ff',
            message: '4th Order Bandpass box: [Box] Vr, Vf and/or Ff is missing or not numeric',
          });
          return {value: null, errors};
        }
        project = builder.bandpass4().rearVolume_m3(Vr).frontVolume_m3(Vf).frontTuning_hz(Ff).build();
        const rearLosses = project.box.bandpass4.chambers.rear.losses;
        const Qlr = wpr.number('Box', 'Qlr');
        if (Qlr != null) rearLosses.Ql.set(Qlr);
        const Qar = wpr.number('Box', 'Qar');
        if (Qar != null) rearLosses.Qa.set(Qar);
        const Qiclfr = wpr.number('Box', 'Qiclfr');
        if (Qiclfr != null) project.box.bandpass4.Qiclfr.set(Qiclfr);
        const frontLosses = project.box.bandpass4.chambers.front.losses;
        const Qlf = wpr.number('Box', 'Qlf');
        if (Qlf != null) frontLosses.Ql.set(Qlf);
        const Qaf = wpr.number('Box', 'Qaf');
        if (Qaf != null) frontLosses.Qa.set(Qaf);
        const Qpf = wpr.number('Box', 'Qpf');
        if (Qpf != null) frontLosses.Qp.set(Qpf);
        // Diameter must land before the port count — see the vented case's own comment.
        importVentGeometry(wpr, 'VentFront', project.box.bandpass4.vents.front, errors);
        const Num = wpr.number('VentFront', 'Num');
        if (Num != null) project.box.bandpass4.vents.front.count.set(Num);
        project = this.#withSavedPortLength(project, wpr, BANDPASS4_FRONT_PORT, Ff, errors);
        break;
      }
      case 4: {
        const Vr = wpr.number('Box', 'Vr');
        const Fr = wpr.number('Box', 'Fr');
        const Npr = wpr.number('Box', 'Npr') ?? 1;
        const vas = wpr.number('PassiveRadiator', 'Vas');
        const qms = wpr.number('PassiveRadiator', 'Qms');
        const fs = wpr.number('PassiveRadiator', 'Fs');
        const sd = wpr.number('PassiveRadiator', 'Sd');
        const xmax = wpr.number('PassiveRadiator', 'Xmax');
        const radiatorComment = wpr.value('PassiveRadiator', 'Comment');
        if (Vr == null || Fr == null) {
          errors.push({
            level: 'error', field: 'Vr/Fr',
            message: 'Passive Radiator box: [Box] Vr and/or Fr is missing or not numeric',
          });
          return {value: null, errors};
        }
        const manual = (v: number): SpecEntryJson => ({state: 'E', value: v});
        // The .wpr states only Vas/Qms/Fs/Sd/Xmax; the project's resolve derives Mms, Cms and Rms.
        const radiatorRecord: RadiatorDeviceJson = {
          brand: {value: 'WinISD import'}, model: {value: 'passive-radiator'},
          manufacturer: {value: 'WinISD import'}, driver_type: {value: ['passive-radiator']},
          uuid: {value: '00000000-0000-4000-8000-000000000002'},
          sku: {value: ''},
          ...(radiatorComment != null ? {comment: {value: radiatorComment}} : {}),
          data_sources: {value: {}},
          specs: {
            'passive-radiator': {
              ...(vas != null ? {Vas_m3: manual(vas)} : {}),
              ...(qms != null ? {Qms: manual(qms)} : {}),
              ...(fs != null ? {Fs_hz: manual(fs)} : {}),
              ...(sd != null ? {Sd_m2: manual(sd)} : {}),
              ...(xmax != null ? {Xmax_m: manual(xmax), Xmax_convention: {state: 'L'}} : {}),
            },
          },
        };
        const radiator = OpenISDPassiveRadiatorStandalone.wrap(radiatorRecord);
        // The builder needs a starting tuning_goal_hz, but the .wpr's real stated input is the
        // radiator's OWN added mass ([PassiveRadiator] Me) — Box.Fr is its readout, computed by
        // WinISD from Me + the radiator's bare-cone Fs/Vas/Vb, and re-deriving Me from Fr through
        // the solved pair's `addedMass_kg` route risks a spurious `target-unreachable` at the exact
        // ceiling (float rounding can put the reconstructed mass a shade below zero even when the
        // true answer is exactly Me = 0). Entering `Me` directly — never negative, no boundary
        // check involved — lets `systemTuning_hz` recompute Fr as the OUTPUT it already is, self-
        // consistently, instead of fighting the pair the other way.
        project = builder.passiveRadiator().volume_m3(Vr).tuning_goal_hz(Fr).radiator(radiator).build();
        // The file's count is written after the build, like the other loaded values.
        project.box.passiveRadiator.count.set(Npr);
        const me = wpr.number('PassiveRadiator', 'Me');
        if (me != null) project.box.passiveRadiator.addedMass_kg.set(me);
        const Qlr = wpr.number('Box', 'Qlr');
        if (Qlr != null) project.box.passiveRadiator.losses.Ql.set(Qlr);
        const Qar = wpr.number('Box', 'Qar');
        if (Qar != null) project.box.passiveRadiator.losses.Qa.set(Qar);
        break;
      }
      case 3: {
        const Vr = wpr.number('Box', 'Vr');
        const Fr = wpr.number('Box', 'Fr');
        const Vf = wpr.number('Box', 'Vf');
        const Ff = wpr.number('Box', 'Ff');
        if (Vr == null || Fr == null || Vf == null || Ff == null) {
          errors.push({
            level: 'error', field: 'Vr/Fr/Vf/Ff',
            message: '6th Order Bandpass box: [Box] Vr, Fr, Vf and/or Ff is missing or not numeric',
          });
          return {value: null, errors};
        }
        project = builder.bandpass6()
          .rearVolume_m3(Vr).rearTuning_hz(Fr).frontVolume_m3(Vf).frontTuning_hz(Ff).build();
        const rearLosses = project.box.bandpass6.chambers.rear.losses;
        const Qlr = wpr.number('Box', 'Qlr'); if (Qlr != null) rearLosses.Ql.set(Qlr);
        const Qar = wpr.number('Box', 'Qar'); if (Qar != null) rearLosses.Qa.set(Qar);
        const Qpr = wpr.number('Box', 'Qpr'); if (Qpr != null) rearLosses.Qp.set(Qpr);
        const Qiclfr = wpr.number('Box', 'Qiclfr'); if (Qiclfr != null) project.box.bandpass6.Qiclfr.set(Qiclfr);
        const frontLosses = project.box.bandpass6.chambers.front.losses;
        const Qlf = wpr.number('Box', 'Qlf'); if (Qlf != null) frontLosses.Ql.set(Qlf);
        const Qaf = wpr.number('Box', 'Qaf'); if (Qaf != null) frontLosses.Qa.set(Qaf);
        const Qpf = wpr.number('Box', 'Qpf'); if (Qpf != null) frontLosses.Qp.set(Qpf);
        // Diameter must land before the port count — see the vented case's own comment.
        importVentGeometry(wpr, 'VentRear', project.box.bandpass6.vents.rear, errors);
        const NumR = wpr.number('VentRear', 'Num'); if (NumR != null) project.box.bandpass6.vents.rear.count.set(NumR);
        importVentGeometry(wpr, 'VentFront', project.box.bandpass6.vents.front, errors);
        const NumF = wpr.number('VentFront', 'Num'); if (NumF != null) project.box.bandpass6.vents.front.count.set(NumF);
        project = this.#withSavedPortLength(project, wpr, BANDPASS6_REAR_PORT, Fr, errors);
        project = this.#withSavedPortLength(project, wpr, BANDPASS6_FRONT_PORT, Ff, errors);
        break;
      }
      case 5: {
        const Vr = wpr.number('Box', 'Vr');
        const Fr = wpr.number('Box', 'Fr');
        const Vf = wpr.number('Box', 'Vf');
        const Ff = wpr.number('Box', 'Ff');
        if (Vr == null || Fr == null || Vf == null || Ff == null) {
          errors.push({
            level: 'error', field: 'Vr/Fr/Vf/Ff',
            message: 'ABC box: [Box] Vr, Fr, Vf and/or Ff is missing or not numeric',
          });
          return {value: null, errors};
        }
        project = builder.abc()
          .rearVolume_m3(Vr).rearTuning_hz(Fr).frontVolume_m3(Vf).frontTuning_hz(Ff).build();
        const rearLosses = project.box.abc.chambers.rear.losses;
        const Qlr = wpr.number('Box', 'Qlr'); if (Qlr != null) rearLosses.Ql.set(Qlr);
        const Qar = wpr.number('Box', 'Qar'); if (Qar != null) rearLosses.Qa.set(Qar);
        const Qpr = wpr.number('Box', 'Qpr'); if (Qpr != null) rearLosses.Qp.set(Qpr);
        const Qiclfr = wpr.number('Box', 'Qiclfr'); if (Qiclfr != null) project.box.abc.Qiclfr.set(Qiclfr);
        const frontLosses = project.box.abc.chambers.front.losses;
        const Qlf = wpr.number('Box', 'Qlf'); if (Qlf != null) frontLosses.Ql.set(Qlf);
        const Qaf = wpr.number('Box', 'Qaf'); if (Qaf != null) frontLosses.Qa.set(Qaf);
        const Qpf = wpr.number('Box', 'Qpf'); if (Qpf != null) frontLosses.Qp.set(Qpf);
        // Diameter must land before the port count — see the vented case's own comment.
        importVentGeometry(wpr, 'VentRear', project.box.abc.vents.rear, errors);
        const NumR = wpr.number('VentRear', 'Num'); if (NumR != null) project.box.abc.vents.rear.count.set(NumR);
        importVentGeometry(wpr, 'VentFront', project.box.abc.vents.front, errors);
        const NumF = wpr.number('VentFront', 'Num'); if (NumF != null) project.box.abc.vents.front.count.set(NumF);
        importVentGeometry(wpr, 'VentIntra', project.box.abc.vents.intra, errors);
        const NumI = wpr.number('VentIntra', 'Num'); if (NumI != null) project.box.abc.vents.intra.count.set(NumI);
        // The intra port has no tuning target to derive a length from (`AbcBox.ts`'s own doc: "Mai
        // ... never from a tuning target, unlike the front/rear") — `len` is read directly here,
        // unlike `VentRear`/`VentFront`'s own length, which `#resolve()`'s active `solveVent` still
        // derives from tuning + volume + area for `vented`/`bandpass4` only (bandpass6/abc's rear/
        // front ports do not run that solve yet — their own circuit never reads `Leff`, so this is
        // display-only until that follow-up wiring lands, same as `RearPort`'s own chart-menu gap).
        const lenIntra = wpr.number('VentIntra', 'len');
        if (lenIntra != null) project.box.abc.vents.intra.length_m.set(lenIntra);
        project = this.#withSavedPortLength(project, wpr, ABC_REAR_PORT, Fr, errors);
        project = this.#withSavedPortLength(project, wpr, ABC_FRONT_PORT, Ff, errors);
        break;
      }
      default: {
        errors.push({level: 'error', field: 'BType', message: unsupportedBType(bTypeRaw)});
        return {value: null, errors};
      }
    }

    const T = wpr.number('Box', 'T');
    const p = wpr.number('Box', 'p');
    const phi = wpr.number('Box', 'phi');
    // The file's own T, p and phi are what the project's air is entered as. phi is a FRACTION in the file.
    if (T != null) project.envTempK.set(T);
    if (p != null) project.envPressurePa.set(p);
    if (phi != null) project.envHumidityPct.set(phi * 100);

    const Rg = wpr.number('SignalSource', 'Rg');
    if (Rg != null) project.Rs_ohm.set(Rg);

    // The settings WinISD simulates with (BUG_20260926_wpr-import-drops-source-resistance-and-simulator-options).
    const Nd = wpr.number('Box', 'Nd');
    if (Nd != null) project.nDrivers.set(Nd);
    const Med = wpr.number('Box', 'Med');
    if (Med != null) project.driverAddedMass_kg.set(Med);
    const Isobarik = wpr.number('Box', 'Isobarik');
    if (Isobarik != null) project.loading.set(Isobarik === 1 ? 'isobaric' : 'standard');
    const alfaVC = wpr.number('Box', 'alfaVC');
    if (alfaVC != null) project.alfaVC_per_K.set(alfaVC);
    const dTVC = wpr.number('Box', 'dTVC');
    if (dTVC != null) project.vcTempRise_K.set(dTVC);
    const VCInd = wpr.number('SimulatorOptions', 'VCInd');
    if (VCInd != null) project.circuitModel.set(VCInd === 1 ? 'gyrator' : 'winisd');
    const FlatResponse = wpr.number('SimulatorOptions', 'FlatResponse');
    if (FlatResponse != null) project.forceFlatResponse.set(FlatResponse === 1);
    const TLPorts = wpr.number('SimulatorOptions', 'TLPorts');
    if (TLPorts != null) project.useTransmissionLinePortModel.set(TLPorts === 1);

    const P = wpr.number('SignalSource', 'P');
    // Preserve the file's stated power even when Re prevents calculations from using it.
    const Re_ohm = project.driver.specs.Re_ohm.value;
    if (P != null) {
      project.loadPowerDrive_W(P);
      if (Re_ohm === null || Re_ohm <= 0) {
        errors.push({level: 'warn', field: 'Signal power', message: `Signal power was ${P} W, but cannot be used because driver Re is ${Re_ohm ?? 'blank'} Ω; the stated power was preserved.`});
      }
    }
    const description = wpr.value('ProjectInfo', 'Description');
    const creator = wpr.value('ProjectInfo', 'Creator');
    const created = wpr.value('ProjectInfo', 'CreateDate');
    const modified = wpr.value('ProjectInfo', 'ModifyDate');
    if (description != null) project.description.set(description);
    if (creator != null) project.creator.set(creator);
    if (created != null) project.created.set(created);
    if (modified != null) project.modified.set(modified);

    project.filters.set(this.#importFilters(wpr,  errors));

    const notes = project.loading.value === 'isobaric'
      ? [`Opened with the pair wired in parallel. Tick "${ToggleField.ADV_WINISDISOBARIK.label}" under Advanced → Enable WinISD bugs to see WinISD's result: 6 dB quieter than one driver at the same voltage, with one driver's impedance.`]
      : [];
    return {value: project, errors, notes};
  }

  /** `[Filters]` values: `Count`, plus `filter<i>type`/`filter<i>params` renumbered sequentially
   *  over the exportable filters — a low/high shelf has no WinISD type, so it is left out (with a
   *  warn) rather than gapping the numbering `WinISDProject`'s own load would then misread. */
  #filtersSectionValues(
    filters: readonly Filter[], errors: DriverError[],
  ): Record<string, string | number> {
    const out: Record<string, string | number> = {};
    let n = 0;
    for (const filter of filters) {
      const w = this.engine.filters.wpr(winisdOrder(filter, errors));
      if (w == null) {
        const label = filter.type === 'lowshelf' ? 'low shelf' : 'high shelf';
        errors.push({level: 'warn', field: 'Filters', message: `${label} not written: WinISD has no shelf filter`});
        continue;
      }
      out[`filter${n}type`] = w.type;
      out[`filter${n}params`] = w.params;
      n++;
    }
    out.Count = n;
    return out;
  }

  /**
   * `[Filters]` entries `0..Count-1` -> `Filter[]`. An entry whose `filter<i>type`/
   * `filter<i>params` keys are BOTH missing loads as WinISD's own default filter — measured
   * (`winisd_research/runs/filter-trunc-1`): WinISD's own save stops writing entries after an
   * Allpass, and on reload each missing entry becomes Lowpass/Butterworth/n=2/fc=50/Q=0.707,
   * enabled. A present-but-malformed params line, an unknown type number, or (low/highpass only)
   * a subtype above 3 is `Engine.filterFromWpr`'s own call (`filters.ts` "`.wpr` `[Filters]`
   * import/export dispatch").
   */
  #importFilters(wpr: WinISDProject, errors: DriverError[]): Filter[] {
    const stated = wpr.number('Filters', 'Count') ?? 0;
    // A count with a fraction states no extra entry: load the whole entries and say so.
    const count = Math.floor(stated);
    if (count !== stated) {
      errors.push({level: 'warn', field: 'Filters', message: `Count ${stated} is not a whole number — only the ${count} complete filter entries were loaded`});
    }
    const filters: Filter[] = [];
    for (let i = 0; i < count; i++) {
      const typeRaw = wpr.value('Filters', `filter${i}type`);
      const paramsRaw = wpr.value('Filters', `filter${i}params`);
      if (typeRaw == null || paramsRaw == null) {
        errors.push({level: 'warn', field: 'Filters', message: `filter ${i} missing — WinISD loads it as its default lowpass`});
        filters.push(this.engine.filters.default('lowpass'));
        continue;
      }
      const {filter, warning} = this.engine.filters.fromWpr(Number(typeRaw), paramsRaw.split(';'));
      if (warning != null) errors.push({level: 'warn', field: 'Filters', message: `filter ${i}: ${warning}`});
      if (filter != null) filters.push(filter);
    }
    return filters;
  }
}

/** `filter` with its order at most WinISD's: above order 10 WinISD's filter calculation overflows
 *  and it shows an error dialog (bugs/archive/BUG_20260927_winisd-wpr-filter-order-12-stops-load.md). A
 *  clamped order is reported as a warning. */
function winisdOrder(filter: Filter, errors: DriverError[]): Filter {
  if ((filter.type !== 'lowpass' && filter.type !== 'highpass' && filter.type !== 'allpass')
      || filter.order <= WINISD_MAX_FILTER_ORDER) return filter;
  errors.push({level: 'warn', field: 'Filters', message:
    `${filter.type} order ${filter.order} written as order ${WINISD_MAX_FILTER_ORDER}: WinISD overflows above order ${WINISD_MAX_FILTER_ORDER}`});
  return {...filter, order: WINISD_MAX_FILTER_ORDER};
}
