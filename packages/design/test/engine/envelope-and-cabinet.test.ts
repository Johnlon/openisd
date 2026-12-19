/** `engine.envelope`, `engine.cabinet` and the inverse port calculations of `engine.vent`, against hand-worked cases. */
import {describe, expect, it} from 'vitest';
import {createEngine, FixedAir} from '../../engine/index.js';

const engine = createEngine();
const air = new FixedAir({c: 343, rho: 1.2});

// Where a test reaches a number by a different route from the engine, `toBeCloseTo(x, 12)` allows
// for the rounding of that route; the values are of order 1 or smaller.
describe('envelope', () => {
  it('finds the drive scale to a limit, squared for a power', () => {
    expect(engine.envelope.againstLimit('amplitude', -2, 10)).toEqual({load: 2, gain: 5});
    expect(engine.envelope.againstLimit('power', 4, 100)).toEqual({load: 4, gain: 5});
    expect(engine.envelope.againstLimit('amplitude', 0, 10)).toEqual({load: 0, gain: null});
    expect(engine.envelope.atGain('power', 4, 5)).toBe(100);
    expect(engine.envelope.levelAtGain_dB(90, 10)).toBe(110);
    expect(engine.envelope.levelAtGain_dB(90, null)).toBeNull();
  });

  it('gives voltage, current, power and coil heat for two series drivers on two coil outputs', () => {
    const e = engine.envelope.electrics({drive_Vrms: 8, filterGain_dB: 0, impedance_ohm: 4, phase_deg: 0, outputs: 2, currentPaths: 1, hotRe_ohm: 3});
    expect(e).toEqual({voltage_Vrms: 4, current_Arms: 2, terminalPower_W: 8, coilHeatPerDriver_W: 12});
  });

  it('finds the −3 dB crossing below the reference, and none when the level never falls', () => {
    const f3 = engine.envelope.lowerCrossing_hz([10, 20, 40, 80], [78, 84, 90, 90], 90, 80);
    expect(f3).toBe(20 * 2 ** ((87 - 84) / 6));
    expect(engine.envelope.lowerCrossing_hz([10, 20], [90, 90], 90, 20)).toBeNull();
    expect(engine.envelope.valueAt([10, 40], [0, 2], 20)).toBeCloseTo(1, 12);
  });

  it('halves a peak-to-peak excursion and gives none for an unstated convention', () => {
    expect(engine.envelope.statedOneWayExcursion(0.02, 'peak-to-peak')).toBe(0.01);
    expect(engine.envelope.statedOneWayExcursion(0.02, 'one-way')).toBe(0.02);
    expect(engine.envelope.statedOneWayExcursion(0.02, 'not-stated')).toBeNull();
  });
});

describe('cabinet', () => {
  it('gives the inside of a box and its capacity', () => {
    const inside = engine.cabinet.internalDimensions({width_m: 0.3, height_m: 0.4, depth_m: 0.25}, 0.025);
    expect(engine.cabinet.capacity_m3(inside)).toBeCloseTo(0.25 * 0.35 * 0.2, 12);
    expect(engine.cabinet.capacity_m3({width_m: 0, height_m: 1, depth_m: 1})).toBeNull();
    expect(engine.cabinet.positions(0.35, 0.4, 0.17, 0.17)).toBe(4);
  });

  it('finds the net volume whose tuned duct fills the rest of the gross volume', () => {
    const area = engine.cabinet.ductOuterArea_m2({shape: 'round', diameter_m: 0.05, width_m: 0, height_m: 0, count: 1, wallThickness_m: 0.003, fractionInside: 1});
    const length = (v: number) => engine.vent.lengthForTuning(v, 40, Math.PI * 0.025 ** 2, 1, air);
    const net = engine.cabinet.tunedNetVolume(0.03, area, length);
    if (net.kind !== 'net') throw new Error(net.kind);
    expect(net.volume_m3 + engine.cabinet.ductVolume_m3(area, length(net.volume_m3))).toBeCloseTo(0.03, 12);
  });
});

describe('vent, solved backwards', () => {
  const Sp = engine.vent.crossSectionArea_m2({shape: 'round', diameter_m: 0.05});
  const fb = engine.vent.tuningFromLength(0.02, 0.14, Sp, 2, air, 0.732);

  it('recovers the diameter, volume and end correction that made a tuning', () => {
    expect(engine.vent.diameterForTuning_m(0.02, fb, 0.14, 2, air, 0.732)).toBeCloseTo(0.05, 12);
    expect(engine.vent.volumeForTuning(fb, 0.14, Sp, 2, air, 0.732)).toBeCloseTo(0.02, 12);
    const effective = engine.vent.lengthForTuning(0.02, fb, Sp, 2, air, 0);
    expect(engine.vent.endCorrectionFor(effective, 0.14, Sp)).toBeCloseTo(0.732, 12);
  });
});
