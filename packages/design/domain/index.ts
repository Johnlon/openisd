// This package's PUBLIC surface. The raw record shapes (`OpenISDDeviceJson`, `OpenISDBoxJson`,
// `OpenISDProjectJson`) are absent from THIS FILE'S exports — `openisdSchema.ts` exports
// them so files inside `packages/design/domain/` can share them, but this barrel never
// re-exports any of them, so no consumer outside `domain/` can name them
// (`packages/design/AGENTS.md` "INTERNAL JSON RECORD TYPES — NEVER RE-EXPORTED FROM
// domain/index.ts").

export type { Readable, Entered, Calculated, Precise, Writable, Clearable, Calculatable, Unsolvable, SimpleField, ProvenanceLetter } from './cell.js';
// The two ambient system facts a fresh project needs (a new identity, the current time) —
// injected the same way `Engine` already is, so a test substitutes ONE fake instead of
// monkey-patching `crypto.randomUUID`/`Date`. `realAppContext` is the production default every
// `AppServices`-accepting method already falls back to; most callers never need to name it.
export type { AppServices } from './appContext.js';
export type { FieldPath } from './schemaRepair.js';
export { realAppContext } from './appContext.js';
export { newUuid } from './newUuid.js';
export type { VentShape, Vent } from './vent.js';
// A VALUE export, not a type-only one: `VoiceCoilWiring.Series` must be usable at runtime, which
// is the whole point of it being an enum rather than a bare string literal.
export { VoiceCoilWiring } from './voiceCoilWiring.js';
export type {
  SealedLosses,
  VentedLosses,
  CoupledSealedLosses,
  CoupledVentedLosses,
} from './losses.js';
export { boxLossInput } from './box/boxLossInput.js';
export type { Box, BoxLossGroup, LossChamber, TuningField, VentPort } from './box/box.js';
export type { SealedBox } from './box/sealedBox.js';
export type { VentedBox } from './box/ventedBox.js';
export type { Bandpass4Box } from './box/bandpass4Box.js';
export type { Bandpass6Box } from './box/bandpass6Box.js';
export { startingChambersOf, takesChamberTunings } from './box/startingChambers.js';
export { WizardPlan, WizardStep } from './wizard/wizardPlan.js';
export type { StartingChambers } from './box/startingChambers.js';
export type { AbcBox } from './box/abcBox.js';
export type { PassiveRadiatorBox } from './box/passiveRadiatorBox.js';
export type { OpenIsdPassiveRadiatorSpec } from './passiveRadiator/openIsdPassiveRadiatorSpec.js';
export type { CoupledVentedChamber, VentedChamber } from './box/ventedChamber.js';
export type { FrequencyGrid } from './box/frequencyGrid.js';
export type { SweepJob, SweepJobParams, SweepPlan } from './project/projectSweep.js';
export { runMaxCurvesJob, runSweepJob } from './project/projectSweep.js';
export type { ErrorSwitchState, ErrorSwitchStates } from './project/errorSwitches.js';
export {
    ExcursionLimit_mm, F3Limit_hz, Limit, LimitKind, LimitState, TuneLimits, TuneStates, VentDiameterLimit_cm,
    VentLengthLimit_cm, VentSpeedLimit_m_per_s, VolumeLimit_L, limitState, parseLimit,
} from './project/tuneLimits.js';
export type { LimitDirection, LimitParse, LimitStateCases, TuneReading } from './project/tuneLimits.js';
export { tuneViewOf } from './project/tuneView.js';
export type { TuneAvailable, TuneCurve, TunePoint, TuneUnavailable, TuneView } from './project/tuneView.js';
export { CompatSwitch } from './project/compatSwitch.js';
export { driverSpecOfSlot, readSheetSlot, ventOfSlot, writeSheetSlot } from './project/sheetSlots.js';
export { withMovedChamberQicl } from './project/movedChamberQicl.js';
export { buildProjectsArchive, parseProjectsArchive, type ArchiveParseResult } from './project/projectsArchive.js';
export type { CompatSwitchKind } from './project/compatSwitch.js';
// We export these strictly as types to ensure encapsulation. Consumers can annotate variables with these types, but must construct them via factory functions instead of calling the class constructors directly.
export { OpenISDDriver, OpenISDDriverStandalone } from './driver/openISDDriver.js';
export { driverInfoRows } from './driver/driverInfoRows.js';
export type { DriverInfoRow } from './driver/driverInfoRows.js';
export { EXCURSION_TYPES, LEGACY_EXCURSION_NOTE, excursionType, excursionTypeForDisplay, excursionTypeNote, excursionTypeShown } from './excursionConventionDisplay.js';
export type { ExcursionFigure } from './excursionConventionDisplay.js';
export type { ExcursionConvention, ExcursionConventionEntryJson } from './openisdSchema.js';
export type { SealedBoxLosses } from './driver/openISDDriver.js';
export type { DqReason } from './driver/openISDDriver.js';

