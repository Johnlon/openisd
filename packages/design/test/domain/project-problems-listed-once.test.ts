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
    expect(rowsFor(project, 'enclosure', 'count')).toEqual(['Num. of PRs must be at least 1']);
    expect(project.problems().some(p => p.text.includes('usual range'))).toBe(false);
  });

  it('a driver Mcost of -1 gives one row, the sentence with its unit', () => {
    const project = loadProject('passive radiator');
    project.driver.specs.Mcost_kg_per_s.set(-1);
    const rows = project.problems().filter(p => p.text.includes('Mcost')).map(p => p.text);
    expect(rows).toEqual(['Mcost must be greater than 0']);
  });

  it('a usual-range issue with no other row for its box is kept, naming the unit', () => {
    const project = loadProject('passive radiator');
    project.driver.specs.BL_Tm.set(0.05);
    const rows = project.problems().filter(p => p.kind === 'out-of-range' && p.destinations.some(d => d.area === 'driver' && d.field === 'BL_Tm')).map(p => p.text);
    expect(rows).toEqual(['BL is 0.05 Tm, below the usual range for loudspeaker drivers (0.1–50 Tm).']);
  });

  // TASK-3180: Mmd 0, -1 g and 1000 g each gave the fault in two wordings; each is now one row.
  it.each([
    [0, 'Mmd must be greater than 0'],
    [-0.001, 'Mmd must be greater than 0'],
    [1, 'Driver: Sd: Mms differs by 97.1%. Using Mmd and Sd gives 1001.05 g. The box shows 28.81 g. Fix any incorrect value. To recalculate a value from the remaining inputs, empty its box.'],
  ])('a driver Mmd of %s kg is one row', (mmd_kg, text) => {
    const project = loadProject('passive radiator');
    project.driver.specs.Mmd_kg.set(mmd_kg);
    const rows = project.problems().filter(p => /\bMmd\b/.test(p.text) || p.destinations.some(d => d.field === 'Mmd_kg')).map(p => p.text);
    expect(rows).toEqual([text]);
  });
});
