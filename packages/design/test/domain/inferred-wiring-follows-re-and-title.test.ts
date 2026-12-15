/**
 * A wiring inferred from Re and a title that prints a per-coil nominal ("Dual 4 Ohm") is worked out
 * again when the project's driver gets another Re or another title. The project's driver is built
 * fresh on every access, so the wiring it holds must not be mistaken for one the file stated.
 */
import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import type {OpenISDProject} from '../../domain/project/openISDProject.js';
import {driverFromSpec} from '../fixtures/recordBuilders.js';

/** A sealed project whose 2-coil driver "Dual 4 Ohm" has Re 8 ohm and no stated wiring: 8 / 4 = 2x, series. */
function project(): OpenISDProject {
  const engine = createEngine();
  const driver = driverFromSpec(engine, {Fs_hz: 30, Mms_kg: 0.0638, Cms_m_per_N: 0.00044, Sd_m2: 0.0214, Qms: 3.2, numVC: 2, Re_ohm: 8, BL_Tm: 12.3});
  driver.model.set('Sub 12 Dual 4 Ohm');
  driver.resolve();
  return new ProjectBuilder(driver, engine).sealed().volume_m3(0.03).build();
}

describe('an inferred coil wiring on the project\'s driver', () => {
  it('starts as series, calculated: Re 8 ohm beside "Dual 4 Ohm"', () => {
    const p = project();
    expect(p.driver.specs.VCCon.value).toBe('series');
    expect(p.driver.specs.VCCon.entered).toBe(false);
  });

  it('is worked out again when Re changes: Re 2 ohm (0.5x) is parallel', () => {
    const p = project();
    p.driver.specs.Re_ohm.set(2);
    expect(p.driver.specs.VCCon.value).toBe('parallel');
    expect(p.driver.specs.VCCon.entered).toBe(false);
  });

  it('is worked out again when a What-if changes Re', () => {
    const p = project();
    p.beginWhatIf();
    p.driver.specs.Re_ohm.set(2);
    expect(p.driver.specs.VCCon.value).toBe('parallel');
  });

  it('is worked out again when the title changes: Re 8 ohm beside "Dual 16 Ohm" (0.5x) is parallel', () => {
    const p = project();
    p.driver.model.set('Sub 12 Dual 16 Ohm');
    expect(p.driver.specs.VCCon.value).toBe('parallel');
  });

  it('goes when the new Re no longer says which: Re 4 ohm (1x) is neither', () => {
    const p = project();
    p.driver.specs.Re_ohm.set(4);
    expect(p.driver.specs.VCCon.value).toBeNull();
  });

  it('an entered wiring is kept whatever Re becomes', () => {
    const p = project();
    p.driver.specs.VCCon.set('series');
    p.driver.specs.Re_ohm.set(2);
    expect(p.driver.specs.VCCon.value).toBe('series');
    expect(p.driver.specs.VCCon.entered).toBe(true);
  });
});
