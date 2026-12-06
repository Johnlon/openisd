/**
 * A project file cannot choose how many frequency points the charts compute: any `charts.N` it holds
 * is ignored, the app's own 400 points are used, and saving writes no `N`.
 */
import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {DEFAULT_SWEEP_POINTS} from '../../fields/defaults.js';
import {DEFAULT_GRID, loadProject} from '../fixtures/inputLimitsSweep.js';

const engine = createEngine();

function openedWithN(N: number): OpenISDProject {
  const session = loadProject('sealed').cloneSession();
  const saved = session.edited ?? session.saved;
  const text = JSON.stringify({...session, saved: {...saved, charts: {...saved.charts, N}}, edited: null});
  const result = OpenISDProject.fromOwprTextRepairing(text, engine);
  if (Array.isArray(result)) throw new Error(`the project did not open: ${result.join('; ')}`);
  return result.project;
}

describe('a project file asking for a sweep point count', () => {
  for (const N of [100000, -5, 1.5, 7]) {
    it(`charts.N = ${N} opens, the charts compute ${DEFAULT_SWEEP_POINTS + 1} points, and saving writes no N`, () => {
      const project = openedWithN(N);
      const result = project.sweep(DEFAULT_GRID);
      expect(result.issues).toEqual([]);
      expect(result.values?.fs.length).toBe(DEFAULT_SWEEP_POINTS + 1);
      expect(project.toOwprText()).not.toMatch(/"N"\s*:/);
    });
  }
});
