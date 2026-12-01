/**
 * An old project file whose driver holds VCCon "parallel" marked calculated (Dayton MX6-22, Re 4.7 ohm, 2 coils) opens
 * with the Driver tab wiring exactly as the file states it, not re-inferred from Re as series; the project's Coil wiring
 * then follows it, so the Driver tab's Re (4.7 ohm) is the Re the charts use.
 */
import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {VoiceCoilWiring} from '../../domain/voiceCoilWiring.js';
import {driverFromSpec} from '../fixtures/recordBuilders.js';

describe('OpenISDProject opened from a file with a calculated driver wiring', () => {
  it('keeps the wiring as saved and the charts use the Re the Driver tab shows', () => {
    const engine = createEngine();
    const built = new ProjectBuilder(driverFromSpec(engine, {Fs_hz: 30, Mms_kg: 0.0638, Cms_m_per_N: 0.00044, Sd_m2: 0.0214, Qms: 3.2, numVC: 2, VCCon: VoiceCoilWiring.Series, Re_ohm: 4.7, BL_Tm: 12.3}), engine).sealed().volume_m3(0.03).build();
    const text = built.toOwprText().replace(/"VCCon": \{\s*"state": "E",\s*"value": "series"/g, '"VCCon": {"state": "C", "value": "parallel"');
    const opened = OpenISDProject.fromOwprText(text, engine);
    if (Array.isArray(opened)) throw new Error(opened.join());
    expect(opened.driver.specs.VCCon.value).toBe('parallel');
    expect(opened.coilWiring.mine).toBe('parallel');
    expect(opened.driver.specs.Re_ohm.value).toBe(4.7);
  });
});
