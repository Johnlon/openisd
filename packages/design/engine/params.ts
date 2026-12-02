/**
 * Enclosure-parameter precondition — the box-side counterpart to `sweep`'s own driver-side
 * precondition, `missingCircuitFields` (CODE_REVIEW.md §18, ENGINE_HARDENING.md "Residual input
 * guards").
 *
 * `solve()` divides by these values without guarding, once per frequency:
 *   Cab = Vb/(ρc²)  then  cInv(Cab)      circuit.ts — sealed, vented, pr, bandpass4
 *   Cabf = Vf/(ρc²) then  cInv(Cabf)     circuit.ts — bandpass4 front chamber
 *   Map = ρ·Leff/Sp                      circuit.ts — vented + bandpass4 port branch
 *   Cap = prCms·prSd², Map = Mmd/prSd²   circuit.ts — passive radiator
 *
 * A zero or absent value therefore yields `Infinity`/`NaN` at EVERY frequency. The sweep
 * postcondition (`classifyFinite`) does catch that, but it can only say "no usable values"
 * — it cannot know WHICH field caused it. Validating the inputs here names the field, so
 * the message points at the box volume the user actually has to change.
 *
 * Communicated through the `{ values, issues }` result every other node solve now uses (T9) —
 * no throw (.claude/rules/openisd-result-contract.md).
 *
 * This is input validation only: it changes no formula and no computed number.
 */

import type {BoxType, EnclosureParams, SweepParams} from './types.js';
import type {CalculationIssue} from './consistency.js';
import {invalidValue, negativeValue, requiredValue} from './consistency.js';
import {NumberField} from '../fields/field.js';

export type BoxParamsQuantityName = keyof EnclosureParams;
export type BoxParamsIssue = CalculationIssue<BoxParamsQuantityName>;

/** `solveBoxParams`'s one result: the enclosure parameters unchanged (`values`) when every
 *  field the circuit divides by is present, or `null` with `issues` naming what is missing. */
export interface BoxParamsSolveResult {
  readonly values: EnclosureParams | null;
  readonly issues: readonly BoxParamsIssue[];
}

/** One enclosure parameter `solve()` divides by, with the human wording for its message. */
interface RequiredParam {
  /** The `SweepParams` key — also the `DriverError.field`, so the UI can point at the input. */
  readonly field: keyof EnclosureParams;
  /** How the field is named to a human, matching the UI's own label. */
  readonly label: string;
  /** The box the value is typed in, which says it in the unit the person sees. */
  readonly box: NumberField;
}

/** The sentence the person reads for one enclosure parameter that is blank or not above 0: its label, its value as
 *  the box shows it, and what to do. Why the circuit needs it is not part of the sentence. */
export function requiredParamSentence(p: RequiredParam, value: number | undefined): string {
  if (value === undefined) return requiredValue(p.label, 'none').text;
  const shown = `${p.box.toDisplay(value)} ${p.box.unitLabel()}`.trim();
  return invalidValue(value, {label: p.label, shown}).text;
}


/**
 * Which parameters `box`'s circuit actually divides by — the one table `solveBoxParams()`
 * reads. Lives INSIDE the function that
 * builds it, not at module scope: a module-scoped `const` object is shared mutable state
 * however it is declared, because `const` freezes the binding and not the contents
 * (packages/design/AGENTS.md).
 *
 * A TOTAL map over `BoxType` (../AGENTS.md §"A CLOSED SET IS AN ENUM"): giving the
 * circuit a new topology is a compile error here rather than a silent hole in the precondition.
 * `Sp` is required for `bandpass4` as well as `vented` — the bandpass front chamber calls the
 * same `portImpedance()` (circuit.ts), so it divides by `Sp` identically.
 *
 * Why each is needed: Vb and Vf give the chamber compliances (zero makes the impedance infinite at every
 * frequency); Sp gives the port mass; prSd, prCms and prMmd give the radiator branch.
 */
