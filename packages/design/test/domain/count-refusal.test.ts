/**
 * Every count a project holds (drivers, passive radiators, vents, voice coils) below 1 is refused: the charts are
 * not drawn, one sentence says which count and what to do, the count stays as the file states it, and picking a
 * legal count clears it. Nothing stands in for an illegal count.
 */
import {describe, expect, it} from 'vitest';
import type {OpenISDProject} from '../../domain/project/openISDProject.js';
import {DEFAULT_GRID, loadProject} from '../fixtures/inputLimitsSweep.js';

interface CountCase {
  readonly label: string;
  readonly project: () => OpenISDProject;
  readonly set: (project: OpenISDProject, value: number) => void;
  readonly read: (project: OpenISDProject) => number | null;
  readonly legal: number;
  readonly sentence: (value: number) => string;
}

const CASES: readonly CountCase[] = [
  {
    label: 'Num. of drivers', project: () => loadProject('sealed'), legal: 2,
    set: (p, v) => p.nDrivers.set(v), read: p => p.nDrivers.value,
    sentence: v => `Can't draw: Num. of drivers is ${v}. It must be at least 1. Pick 1 or more.`,
  },
  {
    label: 'Num. of PRs', project: () => loadProject('passive radiator'), legal: 2,
    set: (p, v) => p.box.passiveRadiator.count.set(v), read: p => p.box.passiveRadiator.count.value,
    sentence: v => `Can't draw: Num. of PRs is ${v}. It must be at least 1. Pick 1 or more.`,
  },
  {
    label: 'Number of vents', project: () => loadProject('vented'), legal: 2,
    set: (p, v) => p.box.vented.vent.count.set(v), read: p => p.box.vented.vent.count.value,
    sentence: v => `Can't draw: Number of vents is ${v}. It must be at least 1. Pick 1 or more.`,
  },
  {
    label: 'Voicecoils', project: () => loadProject('sealed'), legal: 2,
    set: (p, v) => p.driver.specs.numVC.set(v), read: p => p.driver.specs.numVC.value,
    sentence: v => `Can't draw: Voicecoils is ${v}. It must be greater than 0. Change it to a number above 0.`,
  },
];

describe.each(CASES)('$label below 1', ({project, set, read, legal, sentence}) => {
  it.each([0, -2])('%s is kept as stated and the charts are refused with one sentence', value => {
    const p = project();
    expect(p.sweep(DEFAULT_GRID).values).not.toBeNull();
    set(p, value);
    expect(read(p)).toBe(value);
    const swept = p.sweep(DEFAULT_GRID);
    expect(swept.values).toBeNull();
    expect(swept.issues.map(issue => issue.text)).toEqual([sentence(value)]);
    expect(p.sweepPlan(DEFAULT_GRID).kind).toBe('blocked');
  });

  it('a legal count clears the refusal and the charts draw', () => {
    const p = project();
    set(p, 0);
    expect(p.sweep(DEFAULT_GRID).values).toBeNull();
    set(p, legal);
    expect(read(p)).toBe(legal);
    expect(p.sweep(DEFAULT_GRID).values).not.toBeNull();
    expect(p.sweepPlan(DEFAULT_GRID).kind).toBe('ready');
  });
});
