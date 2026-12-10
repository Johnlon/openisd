/**
 * The Options dialog's application settings — not a project's.
 *
 * Environment: the temperature/humidity/pressure a project reads for any of the three it has
 * not entered. Vented design limits: the band a designed vented box is judged plausible
 * against. WinISD does not clamp its alignment polynomials, OpenISD
 * matches it bit-exact, and an out-of-band answer is marked rather than changed (keep parity and use dq). Not editable here: the non-physical
 * judgement (zero, negative, non-finite), which is absolute and has no band to set.
 *
 * Everything is a draft until `apply()` — the dialog's OK. The user sees litres and hertz; the
 * repo stores m³ and hertz. This hook is that boundary.
 */
import {computed, type ComputedRef, ref, type Ref} from 'vue';
import type {AirValues, ChartId, EnvDefaults, EnvironmentEngine, ExcursionDefault, VentedDesignLimits} from '@openisd/design/engine';
import {NumberField, ventedLimitsFault, workingEnvDefaults} from '@openisd/design/fields';
import {CHART_COLOR_ROWS, chartColorDefault, type ChartColorKey, type ChartColorRow} from '@openisd/design/chart';
import {DEFAULT_ENV_DEFAULTS, DEFAULT_VENTED_DESIGN_LIMITS} from '@openisd/design/engine';
import {useApp} from '../logic/app.js';

/** The settings seam this dialog edits through — `appState`'s by default, a substitute in a test. */
export interface OptionsModalDeps {
  ventedLimits(): VentedDesignLimits;
  setVentedLimits(limits: VentedDesignLimits): void;
  envDefaults(): EnvDefaults;
  setEnvDefaults(defaults: EnvDefaults): void;
  defaultExcursionConvention(): ExcursionDefault;
  setDefaultExcursionConvention(value: ExcursionDefault): void;
  differenceCuesShown(): boolean;
  setDifferenceCuesShown(shown: boolean): void;
  /** The air readout's calculator — the environment area, not the whole engine. */
  environment: EnvironmentEngine;
}

/** One row of the Plot Window "Limits" table: a chart and WinISD's default Y range for it. */
export interface LimitRow {
  readonly tab: ChartId;
  readonly label: string;
  readonly start: number;
  readonly end: number;
  /** The field that bounds, steps and names the unit of this chart's axis start and end. */
  readonly field: NumberField;
}

/**
 * WinISD's per-chart Start/End/Unit table, in WinISD's order. `start`/`end` are shown as the
 * row's placeholder until the user sets an override; an untouched row keeps auto-scaling —
 * no default is ever written to `presentationState.yRanges`.
 *
 * `tab` is a `ChartId`, not a string: the row was keyed `'TFmag'` while the chart is
 * `'TFMag'`, so the override landed under a key no chart read, so the Y axis limits of the TFM chart
 * did nothing. WinISD's "EQ
 * transfer func mag" is OpenISD's filter-magnitude chart, `FltMag`.
 */
export const LIMIT_ROWS: readonly LimitRow[] = [
  { tab: 'TFMag',     label: 'Transfer func. magn.',  start: -30,  end: 6,    field: NumberField.PLOT_Y_DB },
  { tab: 'FltMag',    label: 'EQ transfer func mag',  start: -40,  end: 20,   field: NumberField.PLOT_Y_DB },
  { tab: 'Phase',     label: 'Transfer func. phase',  start: -180, end: 180,  field: NumberField.PLOT_Y_DEG },
  { tab: 'SPL',       label: 'SPL',                   start: 40,   end: 115,  field: NumberField.PLOT_Y_DB },
  { tab: 'Excursion', label: 'Cone excursion',        start: 0.0,  end: 30.0, field: NumberField.PLOT_Y_MM },
  { tab: 'Zmag',      label: 'Impedance',             start: 0,    end: 150,  field: NumberField.PLOT_Y_OHM },
  { tab: 'Zph',       label: 'Impedance phase',       start: -90,  end: 90,   field: NumberField.PLOT_Y_DEG },
  { tab: 'GD',        label: 'Group delay',           start: 0,    end: 40,   field: NumberField.PLOT_Y_MS },
  { tab: 'MaxPwr',    label: 'Maximum power',         start: 0,    end: 500,  field: NumberField.PLOT_Y_W },
  { tab: 'RearPort',  label: 'Rear port - Air velocity',  start: 0.00, end: 40.00, field: NumberField.PLOT_Y_MPS },
  { tab: 'FrontPort', label: 'Front port - Air velocity', start: 0.00, end: 40.00, field: NumberField.PLOT_Y_MPS },
];