export function requiredParamsFor(box: BoxType): readonly RequiredParam[] {
  const VB: RequiredParam = {field: 'Vb', label: 'Box volume', box: NumberField.BOX_VB_L};
  const VF: RequiredParam = {field: 'Vf', label: 'Front chamber volume', box: NumberField.BOX_VF_L};
  const SP: RequiredParam = {field: 'Sp', label: 'Vent area', box: NumberField.VENT_CROSSAREA_M2};
  const PR_SD: RequiredParam = {field: 'prSd', label: 'Passive radiator piston area', box: NumberField.PR_SD_CM2};
  const PR_CMS: RequiredParam = {field: 'prCms', label: 'Passive radiator compliance', box: NumberField.CMS_M_PER_N};
  const PR_MMD: RequiredParam = {field: 'prMmd', label: 'Passive radiator moving mass', box: NumberField.MMS_KG};

  const REQUIRED_BY_BOX: Record<BoxType, readonly RequiredParam[]> = {
    sealed:                 [VB],
    vented:                 [VB, SP],
    'box-passive-radiator': [VB, PR_SD, PR_CMS, PR_MMD],
    bandpass4:              [VB, VF, SP],
    // `Bandpass6Box`/`AbcBox` never call `port.ts`'s `portImpedance()` (their port masses come
    // from `Fr`/`Ff`, not from `Sp`/`Leff` geometry — `SweepParams.Spr`'s own doc), so unlike
    // `bandpass4`'s front chamber neither needs `Sp` here: only the two chamber volumes are a
    // genuine divide-by-zero (`Cabr = Vb/(ρc²)`, `Cabf = Vf/(ρc²)`, both denominators elsewhere).
    bandpass6:              [VB, VF],
    abc:                    [VB, VF],
  };

  return REQUIRED_BY_BOX[box];
}



/** A sweep setting the circuit cannot run with: the air, the drive level, the counts, the series
 *  resistance, the frequency grid, the losses and tunings the box reads directly. */
export type SweepSettingName =
  | 'rho' | 'c' | 'eg' | 'nDrivers' | 'Rs' | 'fmin' | 'fmax' | 'prNum' | 'prMadd'
  | 'Fb' | 'Fr' | 'Ff' | 'Qlr' | 'Qar' | 'Qpr' | 'Qiclfr' | 'Qlf' | 'Qaf' | 'Qpf' | 'SpIntra' | 'LeffIntra';
export type SweepSettingIssue = CalculationIssue<SweepSettingName>;

/** `solveSweepSettings`'s one result: `values` is the sweep's parameters unchanged when every rule
 *  holds, else `null` with `issues` naming each value broken and what it must be. */
export interface SweepSettingsSolveResult {
  readonly values: SweepParams | null;
  readonly issues: readonly SweepSettingIssue[];
}

/** One sweep setting's rule (`SimulationEngine.solveSweepSettings` checks each): where it applies,
 *  the value it reads, whether that value is usable, and the sentence the person reads. `read`
 *  gives null where the setting is absent: that is a fault only where `required`; elsewhere absent
 *  keeps the engine's own default. */
export interface SweepSettingRule {
  readonly field: SweepSettingName;
  readonly boxes: readonly BoxType[];
  readonly read: (P: SweepParams) => number | null;
  readonly required: boolean;
  readonly usable: (v: number) => boolean;
  /** The one plain sentence for the value: its label, the value as shown, and what to do. `null` is a blank value. */
  readonly text: (v: number | null) => string;
}

/** Every rule `SimulationEngine.solveSweepSettings` checks. Each is a value no design can use: one
 *  that gives NaN or Infinity at every frequency (bugs/BUG_20261118_input-limits-sweep.md). */
