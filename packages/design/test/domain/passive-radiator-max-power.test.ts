import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DEFAULT_GRID, importWprText} from '../fixtures/inputLimitsSweep.js';

function loadControl(file: string) {
    return importWprText(file, readFileSync(new URL(`../fixtures/pr-max-power/${file}`, import.meta.url), 'utf8'));
}

describe('maximum power and SPL with a passive radiator', () => {
    it.each([
        ['0p1mm.wpr', 0.036886993, 35.049951],
        ['19mm.wpr', 43.813045, 65.797253],
    ])('%s agrees with WinISD at 10 Hz', (file, watts, decibels) => {
        const {values} = loadControl(file).maxCurves(DEFAULT_GRID);
        if (values === null) throw new Error('Maximum curves did not run');
        const i = values.fs.indexOf(10);
        expect(i).toBeGreaterThanOrEqual(0);
        // The default circuit's excursion differs from WinISD's. Allow 4% in power
        // (the recorded controls differ by up to 3.35%) and 0.1 dB in SPL.
        expect(values.maxpwr[i]).toBeGreaterThanOrEqual(watts * 0.96);
        expect(values.maxpwr[i]).toBeLessThanOrEqual(watts * 1.04);
        expect(Math.abs(values.maxspl[i]! - decibels)).toBeLessThan(0.1);
    });

    it('retains the driver limits across the sweep when radiator Xmax is zero or blank', () => {
        const project = loadControl('0p1mm.wpr');
        const xmax = project.box.passiveRadiator.radiator.spec.Xmax_m;
        xmax.set(0);
        const zero = project.maxCurves(DEFAULT_GRID).values;
        xmax.clear();
        const blank = project.maxCurves(DEFAULT_GRID).values;
        if (zero === null || blank === null) throw new Error('Maximum curves did not run');
        expect(zero.fs[0]).toBe(10);
        expect(zero.maxpwr[0]).toBeCloseTo(42.831, 3);
        expect(zero.maxspl[0]).toBeCloseTo(65.846, 3);
        expect(blank).toEqual(zero);
    });
});