export interface OptionsModalAPI {
  /** The chart colour rows of Plot Window, the same list on both skins. */
  readonly colorRows: readonly ChartColorRow[];
  /** The colour a row shows when the user has chosen none. */
  colorDefault(key: ChartColorKey): string;
  /** The band being edited, in the units on screen. Editing these writes nothing. */
  readonly minVolume_m3: Ref<number>;
  readonly maxVolume_m3: Ref<number>;
  readonly minTuning_hz: Ref<number>;
  readonly maxTuning_hz: Ref<number>;
  /** The environment being edited. Editing these writes nothing. */
  readonly tempK: Ref<number>;
  readonly humidityPct: Ref<number>;
  readonly pressurePa: Ref<number>;
  /** "Show WinISD difference markers (≠W)" being edited. Editing it writes nothing. */
  readonly differenceCuesShown: Ref<boolean>;
  readonly defaultExcursionConvention: Ref<ExcursionDefault>;
  /** The Plot Window frequency-range draft (Start/End, Hz) and its setter — validated by
   *  the same OK that applies the settings. */
  readonly freqRangeDraft: Ref<{fmin: number | string; fmax: number | string}>;
  setFreqRange(fmin: number | string, fmax: number | string): void;
  /** Guidance for the stated vented-design band. */
  readonly error: ComputedRef<string | null>;
  /** The limits sentence for a box of this pair, or nothing: only the boxes the sentence is about carry it. */
  limitMarks(pair: 'volume' | 'tuning'): readonly string[];
  /** Guidance for the stated frequency range. */
  readonly freqError: ComputedRef<string | null>;
  readonly canApply: ComputedRef<boolean>;
  /** Whether the edited band is the factory one — what greys out its reset. */
  readonly limitsAreFactory: ComputedRef<boolean>;
  /** Whether the edited environment is the factory one — what greys out its reset. */
  readonly envIsFactory: ComputedRef<boolean>;
  /** Sound velocity and air density of the edited environment, physical model. */
  readonly defaultAir: ComputedRef<AirValues>;
  /** Put the factory band in the draft. Writes nothing. */
  resetLimits(): void;
  /** Put the factory environment in the draft. Writes nothing. */
  resetEnv(): void;
  /** Put the factory "shown" in the markers draft. Writes nothing. */
  resetDifferenceCues(): void;
  /** Write the draft and recall every open project. */
  apply(): void;
}


