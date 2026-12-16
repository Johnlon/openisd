import {acousticCurveText} from '@openisd/design/chart';
import {describe, expect, it} from 'vitest';
import {readMeasurement} from '../../src/logic/measurementCurve.js';

describe('measurement files', () => {
  it('sorts impedance data and uses the last sample at duplicate frequencies', () => {
    const source = '# Hz Ohms Phase\n250 12 -20\n100,10,20\n250 13 -18\n-10 0 0';
    const data = readMeasurement('driver.zma', source);
    expect(data.kind).toBe('Zmag');
    expect(data.series.xs).toEqual([100, 250]);
    expect(data.series.ys).toEqual([10, 13]);
    expect(data.phase).toEqual([20, -18]);
  });

  it('keeps magnitude-only frequency response data', () => {
    const data = readMeasurement('driver.frd', '100 80\n200 82\n300 NaN');
    expect(data.kind).toBe('SPL');
    expect(data.series.ys).toEqual([80, 82]);
    expect(data.phase.every(Number.isNaN)).toBe(true);
  });

  it('rejects files with fewer than two usable frequencies', () => {
    expect(() => readMeasurement('driver.frd', 'comment\n100 110\n100 115')).toThrow('at least two rows');
  });
});

describe('measurement exports', () => {
  it('exports level and phase in degrees and drops nonfinite samples', () => {
    const sweep = {fs: [20, 100, 200], spl: [71, 74, -Infinity], zmag: [7.1, 9.2, NaN],
      phase: [0, Math.PI / 2, 0], zph: [0, -Math.PI / 2, 0]};
    const frd = readMeasurement('design.frd', acousticCurveText(sweep, 'frd'));
    const zma = readMeasurement('design.zma', acousticCurveText(sweep, 'zma'));
    expect(frd.series.xs).toEqual([20, 100]);
    expect(frd.series.ys).toEqual([71, 74]);
    expect(frd.phase).toEqual([0, 90]);
    expect(zma.series.ys).toEqual([7.1, 9.2]);
    expect(zma.phase).toEqual([0, -90]);
  });
});
