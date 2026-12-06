import {describe, expect, it} from 'vitest';
import {DRIVER_ROUTES, RouteGroup} from '../../engine/driver/routes/index.js';
import {FixedAir} from '../../engine/index.js';

/** Mmd is worked out from Mms and Sd (the reverse of Mms from Mmd) when the datasheet does not state it. */
const air = new FixedAir({rho: 1.2041, c: 343.68});
const group = new RouteGroup(DRIVER_ROUTES.filter(r => r.target === 'Mmd_kg' || r.target === 'Mms_kg'));
const airLoad = (sd: number) => (16 / 3) * 1.2041 * Math.sqrt(sd / Math.PI) ** 3;

describe('Mmd from Mms and Sd', () => {
  it('is Mms minus the air load when Mmd is not stated', () => {
    const r = group.run({Mms_kg: 0.0266, Sd_m2: 0.009503}, air);
    expect(r.Mmd_kg).toBeCloseTo(0.0266 - airLoad(0.009503), 12);
    expect(r.Mms_kg).toBe(0.0266);
  });

  it('keeps a stated Mmd, and takes Mms from it rather than the other way round', () => {
    const r = group.run({Mmd_kg: 0.02, Sd_m2: 0.009503}, air);
    expect(r.Mmd_kg).toBe(0.02);
    expect(r.Mms_kg).toBeCloseTo(0.02 + airLoad(0.009503), 12);
  });

  it('keeps both when both are stated', () => {
    const r = group.run({Mms_kg: 0.0266, Mmd_kg: 0.05, Sd_m2: 0.009503}, air);
    expect(r.Mmd_kg).toBe(0.05);
    expect(r.Mms_kg).toBe(0.0266);
  });

  it('stays blank when Mms does not exceed the air load, and without Sd', () => {
    expect(group.run({Mms_kg: 0.0001, Sd_m2: 0.05}, air).Mmd_kg).toBeUndefined();
    expect(group.run({Mms_kg: airLoad(0.05), Sd_m2: 0.05}, air).Mmd_kg).toBeUndefined();
    expect(group.run({Mms_kg: 0.0266}, air).Mmd_kg).toBeUndefined();
  });
});