function isFiniteNumber(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

function defaultSettings(): OptionsModalDeps {
  const {appState} = useApp();
  return {
    ventedLimits: appState.ventedLimits,
    setVentedLimits: appState.setVentedLimits,
    envDefaults: appState.envDefaults,
    setEnvDefaults: appState.setEnvDefaults,
    differenceCuesShown: appState.differenceCuesShown,
    defaultExcursionConvention: appState.defaultExcursionConvention,
    setDefaultExcursionConvention: appState.setDefaultExcursionConvention,
    setDifferenceCuesShown: appState.setDifferenceCuesShown,
    environment: appState.engine.environment,
  };
}

export function useOptionsModal(deps?: OptionsModalDeps): OptionsModalAPI {
  const settings: OptionsModalDeps = deps ?? defaultSettings();

  const defaultExcursionConvention = ref(settings.defaultExcursionConvention());
  const band = settings.ventedLimits();
  const minVolume_m3 = ref(band.minVb_m3);
  const maxVolume_m3 = ref(band.maxVb_m3);
  const minTuning_hz = ref(band.minFb_hz);
  const maxTuning_hz = ref(band.maxFb_hz);

  const env = settings.envDefaults();
  const tempK = ref(env.tempK);
  const humidityPct = ref(env.humidityPct);
  const pressurePa = ref(env.pressurePa);

  const differenceCuesShown = ref(settings.differenceCuesShown());

  /** The Plot Window frequency-range draft. Lives here rather than in the .vue so its
   *  validation gates the same OK that applies the settings. */
  const freqRangeDraft = ref<{fmin: number | string; fmax: number | string}>({
    fmin: 10, fmax: 20000,
  });
  function setFreqRange(fmin: number | string, fmax: number | string): void {
    freqRangeDraft.value = {fmin, fmax};
  }

  /** The edited values as the band they would become — not yet checked. */
  const editedBand = computed<VentedDesignLimits>(() => ({
    minVb_m3: minVolume_m3.value,
    maxVb_m3: maxVolume_m3.value,
    minFb_hz: minTuning_hz.value,
    maxFb_hz: maxTuning_hz.value,
  }));

  const editedEnv = computed<EnvDefaults>(() => ({
    tempK: tempK.value,
    humidityPct: humidityPct.value,
    pressurePa: pressurePa.value,
  }));

  const fault = computed(() => ventedLimitsFault(editedBand.value));
  const error = computed(() => fault.value?.text ?? null);
  /** The sentence to mark on a box of the given pair: only the boxes the sentence is about carry it. */
  const limitMarks = (pair: 'volume' | 'tuning'): readonly string[] => fault.value?.pair === pair ? [fault.value.text] : [];
  const freqError = computed<string | null>(() => {
    const lo = freqRangeDraft.value.fmin, hi = freqRangeDraft.value.fmax;
    if (!isFiniteNumber(lo) || !isFiniteNumber(hi)) {
      return 'Frequency range needs both a start and an end.';
    }
    const band = NumberField.PLOT_FREQ_AXIS_HZ;
    if (lo < band.min || hi > band.max) return `The charts need a range inside ${band.min}–${band.max} ${NumberField.PLOT_FMIN_HZ.unitLabel()}.`;
    if (lo >= hi) {
      return 'Frequency range start must be below its end.';
    }
    return null;
  });

  const canApply = computed(() => isFiniteNumber(freqRangeDraft.value.fmin) && isFiniteNumber(freqRangeDraft.value.fmax));

  const limitsAreFactory = computed(() => {
    const b = editedBand.value;
    return b.minVb_m3 === DEFAULT_VENTED_DESIGN_LIMITS.minVb_m3
      && b.maxVb_m3 === DEFAULT_VENTED_DESIGN_LIMITS.maxVb_m3
      && b.minFb_hz === DEFAULT_VENTED_DESIGN_LIMITS.minFb_hz
      && b.maxFb_hz === DEFAULT_VENTED_DESIGN_LIMITS.maxFb_hz;
  });

  const envIsFactory = computed(() => {
    const e = editedEnv.value;
    return e.tempK === DEFAULT_ENV_DEFAULTS.tempK
      && e.humidityPct === DEFAULT_ENV_DEFAULTS.humidityPct
      && e.pressurePa === DEFAULT_ENV_DEFAULTS.pressurePa;
  });

  const defaultAir = computed<AirValues>(() => settings.environment.solve(workingEnvDefaults(editedEnv.value, DEFAULT_ENV_DEFAULTS)).values);

  function resetLimits(): void {
    minVolume_m3.value = DEFAULT_VENTED_DESIGN_LIMITS.minVb_m3;
    maxVolume_m3.value = DEFAULT_VENTED_DESIGN_LIMITS.maxVb_m3;
    minTuning_hz.value = DEFAULT_VENTED_DESIGN_LIMITS.minFb_hz;
    maxTuning_hz.value = DEFAULT_VENTED_DESIGN_LIMITS.maxFb_hz;
  }

  function resetEnv(): void {
    tempK.value = DEFAULT_ENV_DEFAULTS.tempK;
    humidityPct.value = DEFAULT_ENV_DEFAULTS.humidityPct;
    pressurePa.value = DEFAULT_ENV_DEFAULTS.pressurePa;
  }

  function resetDifferenceCues(): void {
    differenceCuesShown.value = true;
  }

  function apply(): void {
    if (!canApply.value) return;
    settings.setDifferenceCuesShown(differenceCuesShown.value);
    settings.setEnvDefaults(editedEnv.value);
    settings.setVentedLimits(editedBand.value);
    settings.setDefaultExcursionConvention(defaultExcursionConvention.value);
  }

  return {
    colorRows: CHART_COLOR_ROWS, colorDefault: chartColorDefault,
    minVolume_m3, maxVolume_m3, minTuning_hz, maxTuning_hz,
    tempK, humidityPct, pressurePa, differenceCuesShown, defaultExcursionConvention,
    freqRangeDraft, setFreqRange, freqError,
    error, limitMarks, canApply, limitsAreFactory, envIsFactory, defaultAir,
    resetLimits, resetEnv, resetDifferenceCues, apply,
  };
}
