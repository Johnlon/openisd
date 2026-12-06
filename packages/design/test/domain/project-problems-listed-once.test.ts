/**
 * An out-of-range value is listed once in the project problems, as the sentence with its unit, never a second time
 * as a unitless range row.
 */
import {describe, expect, it} from 'vitest';
import {loadProject} from '../fixtures/inputLimitsSweep.js';


function rowsFor(project: ReturnType<typeof loadProject>, area: string, field: string): string[] {
  return project.problems().filter(p => p.destinations.some(d => d.area === area && d.field === field)).map(p => p.text);
}

describe('project problems list each out-of-range value once', () => {
  it('a passive-radiator count of 0 gives one row, the count sentence', () => {
    const project = loadProject('passive radiator');
    project.box.passiveRadiator.count.set(0);
    expect(rowsFor(project, 'enclosure', 'count')).toEqual(['Num. of PRs is 0. It must be at least 1. Pick 1 or more.']);
    expect(project.problems().some(p => p.text.includes('usual range'))).toBe(false);
  });

  it('a driver Mcost of -1 gives one row, the sentence with its unit', () => {
    const project = loadProject('passive radiator');
    project.driver.specs.Mcost_kg_per_s.set(-1);
    const rows = project.problems().filter(p => p.text.includes('Mcost')).map(p => p.text);
    expect(rows).toEqual(['Mcost is -1 kg/s. It must be greater than 0. Change it to a number above 0.']);
  });

  it('a usual-range issue with no other row for its box is kept, naming the unit', () => {
    const project = loadProject('passive radiator');
    project.driver.specs.BL_Tm.set(0.05);
    const rows = project.problems().filter(p => p.kind === 'out-of-range' && p.destinations.some(d => d.area === 'driver' && d.field === 'BL_Tm')).map(p => p.text);
    expect(rows).toEqual(['BL is 0.05 Tm, below the usual range for loudspeaker drivers (0.1–50 Tm).']);
  });
});
