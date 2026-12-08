import {NumberField} from './field.js';
import {numberEntryProblem} from './entryRefusal.js';

/** The application's environment defaults — Options → Environment, or the reference
 *  constants when nothing has been configured. */
export interface EnvDefaults {
  readonly tempK: number;
  readonly humidityPct: number;
  readonly pressurePa: number;
}

/**
 * The plausibility band a vented design is judged against. NOT physics and NOT a constant of
 * the engine: an application setting the user owns and edits (the Settings tab), which is why
 * every call states it. `DEFAULT_VENTED_DESIGN_LIMITS` is only where that setting starts.
 */
export interface VentedDesignLimits {
  readonly minVb_m3: number;
  readonly maxVb_m3: number;
  readonly minFb_hz: number;
  readonly maxFb_hz: number;
}

/** The pair of limit boxes a problem is about. */
export type VentedLimitPair = 'volume' | 'tuning';

export interface VentedLimitsFault {
  readonly text: string;
  readonly pair: VentedLimitPair;
}

/** The first problem with the limits, and the pair of boxes it is about; null when they are usable. */
export function ventedLimitsFault(limits: VentedDesignLimits): VentedLimitsFault | null {
  if (!(limits.minVb_m3 > 0 && limits.maxVb_m3 > 0)) return {text: 'Both volume limits must be greater than zero.', pair: 'volume'};
  if (!(limits.minFb_hz > 0 && limits.maxFb_hz > 0)) return {text: 'Both tuning limits must be greater than zero.', pair: 'tuning'};
  if (limits.minVb_m3 >= limits.maxVb_m3) return {text: 'Minimum volume must be below maximum volume.', pair: 'volume'};
  if (limits.minFb_hz >= limits.maxFb_hz) return {text: 'Minimum tuning must be below maximum tuning.', pair: 'tuning'};
  return null;
}

export function ventedLimitsProblem(limits: VentedDesignLimits): string | null {
  return ventedLimitsFault(limits)?.text ?? null;
}

/** Keep the user's settings for display and persistence. Use the factory air when its inputs are unusable. */
export function workingEnvDefaults(defaults: EnvDefaults, fallback: EnvDefaults): EnvDefaults {
  const within = (value: number, field: NumberField) => numberEntryProblem(field.floor, field.limits, value) === null;
  return within(defaults.tempK, NumberField.ADV_TEMP_K)
    && within(defaults.humidityPct, NumberField.ADV_HUMIDITY_PCT)
    && within(defaults.pressurePa, NumberField.ADV_PRESSURE_KPA)
    ? defaults : fallback;
}
