/**
 * Usual-range checks on a driver's own entered SI values (D5). The bands live on the fields
 * themselves — `NumberField.plausible` in `packages/design/fields/field.ts` — so a quantity
 * states once what a real driver's measured value looks like. They are typical measured ranges
 * for loudspeaker drivers, ported from the scraper's `SpecField.range_lo`/`range_hi`
 * declarations (`winisd_tools/scrapers/scrapers/lib/record_registries.py`); they are not
 * limits of physics, which the fields' own entry limits (`floor`, `limits`) state.
 *
 * A field with nothing narrower known carries its entry band as its plausible band, so there is
 * no "no check at all" case — a value the input would refuse is not plausible either.
 *
 * `numVC` (Python: 1–4) is excluded — see `NOT_A_RANGED_QUANTITY`. An open gap, not silently
 * dropped.
 */
import {NumberField} from '../fields/field.js';
import {numberEntryProblem} from '../fields/entryRefusal.js';
import {formatSignificant} from '../fields/format.js';
import type {DriverSolverParams} from './solverTypes.js';
import {outsideNormalBand, outOfRange} from './consistency.js';
import type {NormalBandIssue, OutOfRangeIssue} from './consistency.js';

/** Mirrors `solver.ts`'s own (private) `NumericDriverQuantityName`: every driver quantity this
 *  check can bound is a plain numeric `SolverField`. `wiring` is not a quantity; `numVC`
 *  (Python: 1–4) is a `SolverInput` carrying no `.precision`, and every numeric driver quantity
 *  excludes it — an open gap, not silently dropped.
 *
 *  Named here rather than read off the object with `Object.keys`, which answers `string[]`
 *  regardless of what the type declares, and would leave every field an `any`. */
type RangedDriverField = Exclude<keyof DriverSolverParams, 'wiring' | 'numVC'>;

const RANGED_QUANTITIES = [
  'Fs_hz', 'Re_ohm', 'Znom_ohm', 'Le_H', 'fLe_hz', 'KLe_H_sqrtHz', 'Qes', 'Qms', 'Qts', 'Vas_m3',
  'Sd_m2', 'Dd_m', 'BL_Tm', 'Mms_kg', 'Mmd_kg', 'Cms_m_per_N', 'Rms_kg_per_s', 'EBP_hz', 'Xmax_m', 'Vd_m3',
  'Hc_m', 'Hg_m', 'Pe_W', 'no', 'SPLref_dB', 'SPL_dB', 'USPL_dB', 'SPLmax_dB', 'SPLmaxLF_dB',
  'Rme_kg_per_s', 'Mpow_N_per_sqrtW', 'Mcost_kg_per_s', 'gamma_m_per_s2_A', 'Gloss', 'Vcd_m',
  'Depth_m', 'MagDepth_m', 'Magnet_m', 'DVol_m3', 'c_m_per_s', 'roo_kg_per_m3',
  'Re_terminal_ohm', 'BL_terminal_Tm',
] as const satisfies readonly RangedDriverField[];

// Completeness, not merely validity: a quantity missing from the list above fails to compile
// here and the error NAMES it, rather than going silently unchecked.
type _MissingFromRangedQuantities = Exclude<RangedDriverField, typeof RANGED_QUANTITIES[number]>;
type _AssertRangedQuantitiesComplete = _MissingFromRangedQuantities extends never ? true : never;
const _assertRangedQuantitiesComplete: _AssertRangedQuantitiesComplete = true;
void _assertRangedQuantitiesComplete;

/** One `OutOfRangeIssue` per ENTERED numeric field whose value falls outside its field's
 *  plausible band. A not-entered field, a field with no registry member, and a value of exactly
 *  `0` (the .wdr not-present sentinel — never a real physical zero for any of these quantities)
 *  are all skipped, matching the scraper's own `semantic_dq` field-range check. */
export function checkRange(params: DriverSolverParams): readonly OutOfRangeIssue[] {
  const issues: OutOfRangeIssue[] = [];
  for (const name of RANGED_QUANTITIES) {
    const spec = NumberField.BY_KEY.get(name);
    if (!spec) continue;
    const field = params[name];
    const value = field.value;
    if (!field.entered || value == null || value === 0 || name === 'Mmd_kg') continue;
    if (value < spec.plausible.min) {
      issues.push(outOfRange(name, value, spec.plausible.min, spec.plausible.max, 'below'));
    } else if (value > spec.plausible.max) {
      issues.push(outOfRange(name, value, spec.plausible.min, spec.plausible.max, 'above'));
    }
  }
  return issues;
}

/** A generous ceiling of 200 kg/m² allows for the coil and former as well as the cone. */
export function maxMmd(area: number | undefined): number {
  const absoluteMax = NumberField.MMD_KG.plausible.max;
  return area !== undefined && area > 0 ? Math.min(absoluteMax, 200 * area) : absoluteMax;
}

/** A mass too large for the cone area, said in the Mmd box's own unit. A zero or negative Mmd raises nothing here:
 *  the field's own invalid-value check states it, and a second line would only repeat it. */
