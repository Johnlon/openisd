/**
 * A project whose driver has 2 or more voice coils and no stated wiring says so on the wiring field
 * and in the project's problems list. The project's driver is built fresh on every access, so the
 * caution has to come from the project's kept issues, not from the object that worked it out.
 */
import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import type {OpenISDProject} from '../../domain/project/openISDProject.js';
import {VoiceCoilWiring} from '../../domain/voiceCoilWiring.js';
import {driverFromSpec} from '../fixtures/recordBuilders.js';

/** A sealed project whose driver "RS225" has 2 coils, Re 4.7 ohm and no stated wiring: nothing to infer one from. */
function project(): OpenISDProject {
  const engine = createEngine();
  const driver = driverFromSpec(engine, {Fs_hz: 30, Mms_kg: 0.0638, Cms_m_per_N: 0.00044, Sd_m2: 0.0214, Qms: 3.2, numVC: 2, Re_ohm: 4.7, BL_Tm: 12.3});
  return new ProjectBuilder(driver, engine).sealed().volume_m3(0.03).build();
}

describe('a project driver with 2 voice coils and no stated wiring', () => {
  it('marks the wiring field', () => {
    const p = project();
    expect(p.driver.specs.VCCon.value).toBeNull();
    expect(p.driver.specs.VCCon.dq).toContainEqual(expect.objectContaining({kind: 'wiring-not-stated', numVC: 2}));
  });

  it('lists it among the project\'s problems, pointing at the wiring field', () => {
    const problems = project().problems().filter(problem => problem.kind === 'wiring-not-stated');
    expect(problems).toHaveLength(1);
    expect(problems[0]?.destinations).toContainEqual({area: 'driver', field: 'VCCon'});
  });

  it('the mark goes once the wiring is stated', () => {
    const p = project();
    p.driver.specs.VCCon.set(VoiceCoilWiring.Series);
    expect(p.driver.specs.VCCon.dq).toEqual([]);
    expect(p.problems().filter(problem => problem.kind === 'wiring-not-stated')).toEqual([]);
  });
});