// Also NOT exported (consumers cannot construct these directly):
//   `DualWriteFieldImpl` — use the capability atoms (`Readable & Entered & …`) / `SimpleField`.
//   `OpenISDBox` class — use `Box` interface.
//   `OpenISDPassiveRadiator` — requires private JSON to build.
//   `OpenISDDriverEmbedded`/`OpenISDDriverStandalone` — use `OpenISDDriver` base.
/** The ONE value this package exports: the way a project comes into existence. Everything else
 *  is a type, so a client can annotate but never construct — see the note above.
 *
 *  `driverFromConformingRecord` and `passiveRadiatorFromConformingRecord` are the seams an
 *  untrusted record crosses — one each, because a driver and a radiator are separate concepts
 *  requiring different spec sections. Each answers with a live component or with everything
 *  wrong with the record, so a picker can show why a row is unselectable. `newProject` then takes that already-validated driver — never a raw record —
 *  and choosing a box type hands back a builder specialised to it, so an invalid project cannot
 *  be expressed. */


// `OpenISDProject` IS the project a consumer holds: one class wrapping the record and holding
// both the saved and the edited state. As a TYPE only, like every other class here — the
// constructor is private, and `ProjectBuilder` is the way one comes into existence.
//
// `projectJson` is NOT exported: it takes and returns package-private record types.
export { OpenISDProject } from './project/openISDProject.js';
export type { OpenedProject } from './project/openISDProject.js';
export {compareProblemSeverity, dqProblemSeverity, driverFigureErrors, PROBLEM_SEVERITY_ORDER} from './project/projectProblems.js';
export type {ProblemSeverity, ProjectProblem, ProjectProblemArea, ProjectProblemDestination} from './project/projectProblems.js';
export { withoutDerivedMarks } from './derivedMarks.js';
export { compactedStoredText } from './project/projectSerialization.js';
export { ProjectBuilder } from './openisdTransforms.js';
export { ProjectSummary, type SummaryVolume } from './project/projectSummary.js';
export { defaultProjectName } from './project/defaultProjectName.js';
export type { BoxProjectBuilder } from './openisdTransforms.js';
export { DriverRecordConverter } from './driverRecordConverter.js';
export { WinIsdProjectConverter } from './winIsdProjectConverter.js';
export { OpenISDPassiveRadiatorStandalone } from './passiveRadiator/openISDPassiveRadiatorStandalone.js';
// The engine, named here as well as at its own door (`@openisd/design/engine`): the domain
// takes an `Engine` as the collaborator that does the physics, so a consumer assembling a project
// that RUNS the engine reaches for ONE import specifier (`@openisd/design`) instead of crossing
// into a second one. The engine's other symbols keep their dedicated door; only the aggregate
// type and its factory appear on both.
export type { Engine } from '../engine/index.js';
export { createEngine } from '../engine/index.js';

export type { DiscardChallenge } from './project/discardChallenge.js';
export type { DriverSpecFieldName, NumericDriverSpecFieldName } from './driver/driverSpecFieldName.js';
export {
  OVERLAY_MIN_DISPLAY_MS,
  OVERLAY_HIDDEN_THRESHOLD_MS,
  isOverlayDueToShow,
  mayOverlayHide,
  overlayRemainingDisplayMs,
} from './loadingOverlay.js';

export {DesignSearch, defaultBrief, rankDesigns, shortlist} from './guidedSearch.js';
export type {DesignBrief, DesignCandidate, DesignAssessment, SearchSource, Objective} from './guidedSearch.js';
