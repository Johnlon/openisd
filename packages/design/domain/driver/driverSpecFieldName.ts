import type { DriverSpecsSection } from '../openisdSchema.js';

/** The names of a driver's spec fields — the schema's own keys. */
export type DriverSpecFieldName = Exclude<keyof DriverSpecsSection, 'Xmax_convention' | 'Xlim_convention'>;

/** The numeric spec names. `VCCon` is a wiring name, never a number, and has its own dropdown —
 *  excluding it by TYPE is what makes `OpenISDDriver.specField` total, with no null to check
 *  for (BUG_20260927_ui-fakes-driver-cells.md). */
export type NumericDriverSpecFieldName = Exclude<DriverSpecFieldName, 'VCCon'>;

/** Every `DriverSpecFieldName`, exactly once, as a value a caller can iterate — `Object.keys`
 *  answers `string[]` regardless of what an object's type declares, so the list is stated where
 *  the compiler can check it. */
export const DRIVER_SPEC_FIELD_NAMES = [
    'VCCon', 'Fs_hz', 'Re_ohm', 'Le_H', 'fLe_hz', 'KLe_H_sqrtHz', 'Znom_ohm', 'Qts', 'Qes',
    'Qms', 'Vas_m3', 'Sd_m2', 'BL_Tm', 'Mms_kg', 'Mmd_kg', 'Cms_m_per_N', 'Rms_kg_per_s', 'Xmax_m',
    'Xlim_m', 'SPL_dB', 'Pe_W', 'Dd_m', 'EBP_hz', 'numVC', 'Vd_m3', 'no', 'SPLmax_dB',
    'SPLmaxLF_dB', 'USPL_dB', 'alfaVC_per_K', 'Rt_K_per_W', 'Ct_J_per_K', 'gamma_m_per_s2_A',
    'Rme_kg_per_s', 'Mpow_N_per_sqrtW', 'Mcost_kg_per_s', 'Gloss', 'c_m_per_s', 'roo_kg_per_m3',
    'Vcd_m', 'Hg_m', 'Hc_m', 'freq_low_hz', 'freq_high_hz', 'power_peak_W', 'weight_kg',
    'Thick_m', 'Depth_m', 'MagDepth_m', 'Magnet_m', 'Basket_m', 'Outer_m', 'OuterX_m',
    'OuterY_m', 'DVol_m3',
] as const satisfies readonly DriverSpecFieldName[];
// Completeness, not merely validity: a `DriverSpecFieldName` missing above fails to compile
// here and the error NAMES it.
type _MissingFromSpecFieldNames = Exclude<DriverSpecFieldName, typeof DRIVER_SPEC_FIELD_NAMES[number]>;
type _AssertSpecFieldNamesComplete = _MissingFromSpecFieldNames extends never ? true : never;
const _assertSpecFieldNamesComplete: _AssertSpecFieldNamesComplete = true;
void _assertSpecFieldNamesComplete;
