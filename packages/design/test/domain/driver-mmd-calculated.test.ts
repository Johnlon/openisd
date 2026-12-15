import {describe, expect, it} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import {driverFrom, specSection} from '../fixtures/domainBuilders.js';

/** A driver that states Mms and Sd but not Mmd shows Mmd worked out from them, marked calculated. */
describe('the driver\'s Mmd box when the datasheet states Mms but not Mmd', () => {
  // specSection's mass parameter is written as the record's Mms.
  const driver = () => driverFrom({
    brand: 'Dayton', model: 'RS225', section: 'woofer',
    spec: specSection({Fs_hz: 30, Qts: 0.4, Sd_m2: 0.02, Cms_m_per_N: 0.0005, Mmd_kg: 0.05, Rms_Ns_per_m: 2, Xmax_m: 0.008}),
  });

  it('holds Mms minus the air load on both sides of the cone, as a calculated value', () => {
    const project = new ProjectBuilder(driver(), createEngine()).sealed().volume_m3(0.03).build();
    const specs = project.driver.specs;
    const rho = specs.roo_kg_per_m3.value;
    if (rho === null) throw new Error('the project air must give a density');
    const airLoad = (16 / 3) * rho * Math.sqrt(0.02 / Math.PI) ** 3;

    expect(specs.Mms_kg.entered).toBe(true);
    expect(specs.Mmd_kg.entered).toBe(false);
    expect(specs.Mmd_kg.calculated).toBe(true);
    expect(specs.Mmd_kg.value).toBeCloseTo(0.05 - airLoad, 9);
  });

  it('keeps a stated Mmd as entered', () => {
    const project = new ProjectBuilder(driver(), createEngine()).sealed().volume_m3(0.03).build();
    project.driver.specField('Mmd_kg').set(0.04);

    expect(project.driver.specs.Mmd_kg.entered).toBe(true);
    expect(project.driver.specs.Mmd_kg.value).toBe(0.04);
  });
});
