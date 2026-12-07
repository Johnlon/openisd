/**
 * Re has no usual-range bounds: a typed coil resistance below 0.1 ohm raises no range warning and no problem row,
 * while zero and negative values are still errors from the positive floor, with the box marked.
 */
import {describe, expect, it} from 'vitest';
import {NumberField} from '../../fields/field.js';
import {loadProject} from '../fixtures/inputLimitsSweep.js';

const rowsFor = (project: ReturnType<typeof loadProject>): string[] =>
  project.problems().filter(p => p.destinations.some(d => d.area === 'driver' && d.field === 'Re_ohm')
    && p.kind !== 'inconsistent-inputs').map(p => p.text);

describe('driver Re range', () => {
  it('Re 0.01 ohm is kept and raises no range row', () => {
    const project = loadProject('passive radiator');
    project.driver.specs.Re_ohm.set(0.01);
    expect(project.driver.specs.Re_ohm.value).toBe(0.01);
    expect(rowsFor(project)).toEqual([]);
  });

  it('Re 0.3 ohm (two 1 ohm coils in parallel) raises no range row', () => {
    const project = loadProject('passive radiator');
    project.driver.specs.Re_ohm.set(0.3);
    expect(rowsFor(project)).toEqual([]);
  });

  it.each([0, -2])('Re %s ohm is still an error row from the positive floor', value => {
    const project = loadProject('passive radiator');
    project.driver.specs.Re_ohm.set(value);
    expect(project.driver.specs.Re_ohm.value).toBe(value);
    const rows = project.problems().filter(p => p.severity === 'error'
      && p.destinations.some(d => d.area === 'driver' && d.field === 'Re_ohm'));
    expect(rows.length).toBe(1);
    expect(rows[0]!.text).toMatch(/^Re must be greater than 0$/);
    expect(NumberField.RE_OHM.floor).toBe('positive');
  });
});
