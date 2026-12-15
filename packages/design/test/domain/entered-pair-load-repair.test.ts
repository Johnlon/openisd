/**
 * A file that states both members of a pair as entered (a vent's diameter or height and its area;
 * the drive power and the drive voltage) holds two statements of one fact. The solve keeps one
 * and calculates the other; the load says which entry it dropped, as it does for a vent's tuning
 * and length.
 */
import {describe, expect, it} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {driverFromSpec} from '../fixtures/recordBuilders.js';

const engine = createEngine();

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** A saved vented project's `.owpr` text with `edit` applied to its saved state. */
function textWith(edit: (saved: Record<string, unknown>) => void): string {
  const driver = driverFromSpec(engine, {Fs_hz: 30, Qes: 0.4, Qms: 4, Sd_m2: 0.02, Cms_m_per_N: 0.0005, Re_ohm: 6});
  const p = new ProjectBuilder(driver, engine).vented().volume_m3(0.05).tuning_goal_hz(35).build();
  const session: unknown = JSON.parse(p.toOwprText());
  if (!isRecord(session) || !isRecord(session.saved)) throw new Error('no saved state');
  edit(session.saved);
  return JSON.stringify(session);
}

function child(parent: Record<string, unknown>, ...keys: string[]): Record<string, unknown> {
  let here = parent;
  for (const key of keys) {
    const next = here[key];
    if (!isRecord(next)) throw new Error(`no ${key}`);
    here = next;
  }
  return here;
}

function opened(text: string): {project: OpenISDProject; repaired: readonly (readonly (string | number)[])[]} {
  const result = OpenISDProject.fromOwprTextRepairing(text, engine);
  if (Array.isArray(result)) throw new Error(`refused: ${result.join('; ')}`);
  return result;
}

describe('a file with both members of a pair entered names the entry it drops', () => {
  it('round vent, diameter and area entered: the diameter stays, the area is calculated from it and named', () => {
    const result = opened(textWith(saved => {
      const vent = child(saved, 'box', 'vented', 'vent');
      vent.diameter_m = {state: 'E', value: 0.1};
      vent.area_m2 = {state: 'E', value: 0.02};
    }));
    expect(result.repaired).toEqual([['saved', 'box', 'vented', 'vent', 'area_m2']]);
    const vent = result.project.box.vented.vent;
    expect(vent.diameter_m.entered).toBe(true);
    expect(vent.diameter_m.value).toBe(0.1);
    expect(vent.area_m2.entered).toBe(false);
    expect(vent.area_m2.value).toBeCloseTo(Math.PI * 0.05 ** 2, 12);
  });

  it('slotted vent, height and area entered: the height stays and the area is named', () => {
    const result = opened(textWith(saved => {
      const vent = child(saved, 'box', 'vented', 'vent');
      vent.shape = 'slotted';
      vent.width_m = 0.2;
      vent.height_m = {state: 'E', value: 0.05};
      vent.area_m2 = {state: 'E', value: 0.02};
    }));
    expect(result.repaired).toEqual([['saved', 'box', 'vented', 'vent', 'area_m2']]);
    const vent = result.project.box.vented.vent;
    expect(vent.height_m.entered).toBe(true);
    expect(vent.area_m2.entered).toBe(false);
    expect(vent.area_m2.value).toBeCloseTo(0.01, 12);
  });

  it('a round vent with an entered area and a height kept from its slotted days is not a conflict', () => {
    const result = opened(textWith(saved => {
      const vent = child(saved, 'box', 'vented', 'vent');
      delete vent.diameter_m;
      vent.height_m = {state: 'E', value: 0.05};
      vent.area_m2 = {state: 'E', value: 0.02};
    }));
    expect(result.repaired).toEqual([]);
    expect(result.project.box.vented.vent.area_m2.entered).toBe(true);
    expect(result.project.box.vented.vent.area_m2.value).toBe(0.02);
  });

  it('a dormant box type\'s vent is repaired and named too', () => {
    const result = opened(textWith(saved => {
      const vent = child(saved, 'box', 'abc', 'intraVent');
      vent.diameter_m = {state: 'E', value: 0.1};
      vent.area_m2 = {state: 'E', value: 0.02};
    }));
    expect(result.repaired).toEqual([['saved', 'box', 'abc', 'intraVent', 'area_m2']]);
  });

  it('drive power and voltage both entered: the voltage stays, the power is calculated from it and named', () => {
    const result = opened(textWith(saved => {
      saved.signal = {power_W: {state: 'E', value: 50}, voltage_V: {state: 'E', value: 2}};
    }));
    expect(result.repaired).toEqual([['saved', 'signal', 'power_W']]);
    const signal = result.project.signal;
    expect(signal.driveVoltage_V.entered).toBe(true);
    expect(signal.driveVoltage_V.value).toBe(2);
    expect(signal.powerDrive_W.entered).toBe(false);
  });

  it('a file with one member entered is untouched', () => {
    expect(opened(textWith(() => undefined)).repaired).toEqual([]);
  });
});
