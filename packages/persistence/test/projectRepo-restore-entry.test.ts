/** A save whose follow-up step is refused can be undone: the saved entry goes back as it was, text and stamp. */
import {describe, expect, it} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import type {FileStorage} from '../src/storage/fileStorage.js';
import {createMemoryStorage} from '../src/storage/keyValueStorage.js';
import {OPENISD_PROJECTS_KEY} from '../src/repos/storageKeys.js';
import {projectRepoOn} from './fixtures/repoOn.js';
import {goodProjectText} from './fixtures/projectTexts.js';

const noFiles: FileStorage = {
  save: () => { throw new Error('unused'); }, saveAs: () => { throw new Error('unused'); },
  openFileName: () => null, forget: () => { throw new Error('unused'); },
};
const TEXT_A = goodProjectText('A');
const TEXT_Z = goodProjectText('Z');
const TEXT_EDITED = goodProjectText('Edited');
const NOW = '2026-01-01T00:00:00.000Z';

describe('restoreStoredEntry', () => {
  it('puts a saved entry back with its earlier text and stamp', () => {
    const storage = createMemoryStorage();
    storage.set(OPENISD_PROJECTS_KEY, JSON.stringify({entries: [{id: 'a', text: TEXT_A, modified: NOW}]}));
    const repo = projectRepoOn(createEngine(), noFiles, storage, 'http://localhost');
    const before = repo.storedEntryOf('a');
    expect(before).toEqual({id: 'a', text: TEXT_A, modified: NOW});
    storage.set(OPENISD_PROJECTS_KEY, JSON.stringify({entries: [{id: 'a', text: TEXT_EDITED, modified: '2026-02-02T00:00:00.000Z'}]}));
    expect(repo.restoreStoredEntry(before!)).toBe('done');
    expect(repo.storedEntryOf('a')).toEqual(before);
  });
  it('reports notStored when no entry has the id', () => {
    const repo = projectRepoOn(createEngine(), noFiles, createMemoryStorage(), 'http://localhost');
    expect(repo.restoreStoredEntry({id: 'z', text: TEXT_Z, modified: NOW})).toBe('notStored');
  });
});
