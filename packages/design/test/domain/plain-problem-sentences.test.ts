/**
 * The sentences a person reads for a bad value: one plain sentence naming the box by its on-screen label, the value and what
 * to do, with no formula and no internal name. A value the chart replaces with a working one says what the dashed curve is for.
 */
import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import type {OpenISDProjectJson} from '../../domain/openisdSchema.js';
import {DEFAULT_GRID, loadProject} from '../fixtures/inputLimitsSweep.js';
import type {ProjectName} from '../fixtures/inputLimitsSweep.js';

const engine = createEngine();

function opened(name: ProjectName, change: (record: OpenISDProjectJson) => OpenISDProjectJson): OpenISDProject {
  const session = loadProject(name).cloneSession();
  const text = JSON.stringify({...session, saved: change(session.edited ?? session.saved), edited: null}, null, 2);
  const result = OpenISDProject.fromOwprTextRepairing(text, engine);
  if (Array.isArray(result)) throw new Error(`the project did not open: ${result.join('; ')}`);
  return result.project;
}

const texts = (project: OpenISDProject): string[] => project.sweep(DEFAULT_GRID).issues.map(issue => issue.text);
const NO_JARGON = /\b(?:tempK|Cab|collapses|needs|state \w+ from)\b|[ρ²]/;

describe('an air temperature of 0 K', () => {
  it('is one plain sentence naming Temperature and its value, not the internal name', () => {
    const project = opened('sealed', r => ({...r, environment: {...r.environment, temperature_K: {state: 'E', value: 0}}}));
    const sweep = project.sweep(DEFAULT_GRID);
    expect(sweep.values).toBeNull();
    expect(sweep.issues.map(i => i.text)).toEqual(['Temperature must be greater than 0']);
  });
});

describe('a tuning frequency of 0 Hz', () => {
  it('a 6th-order bandpass names Tuning freq (Frc), its value and what to do', () => {
    const project = opened('bandpass6', r => ({...r, box: {...r.box, bandpass6: {...r.box.bandpass6,
      rear: {...r.box.bandpass6.rear, tuning_goal_hz: {state: 'E', value: 0}}}}}));
    const sentence = 'Tuning freq (Frc) must be greater than 0';
    expect(texts(project)).toContain(sentence);
    expect(project.box.bandpass6.chambers.rear.tuning_goal_hz.dq.map(i => i.text)).toContain(sentence);
    expect(texts(project).join(' ')).not.toMatch(/Tuning frequency must be greater than zero/);
  });

  it('a vented box names Tuning freq (Fb) and the dashed curve names the working tuning it is drawn from', () => {
    const project = opened('vented', r => ({...r, box: {...r.box, vented: {...r.box.vented,
      chamber: {...r.box.vented.chamber, tuning_goal_hz: {state: 'E', value: 0}},
      vent: {...r.box.vented.vent, length_m: undefined}}}}));
    const all = texts(project);
    expect(all).toContain('Tuning freq (Fb) must be greater than 0');
    expect(all.some(t => /^Tuning freq \(Fb\) is 0 Hz\. The dashed curve is for [\d.]+ Hz\. Change it to a number above 0\.$/.test(t))).toBe(true);
  });
});

describe('a value the chart replaces with a working one says what the dashed curve is for', () => {
  it('sealed leakage Ql 0', () => {
    const project = opened('sealed', r => ({...r, box: {...r.box, sealed: {...r.box.sealed, losses: {Ql: 0, Qa: 100}}}}));
    expect(texts(project)).toContain('Leakage Ql is 0. The dashed curve is for 10. Change it to a number above 0.');
  });

  it('absorption Qa -1 names its value', () => {
    const project = opened('sealed', r => ({...r, box: {...r.box, sealed: {...r.box.sealed, losses: {Ql: 10, Qa: -1}}}}));
    expect(texts(project)).toContain('Absorption Qa is -1. The dashed curve is for 100. Change it to a number above 0.');
  });

  it('series resistance -2 ohm', () => {
    const project = opened('sealed', r => ({...r, driverEmbedding: {...r.driverEmbedding, Rs_ohm: -2}}));
    expect(texts(project)).toContain('Series resistance is -2 Ω. The dashed curve is for 0 Ω. Change it to 0 or more.');
  });

  it('a negative added mass on a passive radiator', () => {
    const project = opened('passive radiator', r => ({...r, box: {...r.box, passiveRadiator: {...r.box.passiveRadiator,
      count: 1, addedMass_kg: {state: 'E', value: -0.01}}}}));
    expect(texts(project)).toContain('Added mass to cone is -10 g. The dashed curve is for 0 g. Change it to 0 or more.');
  });

  it('an ABC connecting port length of -1 cm', () => {
    const project = opened('abc', r => ({...r, box: {...r.box, abc: {...r.box.abc,
      intraVent: {...r.box.abc.intraVent, length_m: {state: 'E', value: -0.01}}}}}));
    expect(texts(project)).toContain('Vent length (connecting port) is -1 cm. The dashed curve is for 5 cm. Change it to a number above 0.');
  });

  it('a radiator figure of 0 beside others that give the charts', () => {
    const project = opened('passive radiator', r => r);
    project.box.passiveRadiator.radiator.spec.Cms_m_per_N.set(0);
    const warning = project.box.passiveRadiator.chartMechanics().warning;
    expect(warning).toMatch(/^Passive radiator Cms is 0 mm\/N\. The dashed curve is for the radiator's other figures\. Change it to a number above 0\.$/);
  });
});

describe('a passive-radiator box with a negative volume', () => {
  it('says the volume first, in one plain sentence, and no sentence has a formula', () => {
    const project = opened('passive radiator', r => ({...r, box: {...r.box, passiveRadiator: {...r.box.passiveRadiator,
      volume_m3: -0.001}}}));
    const sweep = project.sweep(DEFAULT_GRID);
    expect(sweep.values).toBeNull();
    expect(sweep.issues[0]?.text).toBe('Box volume must be greater than 0');
    for (const text of sweep.issues.map(i => i.text)) expect(text).not.toMatch(NO_JARGON);
  });

  it('a blank volume says it is blank, not a formula', () => {
    expect(engine.simulation.solveBoxParams('sealed', {}).issues[0]?.text)
      .toBe('Box volume is blank - enter a value above 0. Nothing that depends on it can be calculated until then.');
  });
});

describe('a value that cannot be calculated yet', () => {
  it('names what to enter, with no formula', () => {
    const issue = engine.issues.missingInputs('tuning_goal_hz', [{formula: 'a + b', required: ['Vb_m3'], missing: ['Vb_m3']}]);
    expect(issue.text).toBe("Tuning can't be calculated yet. Enter box volume (Vb).");
  });

  it('offers entry or calculation when vent area is the missing input for length', () => {
    const issue = engine.issues.missingInputs('length_m', [{formula: 'Helmholtz', required: ['area_m2'], missing: ['area_m2']}]);
    expect(issue.text).toBe("Vent length can't be calculated yet. Enter or calculate vent area.");
  });
});
