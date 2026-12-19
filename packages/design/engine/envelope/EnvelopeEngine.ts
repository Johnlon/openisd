/**
 * The envelope area of the engine: what a swept design can do before something reaches its limit.
 * The drive electrics at a frequency, the drive scale that reaches a limit, levels and margins in dB,
 * and the lower −3 dB crossing against a stated reference frequency.
 */
import {standardizedOneWayExcursion} from '../excursionConvention.js';

/** A limit on an amplitude scales with drive; a limit on a power scales with drive squared. */
export type LimitScaling = 'amplitude' | 'power';

export interface DrivePoint {
  /** Drive before the filters, V RMS, across all outputs together. */
  readonly drive_Vrms: number;
  readonly filterGain_dB: number;
  readonly impedance_ohm: number;
  readonly phase_deg: number;
  /** Amplifier outputs sharing the voltage, one per voice coil. */
  readonly outputs: number;
  /** Drivers the total current divides between (1 when in series). */
  readonly currentPaths: number;
  /** DC resistance of one driver at operating temperature, or `null` when unknown. */
  readonly hotRe_ohm: number | null;
}

export interface DriveElectrics {
  readonly voltage_Vrms: number;
  readonly current_Arms: number;
  readonly terminalPower_W: number;
  readonly coilHeatPerDriver_W: number | null;
}

/** How hard one sweep value presses on its limit. */
export interface LimitLoad {
  /** The size of the value, whatever its sign. */
  readonly load: number;
  /** The factor on the drive that takes it to the maximum, or `null` when the value is zero and no drive reaches it. */
  readonly gain: number | null;
}

export interface EnvelopeEngine {
  /** Voltage, current, power and coil heat at one frequency. */
  electrics(point: DrivePoint): DriveElectrics;
  /** A sweep value against its maximum: its size and the drive scale that reaches the maximum. */
  againstLimit(scaling: LimitScaling, value: number, maximum: number): LimitLoad;
  /** `value` with the drive scaled by `gain`. */
  atGain(scaling: LimitScaling, value: number, gain: number): number;
  /** What is left under `maximum`. */
  headroom(maximum: number, value: number): number;
  /** The level with the drive scaled by `gain`, or `null` when there is no positive gain. */
  levelAtGain_dB(spl_dB: number, gain: number | null): number | null;
  /** How far `available` drive is above `requested`, dB. */
  margin_dB(available: number, requested: number): number;
  /** How far `achieved` falls short of `target`, dB; 0 when it meets it. */
  shortfall_dB(target_dB: number, achieved_dB: number): number;
  /** True when `value` is above `limit` by more than rounding (1 part in a million). */
  exceedsDrive(value: number, limit: number): boolean;
  /** True when a filter boost is above the headroom by more than 0.000001 dB. */
  exceedsHeadroom(boost_dB: number, headroom_dB: number): boolean;
  /** The largest boost of the filter chain over the given points, never below 0 dB. */
  peakBoost_dB(gains_dB: readonly number[]): number;
  /** The geometric mean of a band, the default reference frequency for −3 dB. */
  referenceFrequency_hz(low_hz: number, high_hz: number): number;
  /** A sweep value at `f`, interpolated on a log-frequency axis; the end value outside the sweep. */
  valueAt(fs: readonly number[], values: readonly number[], f: number): number;
  /** The highest frequency at or below `reference_hz` where the level crosses 3 dB under `reference_dB`, or `null`. */
  lowerCrossing_hz(fs: readonly number[], spl_dB: readonly number[], reference_dB: number, reference_hz: number): number | null;
  /** The index of the sweep frequency nearest to `f`. */
  nearestIndex(fs: readonly number[], f: number): number;
  /** A length in metres as millimetres. */
  millimetres(length_m: number): number;
  /** The one-way figure of a printed excursion whose convention is stated; `null` when it is not. */
  statedOneWayExcursion(printed: number, convention: string | null | undefined): number | null;
}

export class EnvelopeEngineImpl implements EnvelopeEngine {
  electrics(p: DrivePoint): DriveElectrics {
    const totalVoltage = p.drive_Vrms * 10 ** (p.filterGain_dB / 20);
    const totalCurrent = totalVoltage / p.impedance_ohm;
    const voltage_Vrms = totalVoltage / p.outputs;
    const current_Arms = totalCurrent;
    const terminalPower_W = voltage_Vrms * current_Arms * Math.cos(p.phase_deg * Math.PI / 180);
    const driverCurrent = totalCurrent / p.currentPaths;
    return {voltage_Vrms, current_Arms, terminalPower_W,
      coilHeatPerDriver_W: p.hotRe_ohm === null ? null : driverCurrent ** 2 * p.hotRe_ohm};
  }

  againstLimit(scaling: LimitScaling, value: number, maximum: number): LimitLoad {
    const load = Math.abs(value);
    if (load === 0) return {load, gain: null};
    return {load, gain: scaling === 'power' ? Math.sqrt(maximum / load) : maximum / load};
  }

  atGain(scaling: LimitScaling, value: number, gain: number): number {
    return value * gain ** (scaling === 'power' ? 2 : 1);
  }

  headroom(maximum: number, value: number): number {
    return maximum - value;
  }

  levelAtGain_dB(spl_dB: number, gain: number | null): number | null {
    return gain !== null && gain > 0 ? spl_dB + 20 * Math.log10(gain) : null;
  }

  margin_dB(available: number, requested: number): number {
    return 20 * Math.log10(available / requested);
  }

  shortfall_dB(target_dB: number, achieved_dB: number): number {
    return Math.max(0, target_dB - achieved_dB);
  }

  exceedsDrive(value: number, limit: number): boolean {
    return value > limit * (1 + 1e-6);
  }

  exceedsHeadroom(boost_dB: number, headroom_dB: number): boolean {
    return boost_dB > headroom_dB + 1e-6;
  }

  peakBoost_dB(gains_dB: readonly number[]): number {
    return Math.max(...gains_dB, 0);
  }

  referenceFrequency_hz(low_hz: number, high_hz: number): number {
    return Math.sqrt(low_hz * high_hz);
  }

  valueAt(fs: readonly number[], values: readonly number[], f: number): number {
    const i = fs.findIndex(value => value >= f);
    if (i <= 0) return values[i === -1 ? values.length - 1 : 0];
    const fraction = Math.log(f / fs[i - 1]) / Math.log(fs[i] / fs[i - 1]);
    return values[i - 1] + fraction * (values[i] - values[i - 1]);
  }

  lowerCrossing_hz(fs: readonly number[], spl_dB: readonly number[], reference_dB: number, reference_hz: number): number | null {
    const threshold = reference_dB - 3;
    for (let i = fs.length - 2; i >= 0; i--) {
      if (fs[i + 1] > reference_hz || spl_dB[i] >= threshold || spl_dB[i + 1] < threshold) continue;
      return fs[i] * (fs[i + 1] / fs[i]) ** ((threshold - spl_dB[i]) / (spl_dB[i + 1] - spl_dB[i]));
    }
    return null;
  }

  nearestIndex(fs: readonly number[], f: number): number {
    return fs.reduce((best, value, i) => Math.abs(value - f) < Math.abs(fs[best] - f) ? i : best, 0);
  }

  millimetres(length_m: number): number {
    return length_m * 1000;
  }

  statedOneWayExcursion(printed: number, convention: string | null | undefined): number | null {
    if (convention !== 'one-way' && convention !== 'peak-to-peak') return null;
    return standardizedOneWayExcursion(printed, {state: 'E', value: convention}).value;
  }
}
