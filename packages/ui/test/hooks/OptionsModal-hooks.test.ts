/**
 * The Options dialog's application settings: the environment a project reads when it has none
 * of its own, and the band the vented plausibility marks are judged against.
 *
 * Both are drafts until `apply()` — the dialog's OK. A half-typed "min volume" must not mark
 * every open project mid-keystroke, and Cancel must leave the settings as they were. The two
 * reset methods put the factory values into the draft and write nothing.
 *
 * The hook edits the band in the unit the user sees — litres and hertz — and the repo stores
 * m³, so the conversion is this hook's boundary and is pinned here.
 */
import {describe, expect, it} from 'vitest';
import assert from 'node:assert/strict';
import {
  DEFAULT_ENV_DEFAULTS, DEFAULT_VENTED_DESIGN_LIMITS, createEngine, type EnvDefaults,
  type ExcursionDefault, type VentedDesignLimits,
} from '@openisd/design/engine';
import {LIMIT_ROWS, type OptionsModalDeps, useOptionsModal} from '../../src/hooks/OptionsModal-hooks.js';
import {parseChartId} from '@openisd/design/chart';

/** A stand-in for appState's settings seam — records what the dialog writes. */
function fakeSettings(
  band: VentedDesignLimits = DEFAULT_VENTED_DESIGN_LIMITS,
  env: EnvDefaults = DEFAULT_ENV_DEFAULTS,
  cuesShown = true,
) {
  const bandWrites: VentedDesignLimits[] = [];
  const envWrites: EnvDefaults[] = [];
  const cueWrites: boolean[] = [];
  let cues = cuesShown;
  let excursionDefault: ExcursionDefault = 'one-way';
  const deps: OptionsModalDeps = {
    ventedLimits: () => band,
    setVentedLimits: (limits) => { band = limits; bandWrites.push(limits); },
    envDefaults: () => env,
    setEnvDefaults: (defaults) => { env = defaults; envWrites.push(defaults); },
    differenceCuesShown: () => cues,
    setDifferenceCuesShown: (shown) => { cues = shown; cueWrites.push(shown); },
    defaultExcursionConvention: () => excursionDefault,
    setDefaultExcursionConvention: (value) => { excursionDefault = value; },
    environment: createEngine().environment,
  };
  return {...deps, bandWrites, envWrites, cueWrites};
}

it('applies the excursion default only when Options is accepted', () => {
  const settings = fakeSettings();
  const dialog = useOptionsModal(settings);
  expect(dialog.defaultExcursionConvention.value).toBe('one-way');
  dialog.defaultExcursionConvention.value = 'peak-to-peak';
  expect(settings.defaultExcursionConvention()).toBe('one-way');
  dialog.apply();
  expect(useOptionsModal(settings).defaultExcursionConvention.value).toBe('peak-to-peak');
});

const ARCTIC: EnvDefaults = {tempK: 250, humidityPct: 80, pressurePa: 99000};

