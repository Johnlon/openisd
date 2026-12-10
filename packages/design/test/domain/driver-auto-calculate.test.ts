import {describe, expect, it} from 'vitest';
import {type Engine, createEngine} from '@openisd/design/engine';
import {OpenISDDriver, OpenISDDriverStandalone} from '../../domain/driver/openISDDriver.js';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {driverFromSpec} from '../fixtures/recordBuilders.js';
describe('OpenISDDriverStandalone.setAutoCalculate — freezes driver calculation across saves', () => {
  function standaloneEmpty(engine: Engine): OpenISDDriverStandalone {
    const d = OpenISDDriver.empty(engine);
    if (!(d instanceof OpenISDDriverStandalone)) throw new Error('OpenISDDriver.empty() always returns a standalone driver');
    return d;
  }

  it('defaults to on', () => {
    const d = standaloneEmpty(createEngine());
    expect(d.autoCalculate).toBe(true);
  });

  for (const enabled of [false, true]) {
    it(`keeps Fs ${enabled ? 'calculated' : 'blank'} after applying the edit and reopening the driver`, () => {
      const engine = createEngine();
      const motor = driverFromSpec(engine, {Fs_hz: 40, Mms_kg: 0.02, Cms_m_per_N: 0.001});
      const project = new ProjectBuilder(motor, engine).sealed().volume_m3(0.03).build();
      const draft = project.driver.detach();
      expect(draft.specs.Fs_hz.value).toBe(40);
      draft.setAutoCalculate(enabled);
      draft.specs.Fs_hz.clear();
      function expectFs(value: number | null): void {
        if (enabled) expect.soft(value).toBeCloseTo(35.588, 3);
        else expect.soft(value).toBeNull();
      }
      expectFs(draft.specs.Fs_hz.value);
      project.applyDriverEdit(draft);
      expectFs(project.driver.specs.Fs_hz.value);
      expectFs(project.driver.detach().specs.Fs_hz.value);
      project.save();
      const reopened = OpenISDProject.fromOwprText(project.toOwprText(), engine);
      if (Array.isArray(reopened)) throw new Error(reopened.join('; '));
      expect(reopened.driver.autoCalculate).toBe(enabled);
      expectFs(reopened.driver.specs.Fs_hz.value);

      const editor = reopened.driver.detach();
      expect(editor.autoCalculate).toBe(enabled);
      editor.setAutoCalculate(true);
      expect(editor.specs.Fs_hz.value).toBeCloseTo(35.588, 3);
      reopened.applyDriverEdit(editor);
      expect(reopened.driver.autoCalculate).toBe(true);
    });
  }

  it('keeps the switch off and Fs blank in a standalone driver file', () => {
    const engine = createEngine();
    const driver = driverFromSpec(engine, {Fs_hz: 40, Mms_kg: 0.02, Cms_m_per_N: 0.001});
    driver.setAutoCalculate(false);
    driver.specs.Fs_hz.clear();
    const text = driver.toOwdrText();
    expect(text).toMatch(/"autoCalculate":\s*false/);

    const reopened = OpenISDDriver.fromOwdrText(text, engine);
    if (Array.isArray(reopened)) throw new Error(reopened.join('; '));
    expect(reopened.autoCalculate).toBe(false);
    expect(reopened.specs.Fs_hz.value).toBeNull();

    reopened.setAutoCalculate(true);
    expect(reopened.specs.Fs_hz.value).toBeCloseTo(35.588, 3);
    expect(reopened.toOwdrText()).not.toContain('"autoCalculate"');
  });

  it('off freezes a calculated field at its last value when the input it depended on is cleared', () => {
    const d = standaloneEmpty(createEngine());
    d.specs.Fs_hz.set(40);
    d.specs.Cms_m_per_N.set(0.001);
    const derivedMms = d.specs.Mms_kg.value;
    expect(derivedMms).not.toBeNull();

    d.setAutoCalculate(false);
    d.specs.Cms_m_per_N.clear();

    expect(d.specs.Cms_m_per_N.value).toBe(null);
    expect(d.specs.Mms_kg.value).toBe(derivedMms);
  });

  it('turning back on immediately re-derives, dropping a value that can no longer be reached', () => {
    const d = standaloneEmpty(createEngine());
    d.specs.Fs_hz.set(40);
    d.specs.Cms_m_per_N.set(0.001);
    d.setAutoCalculate(false);
    d.specs.Cms_m_per_N.clear();

    d.setAutoCalculate(true);

    expect(d.specs.Mms_kg.value).toBe(null);
  });

  it('entering a new value while off is still accepted — off blocks the solver, not the owner', () => {
    const d = standaloneEmpty(createEngine());
    d.setAutoCalculate(false);
    d.specs.Fs_hz.set(55);
    expect(d.specs.Fs_hz.value).toBe(55);
    expect(d.specs.Fs_hz.entered).toBe(true);
  });
});
