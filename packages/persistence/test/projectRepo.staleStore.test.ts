import {describe, expect, it} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import {OpenISDProject, ProjectBuilder} from '@openisd/design';
import {createProjectRepo} from '../src/repos/projectRepo.js';
import {createStorageBackup} from '../src/repos/storageBackup.js';
import {createMemoryStorage} from '../src/storage/keyValueStorage.js';
import type {FileStorage} from '../src/storage/fileStorage.js';
import {createStampedStore} from '../src/repos/stampedStore.js';
import {createBuildStamp} from '../src/repos/buildStamp.js';
import {OPENISD_PROJECTS_KEY, OPENISD_STORAGE_LAYOUT_KEY} from '../src/repos/storageKeys.js';
import {createExportedFiles} from '../src/repos/exportedFile.js';
import {APP_RULES, projectRepoOn} from './fixtures/repoOn.js';

const engine = createEngine();
const noFiles: FileStorage = {
  save: () => { throw new Error('file save not used'); },
  saveAs: () => { throw new Error('file save not used'); },
  openFileName: () => null,
  forget: () => { throw new Error('file save not used'); },
};

function project(name: string): OpenISDProject {
  const value = ProjectBuilder.empty(engine);
  value.name.set(name);
  value.save();
  return value;
}

describe('saving from an older tab', () => {
  it('keeps the newer build project list when the old tab saves', () => {
    const raw = createMemoryStorage({[OPENISD_STORAGE_LAYOUT_KEY]: String(APP_RULES.layout)});
    const newer = projectRepoOn(engine, noFiles, raw, 'http://localhost');
    expect(newer.saveToStorage(project('Newer project'))).toEqual({kind: 'saved'});
    const newerList = raw.get(OPENISD_PROJECTS_KEY);

    const oldTabStorage = createStampedStore(raw, {layout: APP_RULES.layout - 1, build: createBuildStamp('v20260301T040506Z')}, false);
    const oldTabRepo = createProjectRepo(
      engine, noFiles, oldTabStorage, 'http://localhost', createStorageBackup(raw, () => 1, oldTabStorage),
      createExportedFiles(APP_RULES), () => undefined, () => undefined,
    );

    expect(oldTabRepo.saveToStorage(project('Old tab edit')).kind).toBe('failed');

    expect(raw.get(OPENISD_PROJECTS_KEY)).toBe(newerList);
    expect(newer.listStoredProjects().map(entry => entry.name)).toEqual(['Newer project']);
  });
});
