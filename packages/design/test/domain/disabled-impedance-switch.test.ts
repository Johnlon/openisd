import {expect,it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import {VoiceCoilWiring} from '../../domain/voiceCoilWiring.js';
import {driverFromSpec} from '../fixtures/recordBuilders.js';

/** "Impedance of one driver" is disabled when it does not apply (Iso-Barik compatibility off); its stored value must not change the curve. */
for (const n of [1, 2]) for (const wiring of ['parallel', 'series'] as const) {
    it(`a disabled "Impedance of one driver" cannot change the impedance: ${n} position(s), ${wiring}`, () => {
        function zmag(previous: boolean): number[] {
            const engine = createEngine();
            const driver = driverFromSpec(engine, {numVC: 2, VCCon: VoiceCoilWiring.Series, Fs_hz: 30, Mms_kg: 0.0638, Cms_m_per_N: 0.00044, Sd_m2: 0.0214, Qms: 3.2, Re_ohm: 4.7, BL_Tm: 12.3});
            const p = new ProjectBuilder(driver, engine).sealed().volume_m3(0.06).build();
            p.nDrivers.set(2);
            expect(p.winisdOneDriverImpedanceApplies).toBe(true);
            p.winisdOneDriverImpedance.set(previous);
            p.coilWiring.choose('parallel');
            p.driverWiring.set(wiring);
            p.loading.set('isobaric');
            p.winisdIsobarik.set(false);
            p.nDrivers.set(n);
            expect(p.winisdOneDriverImpedanceApplies).toBe(false);
            return p.sweep({fmin: 10, fmax: 5000, N: 80}).values!.zmag;
        }
        const off = zmag(false);
        const on = zmag(true);
        expect(on.length).toBe(off.length);
        for (let i = 0; i < off.length; i++) expect(on[i]).toBeCloseTo(off[i]!, 10);
    });
}
