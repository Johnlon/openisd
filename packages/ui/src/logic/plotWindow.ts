import {DEFAULT_ENV_DEFAULTS, DEFAULT_VENTED_DESIGN_LIMITS, type AppSettings, type ChartId, type DriverError} from '@openisd/design/engine';
import {CHART_LABELS, TABS} from '@openisd/design/chart';
import {NumberField, ventedLimitsProblem, workingEnvDefaults} from '@openisd/design/fields';
import {workingToneFrequency} from './toneGenerator.js';
import type {ProblemSeverity} from '@openisd/design';
import type {PresentationState} from './presentationState.js';

export function workingFrequencyRange(range: PresentationState['sweepRange']): PresentationState['sweepRange'] {
  const band = NumberField.PLOT_FREQ_AXIS_HZ;
  return range.min >= band.min && range.min < range.max && range.max <= band.max
    ? range : NumberField.PLOT_RANGE_DEFAULT_HZ;
}

export function usableLevelRange(id: ChartId, range: PresentationState['sweepRange']): boolean {
  const band = NumberField.PLOT_Y_DB.limits;
  return range.min >= band.min && range.min < range.max && range.max <= band.max
    && (!(id === 'MaxPwr' || id === 'Zmag') || range.min > 0);
}

type SettingsProblem = DriverError & {readonly severity: ProblemSeverity};

export function plotWindowProblems(state: PresentationState): SettingsProblem[] {
  const issues: SettingsProblem[] = [];
  const range = state.sweepRange;
  const working = workingFrequencyRange(range);
  const hz = NumberField.PLOT_FMIN_HZ.unitLabel();
  if (working !== range) issues.push({level: 'warn', severity: 'caution', field: 'plot-window',
    message: `The stated frequency range is ${range.min} to ${range.max} ${hz}. The charts use ${working.min} to ${working.max} ${hz}.`});
  for (const [key, range] of Object.entries(state.yRanges)) {
    const id = TABS.find(tab => tab.id === key)?.id;
    if (id === undefined || range === undefined) continue;
    if (usableLevelRange(id, range)) continue;
    issues.push({level: 'warn', severity: 'caution', field: `plot-window:${id}`,
      message: `${CHART_LABELS[id]} has a stated vertical range of ${range.min} to ${range.max}. The chart uses its automatic scale.`});
  }
  return issues;
}

export function settingsProblems(state: PresentationState, settings: AppSettings): SettingsProblem[] {
  const issues = plotWindowProblems(state);
  const limits = settings.ventedLimits();
  const reason = ventedLimitsProblem(limits);
  if (reason !== null) {
    const working = DEFAULT_VENTED_DESIGN_LIMITS;
    const volume = NumberField.BOX_VB_L;
    const tuning = NumberField.BOX_FB_HZ;
    issues.push({level: 'warn', severity: 'caution', field: 'application-settings', message:
      `${reason} Volume and tuning checks use ${volume.toDisplay(working.minVb_m3)}–${volume.toDisplay(working.maxVb_m3)} ${volume.unitLabel()} and ${working.minFb_hz}–${working.maxFb_hz} ${tuning.unitLabel()}.`});
  }
  const env = settings.envDefaults();
  const working = workingEnvDefaults(env, DEFAULT_ENV_DEFAULTS);
  if (working !== env) {
    const temp = NumberField.ADV_TEMP_K.unitLabel();
    const humidity = NumberField.ADV_HUMIDITY_PCT.unitLabel();
    const pressure = NumberField.ADV_PRESSURE_KPA.unitLabel();
    issues.push({level: 'warn', severity: 'caution', field: 'application-settings', message:
      `The default air settings are out of range. Where the project uses defaults, the charts use ${working.tempK} ${temp}, ${working.humidityPct}${humidity} and ${working.pressurePa} ${pressure}.`});
  }
  const tone = state.ui.toneFrequencyHz;
  if (tone !== undefined && state.shownSkin() === 'original') {
    const workingTone = workingToneFrequency(tone);
    const unit = NumberField.SIGNAL_GENHZ_HZ.unitLabel();
    if (workingTone !== tone) issues.push({level: 'warn', severity: 'caution', field: 'tone-generator',
      message: `The signal generator is set to ${tone} ${unit} and plays at ${workingTone} ${unit} when enabled.`});
  }
  return issues;
}