describe('useOptionsModal — vented design limits', () => {
  it('opens showing the band in force, in litres and hertz', () => {
    const settings = fakeSettings({minVb_m3: 0.002, maxVb_m3: 0.5, minFb_hz: 12, maxFb_hz: 120});

    const dialog = useOptionsModal(settings);

    assert.equal(dialog.minVolume_m3.value, 0.002);
    assert.equal(dialog.maxVolume_m3.value, 0.5);
    assert.equal(dialog.minTuning_hz.value, 12);
    assert.equal(dialog.maxTuning_hz.value, 120);
  });

  it('writes nothing until apply() — a half-typed field must not mark every open project', () => {
    const settings = fakeSettings();
    const dialog = useOptionsModal(settings);

    dialog.minVolume_m3.value = 0.005;
    dialog.maxVolume_m3.value = 0.8;

    assert.deepEqual(settings.bandWrites, []);
  });

  it('apply() writes the band back in m³', () => {
    const settings = fakeSettings();
    const dialog = useOptionsModal(settings);

    dialog.minVolume_m3.value = 0.005;
    dialog.maxVolume_m3.value = 0.8;
    dialog.minTuning_hz.value = 15;
    dialog.maxTuning_hz.value = 200;
    dialog.apply();

    assert.deepEqual(settings.bandWrites, [{
      minVb_m3: 0.005, maxVb_m3: 0.8, minFb_hz: 15, maxFb_hz: 200,
    }]);
  });

  it('applies an inverted volume band and says why it is flagged', () => {
    const settings = fakeSettings();
    const dialog = useOptionsModal(settings);

    dialog.minVolume_m3.value = 0.8;
    dialog.maxVolume_m3.value = 0.005;

    expect(dialog.error.value).toMatch(/volume/i);
    assert.equal(dialog.canApply.value, true);
    dialog.apply();
    expect(settings.bandWrites[0]).toMatchObject({minVb_m3: 0.8, maxVb_m3: 0.005});
  });

  it('applies a zero volume limit and says why it is flagged', () => {
    const settings = fakeSettings();
    const dialog = useOptionsModal(settings);

    dialog.minVolume_m3.value = 0.0;

    assert.equal(dialog.canApply.value, true);
    dialog.apply();
    expect(dialog.error.value).toMatch(/greater than zero/i);
    expect(settings.bandWrites[0]).toMatchObject({minVb_m3: 0});
  });

  it('applies an inverted tuning band and says why it is flagged', () => {
    const settings = fakeSettings();
    const dialog = useOptionsModal(settings);

    dialog.minTuning_hz.value = 300;
    dialog.maxTuning_hz.value = 20;

    expect(dialog.error.value).toMatch(/tuning/i);
    assert.equal(dialog.canApply.value, true);
    dialog.apply();
    expect(settings.bandWrites[0]).toMatchObject({minFb_hz: 300, maxFb_hz: 20});
  });

  it('accepts a valid band with no error', () => {
    const dialog = useOptionsModal(fakeSettings());

    dialog.minVolume_m3.value = 0.001;
    dialog.maxVolume_m3.value = 1.0;

    assert.equal(dialog.error.value, null);
    assert.equal(dialog.canApply.value, true);
  });

  it('resetLimits() puts the factory band in the draft and writes nothing until apply()', () => {
    const settings = fakeSettings({minVb_m3: 0.002, maxVb_m3: 0.5, minFb_hz: 12, maxFb_hz: 120});
    const dialog = useOptionsModal(settings);

    dialog.resetLimits();

    assert.deepEqual(settings.bandWrites, []);
    assert.equal(dialog.minVolume_m3.value, DEFAULT_VENTED_DESIGN_LIMITS.minVb_m3);
    assert.equal(dialog.maxTuning_hz.value, DEFAULT_VENTED_DESIGN_LIMITS.maxFb_hz);

    dialog.apply();
    assert.deepEqual(settings.bandWrites, [DEFAULT_VENTED_DESIGN_LIMITS]);
  });

  it('limitsAreFactory says whether the edited band is the factory one', () => {
    const dialog = useOptionsModal(fakeSettings());
    assert.equal(dialog.limitsAreFactory.value, true);

    dialog.minVolume_m3.value = 0.007;

    assert.equal(dialog.limitsAreFactory.value, false);
  });
});