export function checkMmdRange(mass: number | undefined, area: number | undefined): readonly OutOfRangeIssue[] {
  if (mass === undefined || mass <= 0) return [];
  const max = maxMmd(area);
  if (mass <= max) return [];
  const field = NumberField.MMD_KG;
  const display = (value: number): string => `${field.toDisplay(value)} ${field.unitLabel()}`.trim();
  return [{...outOfRange('Mmd_kg', mass, 0, max, 'above'),
    text: `${field.fullLabel} must be at most ${display(max)}`}];
}

/** A display-unit figure with its unit: 0.0129 kg of Mms_kg as "12.9 g". */
function shown(name: string, valueSI: number): string {
  const spec = NumberField.BY_KEY.get(name);
  if (!spec) return String(valueSI);
  const unit = spec.unitLabel();
  return `${formatSignificant(spec.toDisplay(valueSI))}${unit === '' ? '' : ` ${unit}`}`;
}

/** Mms that is positive but not above the air load on the cone leaves no cone mass, so Mmd cannot be
 *  worked out; at least one of Mms and Sd is wrong. Marks Mms; the figures themselves are left as stated. */
export function checkMmsAirLoad(mms: number | undefined, area: number | undefined, density: number | undefined): readonly OutOfRangeIssue[] {
  if (mms === undefined || area === undefined || density === undefined || !(mms > 0) || !(area > 0) || !(density > 0)) return [];
  const load = (16 / 3) * density * Math.sqrt(area / Math.PI) ** 3;
  if (mms > load) return [];
  return [{
    kind: 'out-of-range', field: 'Mms_kg', value: mms, lo: load, hi: Number.POSITIVE_INFINITY, side: 'below',
    text: `Mms is ${shown('Mms_kg', mms)}, not more than the air load on a cone of Sd ${shown('Sd_m2', area)} (${shown('Mms_kg', load)}), so there is no cone mass left: check Mms and Sd.`,
  }];
}

/**
 * Whether a single RAW value is allowed to win reading selection (D9 tier 1 —
 * `crosscheck.py`'s "impossible reading" exclusion, ported to `domain/selectOrigin.ts` via
 * `Engine.isPhysicallyPlausible`, the only door this check has out of the engine).
 *
 * Unlike `checkRange`, `field` is a plain `string` (a scraper reading names its field by the
 * same wire key `driver.yml` uses, before anything has resolved it into a `DriverSolverParams`),
 * and `0` is NOT special-cased: `checkRange`'s zero-skip is the `.wdr` not-present sentinel on
 * an already-RESOLVED field; a raw scraper reading of literal `0` is exactly the kind of failed
 * extraction this check exists to catch. A name the registry does not know is always plausible.
 */
export function isPhysicallyPlausible(field: string, value: number): boolean {
  if (field === NumberField.BASKET_M.value) {
    const {min, max} = NumberField.BASKET_M.limits;
    return value >= min && value <= max;
  }
  return rangeIssue(field, value) === undefined;
}

/** The out-of-range issue a single RAW reading of `field` raises, with the limit it broke; nothing
 *  when it sits inside the normal band or the registry does not know the name. For the basket,
 *  readings inside the hard band may win selection even when they raise this warning.
 *  This is how a reading the projection drops as
 *  impossible (QO/T018) still reaches the tools as a warning (BUG_20260823 range marks). */
export function rangeIssue(field: string, value: number): OutOfRangeIssue | undefined {
  const spec = NumberField.BY_KEY.get(field);
  if (!spec) return undefined;
  if (value < spec.plausible.min) return outOfRange(field, value, spec.plausible.min, spec.plausible.max, 'below');
  if (value > spec.plausible.max) return outOfRange(field, value, spec.plausible.min, spec.plausible.max, 'above');
  return undefined;
}

/** A What-if value inside its entry limits can still be outside the normal range. */
export function whatIfRangeWarning<Q extends string>(issue: OutOfRangeIssue, target: Q): NormalBandIssue<Q> | OutOfRangeIssue {
  const field = NumberField.BY_KEY.get(target);
  if (field === undefined || numberEntryProblem(field.floor, field.limits, issue.value) !== null) return issue;
  const {min, max} = field.plausible;
  const unit = field.unitLabel();
  const display = (value: number): string => `${field.format(value)}${unit === '' ? '' : ` ${unit}`}`;
  return outsideNormalBand(target, `${field.label} ${display(issue.value)} is outside the normal range (${display(min)} to ${display(max)}).`);
}

/** Basket dimensions get a live warning independent of the driver solve. A value outside the
 *  entry limits gets none: its entry error says what is wrong, as for every other numeric field,
 *  and a caution on the same box would take that error's place in the problem bar. */
export function basketRangeWarning(value: number): NormalBandIssue<string> | null {
  const field = NumberField.BASKET_M;
  if (numberEntryProblem(field.floor, field.limits, value) !== null) return null;
  if (rangeIssue(field.value, value) === undefined) return null;
  const {min, max} = field.plausible;
  const unit = field.unitLabel();
  return outsideNormalBand(field.value,
    `Basket diameter ${field.format(value)} ${unit} is outside the normal range (${field.format(min)} to ${field.format(max)} ${unit}).`);
}
