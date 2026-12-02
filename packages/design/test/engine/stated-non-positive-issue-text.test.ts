/**
 * A value stated at or below zero is not a missing value: the note about what could not be
 * calculated names the bad value, and never ends with an empty "(needs )".
 */
import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import type {SolverInput} from '../../engine/index.js';
import {fakeSolverField} from './testSolver.js';
import {REFERENCE_AIR} from '../fixtures/referenceAir.js';

const engine = createEngine();
const inp = (v: number | null): SolverInput => ({value: v, entered: v !== null});
const texts = (issues: readonly {readonly text: string}[]): string => issues.map(i => i.text).join(' | ');

describe('a tuning goal at or below zero with complete geometry', () => {
  for (const tuning of [0, -5]) {
    it(`vent, ${tuning} Hz: one note, about the tuning`, () => {
      const p = {
        tuning_goal_hz: fakeSolverField<number>(tuning), length_m: fakeSolverField<number>(null),
        Vb_m3: inp(0.03), area_m2: inp(0.002), count: inp(1), endCorrection_m: inp(0.732),
      };
      const issues = engine.vent.solve(p, REFERENCE_AIR);
      expect(texts(issues)).not.toContain('(needs )');
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({kind: 'inconsistent-inputs', target: 'tuning_goal_hz'});
      expect(p.length_m.value).toBeNull();
    });

    it(`passive radiator, ${tuning} Hz: one note, about the tuning`, () => {
      const p = {
        addedMass_kg: fakeSolverField<number>(null), tuning_goal_hz: fakeSolverField<number>(tuning),
        resonanceWithAddedMass_hz: fakeSolverField<number>(null), systemTuning_hz: fakeSolverField<number>(null),
        Vb_m3: inp(0.02), prMmd_kg: inp(0.01), prSd_m2: inp(0.0133), prCms_m_per_N: inp(0.0008), prNum: inp(1),
      };
      const issues = engine.pr.solve(p, REFERENCE_AIR);
      expect(texts(issues)).not.toContain('(needs )');
      expect(issues).toHaveLength(1);
      expect(issues[0]).toMatchObject({kind: 'inconsistent-inputs', target: 'tuning_goal_hz'});
      expect(p.addedMass_kg.value).toBeNull();
    });
  }

  it('vent, geometry missing as well: the missing geometry is still named', () => {
    const p = {
      tuning_goal_hz: fakeSolverField<number>(0), length_m: fakeSolverField<number>(null),
      Vb_m3: inp(0.03), area_m2: inp(null), count: inp(1), endCorrection_m: inp(0.732),
    };
    const missing = engine.vent.solve(p, REFERENCE_AIR).find(i => i.kind === 'missing-dependencies');
    expect(missing?.fields).toEqual(['length_m', 'area_m2']);
  });
});

describe('a radiator figure stated at zero', () => {
  const exact = {Fs_hz: 0, Qms: 0, Vas_m3: 0, Sd_m2: 0, Mms_kg: 0, Cms_m_per_N: 0, Rms_kg_per_s: 0};
  const stated = {Fs_hz: 30, Qms: 5, Vas_m3: 0.0048, Sd_m2: 0.0095, Mms_kg: null, Cms_m_per_N: null, Rms_kg_per_s: null};

  it('complete figures raise nothing', () => {
    expect(engine.pr.checkSpec(stated, exact, REFERENCE_AIR)).toEqual([]);
  });

  const cases = [
    {name: 'Qms', figures: {...stated, Qms: 0}, target: 'Rms_kg_per_s', field: 'Qms'},
    {name: 'Fs', figures: {...stated, Fs_hz: 0}, target: 'Mms_kg', field: 'Fs_hz'},
    {name: 'Sd', figures: {...stated, Sd_m2: 0}, target: 'Cms_m_per_N', field: 'Sd_m2'},
  ] as const;
  for (const {name, figures, target, field} of cases) {
    it(`${name} 0: the note names ${name} and its value, with no empty "(needs )"`, () => {
      const issues = engine.pr.checkSpec(figures, exact, REFERENCE_AIR).filter(i => i.target === target);
      expect(issues).toHaveLength(1);
      const issue = issues[0]!;
      expect(issue.text).not.toContain('(needs )');
      expect(issue.text).toMatch(new RegExp(`${name}\\)? is 0\\.`));
      expect(issue.fields).toEqual([target, field]);
      expect(issue.kind).toBe('result-refused');
    });
  }

  it('Qms 0: the note still says what the charts do meanwhile', () => {
    const text = texts(engine.pr.checkSpec({...stated, Qms: 0}, exact, REFERENCE_AIR));
    expect(text).toContain('Until then the charts take the radiator as lossless.');
  });
});