describe('useOptionsModal — environment defaults', () => {
  it('opens showing the environment in force', () => {
    const dialog = useOptionsModal(fakeSettings(undefined, ARCTIC));

    assert.equal(dialog.tempK.value, 250);
    assert.equal(dialog.humidityPct.value, 80);
    assert.equal(dialog.pressurePa.value, 99000);
  });

  it('writes nothing until apply()', () => {
    const settings = fakeSettings();
    const dialog = useOptionsModal(settings);

    dialog.tempK.value = 300;

    assert.deepEqual(settings.envWrites, []);
  });

  it('apply() writes the edited environment', () => {
    const settings = fakeSettings();
    const dialog = useOptionsModal(settings);

    dialog.tempK.value = 250;
    dialog.humidityPct.value = 80;
    dialog.pressurePa.value = 99000;
    dialog.apply();

    assert.deepEqual(settings.envWrites, [ARCTIC]);
  });

  it('resetEnv() puts the factory environment in the draft and writes nothing until apply()', () => {
    const settings = fakeSettings(undefined, ARCTIC);
    const dialog = useOptionsModal(settings);

    dialog.resetEnv();

    assert.deepEqual(settings.envWrites, []);
    assert.equal(dialog.tempK.value, DEFAULT_ENV_DEFAULTS.tempK);
    assert.equal(dialog.humidityPct.value, DEFAULT_ENV_DEFAULTS.humidityPct);
    assert.equal(dialog.pressurePa.value, DEFAULT_ENV_DEFAULTS.pressurePa);

    dialog.apply();
    assert.deepEqual(settings.envWrites, [DEFAULT_ENV_DEFAULTS]);
  });

  it('envIsFactory says whether the edited environment is the factory one', () => {
    const dialog = useOptionsModal(fakeSettings());
    assert.equal(dialog.envIsFactory.value, true);

    dialog.humidityPct.value = 31;

    assert.equal(dialog.envIsFactory.value, false);
  });

  it('the sound velocity / air density readout follows the draft, not the setting in force', () => {
    const dialog = useOptionsModal(fakeSettings());
    // c = √(γRT) at 293.15 K → 343.68 m/s; ρ = p/(RT) → 1.20 kg/m³.
    expect(dialog.defaultAir.value.c).toBeCloseTo(343.68, 1);
    expect(dialog.defaultAir.value.rho).toBeCloseTo(1.20, 2);

    dialog.tempK.value = 301;

    expect(dialog.defaultAir.value.c).toBeCloseTo(348.5, 0);
  });

  it('apply() stores the flagged band together with other edited settings', () => {
    const settings = fakeSettings();
    const dialog = useOptionsModal(settings);
    dialog.tempK.value = 250;
    dialog.minVolume_m3.value = 0.0;

    dialog.apply();

    expect(settings.envWrites[0]).toMatchObject({tempK: 250});
    expect(settings.bandWrites[0]).toMatchObject({minVb_m3: 0});
  });
});

describe('the Plot Window Y-limit rows target charts that exist', () => {
  // The Y axis limit selection for the TFM chart did
  // nothing — the row was keyed 'TFmag' while the chart is 'TFMag', so the override landed
  // under a key no chart reads. The rows are typed `ChartId` now; this pins the runtime side.
  it('every row is a chart tab the graph panel renders', () => {
    for (const row of LIMIT_ROWS) assert.equal(parseChartId(createEngine().box, row.tab), row.tab, row.label);
  });

  it('has a row for the transfer function magnitude chart', () => {
    assert.ok(LIMIT_ROWS.some(row => row.tab === 'TFMag'));
  });
});

describe('useOptionsModal — Show WinISD difference markers (≠W)', () => {
  it('opens showing the setting in force, and writes it only on apply()', () => {
    const settings = fakeSettings(DEFAULT_VENTED_DESIGN_LIMITS, DEFAULT_ENV_DEFAULTS, true);
    const dialog = useOptionsModal(settings);
    expect(dialog.differenceCuesShown.value).toBe(true);
    dialog.differenceCuesShown.value = false;
    expect(settings.cueWrites).toEqual([]);
    dialog.apply();
    expect(settings.cueWrites).toEqual([false]);
  });

  it('restoring defaults puts "shown" back in the draft and writes nothing', () => {
    const settings = fakeSettings(DEFAULT_VENTED_DESIGN_LIMITS, DEFAULT_ENV_DEFAULTS, false);
    const dialog = useOptionsModal(settings);
    expect(dialog.differenceCuesShown.value).toBe(false);
    dialog.resetDifferenceCues();
    expect(dialog.differenceCuesShown.value).toBe(true);
    expect(settings.cueWrites).toEqual([]);
  });
});