export function sweepSettingRules(): readonly SweepSettingRule[] {
  const ALL: readonly BoxType[] = ['sealed', 'vented', 'box-passive-radiator', 'bandpass4', 'bandpass6', 'abc'];
  const TWO_CHAMBER: readonly BoxType[] = ['bandpass4', 'bandpass6', 'abc'];
  const VENTED_REAR: readonly BoxType[] = ['bandpass6', 'abc'];
  const PR: readonly BoxType[] = ['box-passive-radiator'];
  const positive = (v: number) => Number.isFinite(v) && v > 0;
  const atLeast = (min: number) => (v: number) => Number.isFinite(v) && v >= min;
  const given = (v: number | undefined): number | null => v ?? null;
  const fGrid = NumberField.PLOT_FMIN_HZ.limits.min;
  const shownIn = (v: number, field?: NumberField): string => field === undefined ? String(v) : `${field.toDisplay(v)} ${field.unitLabel()}`.trim();
  const mustBeAbove = (label: string, field?: NumberField) => (v: number | null): string =>
    v === null ? requiredValue(label, 'none').text : invalidValue(v, {label, shown: shownIn(v, field)}).text;
  const mustBeAtLeastCount = (label: string, min: number) => (v: number | null): string =>
    v === null ? requiredValue(label, 'none').text : invalidValue(v, {label, shown: String(v), least: String(min)}).text;
  const mustNotBeNegative = (label: string, field: NumberField) => (v: number | null): string =>
    v === null ? requiredValue(label, 'none').text : negativeValue(v, {label, shown: shownIn(v, field)}).text;
  const mustBeAtLeastHz = (field: NumberField, min: number) => (v: number | null): string =>
    v === null ? requiredValue(field.label, 'none').text
      : `${field.label} is ${shownIn(v, field)}. It must be at least ${min} Hz. Change it to ${min} Hz or more.`;
  const loss = (field: SweepSettingName, read: (P: SweepParams) => number | undefined, boxes: readonly BoxType[], label: string): SweepSettingRule => ({
    field, boxes, read: P => given(read(P)), required: false, usable: positive, text: mustBeAbove(label),
  });
  const tuning = (field: SweepSettingName, read: (P: SweepParams) => number | undefined, boxes: readonly BoxType[], label: string, box: NumberField): SweepSettingRule => ({
    field, boxes, read: P => given(read(P)), required: false, usable: positive, text: mustBeAbove(label, box),
  });
  return [
    {field: 'rho', boxes: ALL, read: P => P.air.rho(), required: false, usable: positive,
      text: mustBeAbove(NumberField.ADV_AIRDENSITY_KG_PER_M3.label, NumberField.ADV_AIRDENSITY_KG_PER_M3)},
    {field: 'c', boxes: ALL, read: P => P.air.c(), required: false, usable: positive,
      text: mustBeAbove(NumberField.ADV_SOUNDVELOCITY_M_PER_S.label, NumberField.ADV_SOUNDVELOCITY_M_PER_S)},
    {field: 'eg', boxes: ALL, read: P => P.eg, required: false, usable: positive,
      text: mustBeAbove('Drive voltage', NumberField.SIGNAL_DRIVEV_V)},
    {field: 'nDrivers', boxes: ALL, read: P => given(P.nDrivers), required: false, usable: atLeast(1),
      text: mustBeAtLeastCount(NumberField.DRIVER_NDRIVERS.label, 1)},
    {field: 'Rs', boxes: ALL, read: P => given(P.Rs), required: false, usable: atLeast(0),
      text: mustNotBeNegative(NumberField.SIGNAL_RS_OHM.label, NumberField.SIGNAL_RS_OHM)},
    {field: 'fmin', boxes: ALL, read: P => given(P.fmin), required: false, usable: atLeast(fGrid),
      text: mustBeAtLeastHz(NumberField.PLOT_FMIN_HZ, fGrid)},
    {field: 'fmax', boxes: ALL, read: P => given(P.fmax), required: false, usable: atLeast(fGrid),
      text: mustBeAtLeastHz(NumberField.PLOT_FMAX_HZ, fGrid)},
    {field: 'prNum', boxes: PR, read: P => given(P.prNum), required: false, usable: atLeast(1),
      text: mustBeAtLeastCount(NumberField.PR_NUM.label, 1)},
    {field: 'prMadd', boxes: PR, read: P => given(P.prMadd), required: false, usable: atLeast(0),
      text: mustNotBeNegative(NumberField.PR_MADD_G.label, NumberField.PR_MADD_G)},
    tuning('Fb', P => P.Fb, ['vented'], NumberField.BOX_FB_HZ.label, NumberField.BOX_FB_HZ),
    tuning('Ff', P => P.Ff, TWO_CHAMBER, NumberField.BOX_FFC_HZ.label, NumberField.BOX_FFC_HZ),
    tuning('Fr', P => P.Fr, VENTED_REAR, NumberField.BOX_FRC_HZ.label, NumberField.BOX_FRC_HZ),
    loss('Qlr', P => P.Qlr, TWO_CHAMBER, 'Leakage Ql (rear chamber)'),
    loss('Qar', P => P.Qar, TWO_CHAMBER, 'Absorption Qa (rear chamber)'),
    loss('Qpr', P => P.Qpr, VENTED_REAR, 'Port Qp (rear chamber)'),
    loss('Qiclfr', P => P.Qiclfr, TWO_CHAMBER, 'Interchamber Qicl'),
    loss('Qlf', P => P.Qlf, TWO_CHAMBER, 'Leakage Ql (front chamber)'),
    loss('Qaf', P => P.Qaf, TWO_CHAMBER, 'Absorption Qa (front chamber)'),
    loss('Qpf', P => P.Qpf, TWO_CHAMBER, 'Port Qp (front chamber)'),
    // ABC's intra port has no tuning to solve its mass from: Mai = ρ·LeffIntra/SpIntra (`AbcBox`).
    {field: 'SpIntra', boxes: ['abc'], read: P => given(P.SpIntra), required: true, usable: positive,
      text: mustBeAbove('Intra port cross area')},
    {field: 'LeffIntra', boxes: ['abc'], read: P => given(P.LeffIntra), required: true, usable: positive,
      text: mustBeAbove('Intra port length')},
  ];
}
