/**
 * The WinISD Compatibility switches: each is a WinISD bug or a WinISD option.
 * A bug switch sits under the "Enable WinISD bugs" heading and is named by the bug ("Re without Rg");
 * an option sits under "Enable WinISD-style" and is named by the calculation ("Phase wrapping").
 * A new project, and a file that does not say, has every bug unticked and every option ticked, except
 * "Impedance of one driver" (off: QO946.c131).
 */
import type {FrequencyGrid} from '../../domain/box/frequencyGrid.js';
import {describe, expect, it} from 'vitest';
import {CompatSwitch} from '../../domain/project/compatSwitch.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {sealedProject} from '../fixtures/domainBuilders.js';
import {createEngine} from '../../engine/Engine.js';
import {CompatSwitchGroup} from '../../fields/compatSwitchGroup.js';
import {ToggleField} from '../../fields/field.js';
import {WinisdDeviation} from '../../fields/winisdDeviation.js';
describe('CompatSwitch', () => {
  it('lists the ten WinISD bugs and the four options', () => {
    expect(CompatSwitch.BUGS.map(s => s.field.label)).toEqual([
      'Iso-Barik ignores pair wiring',
      'Two-BL driver',
      'Re without Rg',
      'PR Npr resonance',
      'Bessel high-pass',
      'ABC group delay',
      'Sealed picker volume',
      'TL port without end correction',
      'Coil wiring: Re and BL only',
      'Coil coefficient from project',
    ]);
    expect(CompatSwitch.OPTIONS.map(s => s.field.label)).toEqual([
      'Phase wrapping',
      'Uncapped flat response',
      'Simplified ABC intra-port velocity',
      'Impedance of one driver',
    ]);
    expect(CompatSwitch.ALL).toEqual([...CompatSwitch.BUGS, ...CompatSwitch.OPTIONS]);
  });

  it('the group headings carry "Enable WinISD"; the switch titles do not; each tooltip says what ticking (or unticking) does', () => {
    expect(CompatSwitchGroup.BUGS.heading).toBe('Enable WinISD bugs');
    expect(CompatSwitchGroup.BUGS.tooltip).toMatch(/^Enable WinISD bugs: /);
    expect(CompatSwitchGroup.OPTIONS.heading).toBe('Enable WinISD-style …');
    expect(CompatSwitchGroup.OPTIONS.tooltip).toMatch(/^Enable WinISD-style …: /);
    for (const s of CompatSwitch.ALL) expect(s.field.label).not.toMatch(/Enable WinISD|bug$/);
    for (const s of CompatSwitch.ALL) {
      expect(s.field.description, s.field.label).toMatch(/\nTicked|\bTick this\b|\bUntick this\b/);
    }
  });

  it('every bug switch tooltip ends with where the bug is seen; options have no such line', () => {
    for (const s of CompatSwitch.BUGS) {
      expect(s.field.seenIn, s.field.label).not.toBeNull();
      expect(s.field.description.endsWith(`\nSeen in: ${s.field.seenIn}`), s.field.label).toBe(true);
    }
    for (const s of CompatSwitch.OPTIONS) expect(s.field.seenIn, s.field.label).toBeNull();
  });

  it('a bug\'s ≠W popup shows its switch\'s "Seen in" line', () => {
    expect(WinisdDeviation.VA_MODEL.seenIn).toBe(ToggleField.ADV_WINISDVAMODEL.seenIn);
    expect(WinisdDeviation.VA_MODEL.seenIn).toMatch(/Amplifier apparent load power \(VA\) chart.*System input power readout, 4\.0 W against 3\.91 W/);
  });

  it('a new project has every bug unticked and every option on WinISD\'s side, but "Impedance of one driver" (QO946.c131) unticked', () => {
    const p = sealedProject();
    for (const s of CompatSwitch.BUGS) expect(s.of(p).value, s.field.label).toBe(false);
    for (const s of CompatSwitch.OPTIONS) expect(s.of(p).value, s.field.label).toBe(s === CompatSwitch.ONE_DRIVER_IMPEDANCE ? false : true);
  });

  it('"Impedance of one driver" is the only option that is OFF for a new project', () => {
    expect(CompatSwitch.OPTIONS.filter(s => !s.winisdValue)).toEqual([CompatSwitch.ONE_DRIVER_IMPEDANCE]);
  });

  it('a project file that does not say reads the same as a new project', () => {
    const p = sealedProject();
    p.save();
    const text = p.toOwprText().replace(/"winisd[A-Za-z]+": (true|false),?/g, '').replace(/,(\s*})/g, '$1');
    const back = OpenISDProject.fromOwprText(text, createEngine());
    if (Array.isArray(back)) throw new Error('fromOwprText returned problems: ' + back.join(', '));
    for (const s of CompatSwitch.ALL) expect(s.of(back).value, s.field.label).toBe(s.of(p).value);
  });
});

it('opens and draws identically with either saved value of the retired chart option', () => {
  const project = sealedProject();
  project.driver.specs.Re_ohm.set(6);
  project.driver.specs.Qes.set(0.45);
  project.driver.specs.Qms.set(4);
  project.driver.specs.Vas_m3.set(0.02);
  project.driver.specs.Cms_m_per_N.set(0.0005);
  project.save();
  const saved = project.cloneSession();
  const engine = createEngine();
  const grid: FrequencyGrid = {fmin: 10, fmax: 500, N: 60};
  const open = (enabled: boolean) => {
    const text = JSON.stringify({...saved, saved: {
      ...saved.saved, advanced: {...saved.saved.advanced, winisdChartFromFsVasQms: enabled},
    }});
    const result = OpenISDProject.fromOwprText(text, engine);
    if (Array.isArray(result)) throw new Error(result.join('; '));
    return result;
  };
  const enabled = open(true);
  const disabled = open(false);
  const drawn = enabled.sweep(grid).values;
  expect(drawn).not.toBeNull();
  expect(disabled.sweep(grid).values).toEqual(drawn);
  expect(disabled.box.sealed.resonance_hz.value).toBe(enabled.box.sealed.resonance_hz.value);
  expect(disabled.box.sealed.q_tc.value).toBe(enabled.box.sealed.q_tc.value);
  // The retired key is dropped on load, so a save no longer writes it.
  expect(enabled.toOwprText()).not.toContain('winisdChartFromFsVasQms');
  expect(disabled.toOwprText()).not.toContain('winisdChartFromFsVasQms');
});
