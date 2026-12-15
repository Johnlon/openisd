import {describe, expect, it} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import {driverFrom, specSection} from '../fixtures/domainBuilders.js';

/** Mms at or below the air load on the cone leaves no cone mass: Mmd stays blank and the driver says why. */
describe('the data-quality note when Mms is not above the cone\'s air load', () => {
  const projectWith = (mms: number, sd: number) => new ProjectBuilder(driverFrom({
    brand: 'Dayton', model: 'RS225', section: 'woofer',
    spec: specSection({Fs_hz: 30, Qts: 0.4, Sd_m2: sd, Cms_m_per_N: 0.0005, Mmd_kg: mms, Rms_Ns_per_m: 2, Xmax_m: 0.008}),
  }), createEngine()).sealed().volume_m3(0.03).build();

  it('names Mms, Sd and the air load on the Mms box and in the driver\'s warnings, and leaves Mmd blank', () => {
    const project = projectWith(0.01, 0.05);
    const driver = project.driver;
    const rho = driver.specs.roo_kg_per_m3.value;
    if (rho === null) throw new Error('the project air must give a density');
    const airLoadG = (16 / 3) * rho * Math.sqrt(0.05 / Math.PI) ** 3 * 1000;
    expect(airLoadG).toBeCloseTo(12.9, 1);
    const text = 'Mms is 10.0 g, not more than the air load on a cone of Sd 500 cm² (12.9 g), so there is no cone mass left: check Mms and Sd.';

    expect(driver.specs.Mmd_kg.value).toBeNull();
    expect(driver.dataQualityWarnings()).toContainEqual({level: 'warn', field: 'Mms_kg', message: text});
    expect(driver.specs.Mms_kg.dq.filter(issue => issue.kind === 'out-of-range').map(issue => issue.text)).toEqual([text]);
  });

  it('does not chart-block, and raises nothing when Mms exceeds the air load', () => {
    expect(projectWith(0.01, 0.05).driver.chartBlockingReasons().map(r => r.subject)).not.toContain('Mms');
    const fine = projectWith(0.02, 0.05).driver;
    expect(fine.specs.Mms_kg.dq.filter(issue => issue.kind === 'out-of-range')).toEqual([]);
    expect(fine.dataQualityWarnings().filter(w => w.field === 'Mms_kg' && /air load/.test(w.message))).toEqual([]);
  });
});
