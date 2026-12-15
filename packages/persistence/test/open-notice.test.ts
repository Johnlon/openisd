/**
 * A stored project opens as its text states it (here a passive-radiator count of 0): nothing is repaired on load,
 * so no repair is reported by any way of opening it.
 */
import {describe, expect, it, vi} from 'vitest';
import {createProjectRepo, type ProjectRepairReport} from '../src/repos/projectRepo.js';
import type {FileStorage} from '../src/storage/fileStorage.js';
import {createMemoryStorage} from '../src/storage/keyValueStorage.js';
import {OPENISD_OPEN_SESSIONS_KEY, OPENISD_PROJECTS_KEY} from '../src/repos/storageKeys.js';
import {ProjectBuilder} from '@openisd/design';
import {createEngine} from '@openisd/design/engine';
import {goldenText} from './fixtures/goldens.js';
import {backupOn, exportedFilesOn} from './fixtures/repoOn.js';

const engine = createEngine();

const noFiles: FileStorage = {
  save: () => { throw new Error('no test here writes a file'); },
  saveAs: () => { throw new Error('no test here writes a file'); },
  openFileName: () => null,
  forget: () => { throw new Error('no test here writes a file'); },
};

/** A saved project named `name` whose stored text holds a passive-radiator count of 0. */
function zeroPrCountText(name: string): {id: string; text: string} {
  const p = ProjectBuilder.empty(engine);
  p.name.set(name);
  p.save();
  const session = p.cloneSession();
  return {id: session.id, text: JSON.stringify({...session, saved: {...session.saved, box: {...session.saved.box, boxType: 'box-passive-radiator', passiveRadiator: {...session.saved.box.passiveRadiator, count: 0}}}})};
}

/** The same project with a series resistance of -2 Ω, which opening leaves as the file states it. */
function minusTwoOhmText(name: string): {id: string; text: string} {
  const p = ProjectBuilder.empty(engine);
  p.name.set(name);
  p.save();
  const session = p.cloneSession();
  return {id: session.id, text: JSON.stringify({...session, saved: {...session.saved, driverEmbedding: {...session.saved.driverEmbedding, Rs_ohm: -2}}})};
}

function repoOver(seed: Record<string, string>, onRepaired: (report: ProjectRepairReport) => void) {
  const storage = createMemoryStorage(seed);
  return createProjectRepo(engine, noFiles, storage, 'http://localhost', backupOn(storage), exportedFilesOn(), onRepaired, () => undefined);
}

describe('a stored project opens as its text states it and reports no repair (QO972)', () => {
  it('restoring the open projects at start-up keeps a passive-radiator count of 0 and reports nothing', () => {
    const {id, text} = zeroPrCountText('old build');
    const told = vi.fn<(report: ProjectRepairReport) => void>();
    const session = repoOver({[OPENISD_OPEN_SESSIONS_KEY]: JSON.stringify({entries: [{id, text, modified: '', traceHidden: false}], focusedId: id})}, told)
      .loadOpenProjects();
    if (session === null || Array.isArray(session)) throw new Error('expected a session');
    expect(session.projects[0]?.box.passiveRadiator.count.value).toBe(0);
    expect(session.projects[0]?.box.passiveRadiator.countDq).toEqual([expect.stringContaining('Num. of PRs')]);
    expect(told).not.toHaveBeenCalled();
  });

  it('opening a saved project from the projects list keeps the count of 0 and reports nothing', () => {
    const {id, text} = zeroPrCountText('saved one');
    const told = vi.fn<(report: ProjectRepairReport) => void>();
    const repo = repoOver({[OPENISD_PROJECTS_KEY]: JSON.stringify({version: 1, entries: [{id, text, modified: '2026-01-01T00:00:00Z'}]})}, told);
    expect(repo.listStoredProjects()).toHaveLength(1);
    const project = repo.loadStoredProject(id);
    if (project === null || Array.isArray(project)) throw new Error('expected a project');
    expect(project.box.passiveRadiator.count.value).toBe(0);
    expect(told).not.toHaveBeenCalled();
  });

  it('File > Open keeps the count of 0 and hands its caller no repair', () => {
    const {text} = zeroPrCountText('a file');
    const told = vi.fn<(report: ProjectRepairReport) => void>();
    const project = repoOver({}, told).readProjectText(text);
    if (Array.isArray(project)) throw new Error(project.join('; '));
    expect(project.box.passiveRadiator.count.value).toBe(0);
    expect(told).not.toHaveBeenCalled();
  });

  it('a backup or archive entry read as project text (restore) keeps the count of 0 and reports nothing', () => {
    const {text} = zeroPrCountText('restored');
    const told = vi.fn<(report: ProjectRepairReport) => void>();
    const project = repoOver({}, told).readProjectText(text);
    if (Array.isArray(project)) throw new Error(project.join('; '));
    expect(project.box.passiveRadiator.count.value).toBe(0);
    expect(told).not.toHaveBeenCalled();
  });

  it('a stored project whose series resistance is -2 Ω opens with -2 Ω and reports nothing (QO972)', () => {
    const {id, text} = minusTwoOhmText('negative rs');
    const told = vi.fn<(report: ProjectRepairReport) => void>();
    const repo = repoOver({[OPENISD_PROJECTS_KEY]: JSON.stringify({version: 1, entries: [{id, text, modified: '2026-01-01T00:00:00Z'}]})}, told);
    const project = repo.loadStoredProject(id);
    if (project === null || Array.isArray(project)) throw new Error('expected a project');
    expect(project.Rs_ohm.value).toBe(-2);
    expect(told).not.toHaveBeenCalled();
  });
});

it.each([5, 6])('opens a layout-%i project with the current chart calculation and without repairs', layout => {
  const dump: unknown = JSON.parse(goldenText('one-project', `dump-layout-${layout}.json`));
  if (typeof dump !== 'object' || dump === null || !('openisd_state' in dump) || typeof dump.openisd_state !== 'string') {
    throw new Error('expected the layout fixture to contain an OpenISD project');
  }
  const told = vi.fn<(report: ProjectRepairReport) => void>();
  const project = repoOver({}, told).readProjectText(dump.openisd_state);
  if (Array.isArray(project)) throw new Error(project.join('; '));
  expect(project.box.sealed.resonance_hz.value).toBeCloseTo(67.53, 2);
  // The golden dump stores this Qtc; opening must give it back unchanged.
  expect(project.box.sealed.q_tc.value).toBe(0.7101774159567577);
  expect(told).not.toHaveBeenCalled();
});
