/**
 * Port tuning stated at or below zero: the charts use a working tuning. A saved port length that is a
 * calculated value supplies it like an entered one, and a port with a real missing-dependency issue keeps
 * that issue when another port of the same box has a tuning at or below zero.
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

describe('a port tuning at or below zero with a saved port length', () => {
  it('reports one invalid-value warning and one chart note for a tuning of 0 Hz', () => {
    const project = opened('vented', r => ({...r, box: {...r.box, vented: {
      ...r.box.vented,
      chamber: {...r.box.vented.chamber, tuning_goal_hz: {state: 'E', value: 0}},
      vent: {...r.box.vented.vent, length_m: undefined},
    }}}));

    const tuningNotes = project.sweep(DEFAULT_GRID).issues.filter(issue => /Tuning freq \(Fb\)/.test(issue.text));
    expect(tuningNotes).toHaveLength(2);
    expect(tuningNotes.filter(issue => issue.text.startsWith('Tuning freq (Fb) is 0 Hz. The dashed curve is for '))).toHaveLength(1);
    expect(tuningNotes.filter(issue => issue.text === 'Tuning freq (Fb) is 0 Hz. It must be greater than 0. Change it to a number above 0.')).toHaveLength(1);
  });

  it('a calculated saved length of 0.2 m supplies the tuning, as an entered one does', () => {
    const project = opened('vented', r => ({...r, box: {...r.box, vented: {
      ...r.box.vented,
      chamber: {...r.box.vented.chamber, tuning_goal_hz: {state: 'E', value: 0}},
      vent: {...r.box.vented.vent, length_m: {state: 'C', value: 0.2}},
    }}}));
    const fromLength = project.box.vented.vent.tuningIn_hz(project.box.vented.volume_m3.value);
    expect(fromLength).not.toBeNull();
    const plan = project.sweepPlan(DEFAULT_GRID);
    expect(plan.kind).toBe('ready');
    if (plan.kind === 'ready') expect(plan.job.sweep.Fb).toBeCloseTo(fromLength ?? NaN, 9);
  });

  it('keeps a saved 38 Hz tuning and -0.05 m entered length while charts use a usable port', () => {
    const project = opened('vented', r => ({...r, box: {...r.box, vented: {
      ...r.box.vented,
      chamber: {...r.box.vented.chamber, tuning_goal_hz: {state: 'C', value: 38}},
      vent: {...r.box.vented.vent, length_m: {state: 'E', value: -0.05}},
    }}}));

    expect(project.box.vented.tuning_goal_hz.value).toBe(38);
    expect(project.box.vented.tuning_goal_hz.entered).toBe(false);
    expect(project.box.vented.vent.length_m.value).toBe(-0.05);
    expect(project.box.vented.vent.length_m.entered).toBe(true);
    expect(project.box.vented.vent.length_m.dq).toContainEqual(expect.objectContaining({kind: 'result-refused', target: 'length_m'}));

    const plan = project.sweepPlan(DEFAULT_GRID);
    expect(plan.kind).toBe('ready');
    if (plan.kind === 'ready') {
      expect(plan.job.sweep.Fb).toBe(38);
      expect(plan.job.sweep.Leff).toBeGreaterThan(0);
    }
    expect(plan.kind === 'ready' && plan.job.issues).toContainEqual(expect.objectContaining({kind: 'approximate-charts', target: 'Fb'}));
    expect(project.sweep(DEFAULT_GRID).values).not.toBeNull();
  });
});

describe('a box with one port that cannot be sized and another with a tuning at or below zero', () => {
  it('a 6th-order bandpass keeps the rear port missing-dependency issue when the front tuning is 0 Hz', () => {
    const project = opened('bandpass6', r => ({...r, box: {...r.box, bandpass6: {...r.box.bandpass6,
      rear: {...r.box.bandpass6.rear, tuning_goal_hz: {state: 'E', value: 40}},
      rearVent: {...r.box.bandpass6.rearVent, length_m: undefined, diameter_m: {state: 'E', value: 0}},
      front: {...r.box.bandpass6.front, tuning_goal_hz: {state: 'E', value: 0}},
      frontVent: {...r.box.bandpass6.frontVent, length_m: undefined},
    }}}));
    const plan = project.sweepPlan(DEFAULT_GRID);
    expect(plan.kind).toBe('blocked');
    if (plan.kind === 'blocked') {
      expect(plan.issues).toContainEqual(expect.objectContaining({kind: 'missing-dependencies', target: 'length_m'}));
    }
  });
});

describe('invalid tuned port lengths', () => {
  it.each([
    ['bandpass6', 'rear', 'rearVent', 'Fr'],
    ['bandpass6', 'front', 'frontVent', 'Ff'],
    ['abc', 'rear', 'rearVent', 'Fr'],
    ['abc', 'front', 'frontVent', 'Ff'],
  ] as const)('warns on the chart about a saved negative %s %s length with usable tuning', (type, chamber, port, target) => {
    const project = opened(type, record => {
      const box = record.box[type];
      return {...record, box: {...record.box, [type]: {...box,
        [chamber]: {...box[chamber], tuning_goal_hz: {state: 'E', value: 40}},
        [port]: {...box[port], length_m: {state: 'E', value: -0.01}},
      }}};
    });
    const {length_m} = project.box[type].vents[chamber];
    expect(length_m.value).toBe(-0.01);
    expect(length_m.dq).toContainEqual(expect.objectContaining({target: 'length_m'}));
    const {values, issues} = project.sweep(DEFAULT_GRID);
    expect(values).not.toBeNull();
    const warning = issues.find(issue => issue.kind === 'approximate-charts' && issue.target === target);
    expect(warning?.text).toMatch(/^Vent length is -1 cm\. The dashed curve is for the port length that gives [\d.]+ Hz\. Change it to 0 or more\.$/);
  });

  it.each([
    ['vented', 'Vent'],
    ['bandpass4', 'Front'],
    ['bandpass6', 'Rear'],
    ['bandpass6', 'Front'],
    ['abc', 'Rear'],
    ['abc', 'Front'],
  ] as const)('marks, counts and blocks on a calculated zero length for %s %s', (type, name) => {
    const project = loadProject(type);
    const port = project.box.ventPortsOf(type).find(vent => vent.name === name);
    if (!port?.tuning_goal_hz) throw new Error('Expected a tuned port');
    const volume = name === 'Front' ? project.box.frontVolumeOf(type)?.value : project.box.volumeOf(type).value;
    if (volume == null) throw new Error('Expected a chamber volume');
    const vent = port.vent;
    vent.shape.set('round');
    vent.diameter_m.set(0.125);
    const area = vent.area_m2.value;
    if (area === null) throw new Error('Expected a port area');
    const tuning = 40;
    // The diameter is an exact power of two, so the end correction cancels the raw length exactly.
    const uncorrected = engine.vent.lengthForTuning(volume, tuning, area, vent.count.value, project.air, 0);
    vent.endCorrection_m.set(uncorrected / 0.125);
    port.tuning_goal_hz.set(tuning);

    expect(vent.length_m.calculated).toBe(true);
    expect(vent.length_m.value).toBe(0);
    expect(vent.length_m.dq.map(issue => issue.text).join(' ')).toMatch(/zero port length/i);
    const destination = {area: 'enclosure', field: `${name}.length_m`};
    const destinations = [
      destination,
      ...(name === 'Rear' ? [{area: 'box', field: 'rearTuning'}] : []),
      {area: 'enclosure', field: `${name}.tuning`},
    ];
    const problems = project.problems().filter(problem => problem.destinations.some(d => d.field === destination.field));
    expect(problems).toHaveLength(1);
    expect(problems[0]?.destinations).toEqual(destinations);
    expect(problems[0]?.text).toMatch(/zero port length/i);
    const plan = project.sweepPlan(DEFAULT_GRID);
    expect(plan.kind).toBe('blocked');
    if (plan.kind === 'blocked') {
      const issue = plan.issues.find(issue => 'target' in issue && issue.target === 'length_m');
      expect(issue?.text).toMatch(/zero port length/i);
    }
  });
});
