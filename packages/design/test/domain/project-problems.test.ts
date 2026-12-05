import {describe, expect, it} from 'vitest';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import {dqProblemSeverity} from '../../domain/project/projectProblems.js';
import {createEngine} from '../../engine/Engine.js';
import {loadProject} from '../fixtures/inputLimitsSweep.js';

describe('project problems', () => {
  it.each([[80, 'note'], [75.01, 'note'], [75, 'caution'], [50, 'caution']])(
    'classifies a disagreement between %s and 100 as %s',
    (actual, severity) => {
      const {inconsistentInputs} = createEngine().issues;
      expect(dqProblemSeverity(inconsistentInputs('Fs_hz', ['Fs_hz'], 'Fs', 100, actual, 0))).toBe(severity);
    },
  );

  it('classifies zero drivers as an error', () => {
    const project = ProjectBuilder.empty(createEngine());
    project.nDrivers.set(0);
    const problem = project.problems().find(p => p.destinations[0]?.field === 'project.nDrivers');
    expect(problem?.severity).toBe('error');
  });

  it('finds a marked driver field and identifies its editor destination', () => {
    const project = ProjectBuilder.empty(createEngine());
    project.driver.specs.weight_kg.set(-1);
    expect(project.problems().some(problem => problem.destinations.some(d => d.area === 'driver' && d.field === 'weight_kg'))).toBe(true);
  });

  it('shows the chart vent area rounded in the unit named by the note', () => {
    const project = ProjectBuilder.empty(createEngine());
    project.box.boxType.set('vented');
    project.box.vented.vent.diameter_m.set(3);
    const problems = project.problems();
    const problem = problems.find(item => item.text.includes('charts use a vent area'));
    expect(problem?.text).toContain('The charts use a vent area of 70685.83 cm².');
  });

  it('finds the active box loss without including inactive box fields', () => {
    const project = ProjectBuilder.empty(createEngine());
    project.box.boxType.set('sealed');
    project.box.sealed.volume_m3.set(0.02);
    project.box.sealed.losses.Ql.set(0);
    project.box.vented.volume_m3.set(-1);
    expect(project.problems().some(problem => problem.destinations.some(d => d.area === 'box' && d.field === 'losses.whole.Ql'))).toBe(true);
    expect(project.problems().some(problem => problem.destinations.some(d => d.area === 'box' && d.field === 'volume'))).toBe(false);
  });
  it('keeps the numeric range sentence when a shared air note names the same field', () => {
    const project = ProjectBuilder.empty(createEngine());
    project.envTempK.set(410);
    project.envRoo_kg_per_m3.set(2);

    expect(project.envTempK.value).toBe(410);

    const problems = project.problems().filter(problem => problem.destinations.some(d => d.area === 'advanced' && d.field === 'temperature'));
    expect(problems.some(problem => problem.kind === 'inconsistent-inputs')).toBe(true);
    expect(problems.some(problem => problem.kind === 'numeric-entry'
      && problem.text === 'Temperature is 410 K. The usual range is 174.00 to 373.00 K.')).toBe(true);
  });

  it('keeps the vented tuning explanation without a duplicate numeric range note', () => {
    const project = loadProject('vented');
    const tuning = project.box.vented.tuning_goal_hz;
    tuning.set(2000);

    expect(tuning.value).toBe(2000);
    const problems = project.problems().filter(problem =>
      problem.destinations.some(d => d.area === 'enclosure' && d.field === 'Vent.tuning'));
    expect(problems.some(problem => problem.text.includes("This port can't reach that tuning."))).toBe(true);
    expect(problems.filter(problem => problem.kind === 'numeric-entry')).toHaveLength(0);
  });

  it('reports an unusual air setting on the Advanced page', () => {
    const project = ProjectBuilder.empty(createEngine());
    project.envTempK.set(410);
    expect(project.problems().some(problem => problem.destinations.some(d => d.area === 'advanced' && d.field === 'temperature'))).toBe(true);
  });

  it('does not add chart-only approximation notes to the problem list', () => {
    const project = ProjectBuilder.empty(createEngine());
    expect(project.problems().some(problem => problem.kind === 'approximate-charts')).toBe(false);
  });

  it.each([
    ['vented', 'Vent', (p: ReturnType<typeof ProjectBuilder.empty>) => p.box.vented.vent.length_m],
    ['bandpass4', 'Front', (p: ReturnType<typeof ProjectBuilder.empty>) => p.box.bandpass4.vents.front.length_m],
    ['bandpass6', 'Rear', (p: ReturnType<typeof ProjectBuilder.empty>) => p.box.bandpass6.vents.rear.length_m],
    ['abc', 'Intra', (p: ReturnType<typeof ProjectBuilder.empty>) => p.box.abc.vents.intra.length_m],
  ] as const)('reports a negative %s port length at its field', (boxType, portName, field) => {
    const project = ProjectBuilder.empty(createEngine());
    project.box.boxType.set(boxType);
    field(project).set(-0.01);
    const problem = project.problems().find(item => item.destinations.some(d => d.area === 'enclosure' && d.field === `${portName}.length_m`));
    expect(problem?.severity).toBe('error');
    expect(problem?.text).toMatch(/Vent length -1\.00 cm is below zero\. Enter a vent length greater than zero\./);
    expect(field(project).value).toBe(-0.01);
  });

});
