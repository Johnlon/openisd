/**
 * Export all projects says so when a saved project could not be read and was left out of the
 * file: the count in "Exported N projects" alone hid that one was missing.
 */
import {afterEach, describe, expect, it, vi} from 'vitest';
import {ref} from 'vue';
import {createEngine} from '@openisd/design/engine';
import {ProjectBuilder} from '@openisd/design';
import {createFileOpen, createFileStorage, createMemoryStorage, OPENISD_PROJECTS_KEY} from '@openisd/persistence';
import type {Logging} from '../../src/logging/flash.js';
import {createApplicationIO} from '../../src/logic/applicationIO.js';
import {DesignFiles} from '../../src/logic/fileImportExport.js';
import type {ConfirmPort, ConfirmRequest} from '../../src/logic/confirmPort.js';
import {createAppStateFixture} from '../fixtures/appStateFixture.js';
import {backupRepoOn, exportedFilesOn, projectRepoOn, storageUsageOn} from '../fixtures/repoOn.js';

afterEach(() => vi.unstubAllGlobals());

function exporting(unreadable: number) {
  const downloaded: string[] = [];
  vi.stubGlobal('URL', {createObjectURL: () => 'blob:x', revokeObjectURL: () => {}});
  vi.stubGlobal('Blob', class { constructor(parts: unknown[]) { downloaded.push(String(parts[0])); } });
  vi.stubGlobal('document', {createElement: (_tag: string) => ({href: '', download: '', click: () => {}})});
  vi.useFakeTimers();

  const {appState, presentation} = createAppStateFixture();
  const engine = createEngine();
  const storage = createMemoryStorage();
  const repo = projectRepoOn(engine, createFileStorage(), storage, 'http://localhost');
  const good = ProjectBuilder.empty(engine);
  good.name.set('probe-252525');
  good.save();
  expect(repo.saveToStorage(good).kind).toBe('saved');
  const stored: unknown = JSON.parse(storage.get(OPENISD_PROJECTS_KEY) ?? '');
  if (typeof stored !== 'object' || stored === null || !('entries' in stored) || !Array.isArray(stored.entries)) throw new Error('the saved list must read');
  const entries: unknown[] = stored.entries;
  for (let i = 0; i < unreadable; i++) entries.push({id: `bad-${i}`, text: '{"not":"a project"}', modified: '2026-01-01T00:00:00.000Z'});
  storage.set(OPENISD_PROJECTS_KEY, JSON.stringify({entries}));

  const asked: ConfirmRequest[] = [];
  const confirmPort: ConfirmPort = {ask: request => { asked.push(request); return Promise.resolve(true); }};
  const logging: Logging = {message: ref(''), flash: vi.fn()};
  const io = createApplicationIO({
    engine, logging, fileStorage: createFileStorage(), fileOpen: createFileOpen(), projectRepo: repo,
    files: new DesignFiles(engine, repo, exportedFilesOn()), backup: backupRepoOn(createMemoryStorage()),
    storageUsage: storageUsageOn(createMemoryStorage()), confirmPort, appState, presentation,
  });
  io.exportProjectsArchive();
  vi.useRealTimers();
  return {downloaded, asked, flash: logging.flash};
}

describe('Export all projects', () => {
  it('says how many saved projects could not be read and are not in the file', () => {
    const {downloaded, asked, flash} = exporting(2);

    expect(downloaded).toHaveLength(1);
    expect(downloaded[0]).toContain('probe-252525');
    expect(asked[0]?.message).toMatch(/^Exported 1 project to /);
    expect(flash).toHaveBeenCalledWith('2 saved projects could not be read and are not in the exported file');
  });

  it('says it for one project in the singular', () => {
    expect(exporting(1).flash).toHaveBeenCalledWith('1 saved project could not be read and is not in the exported file');
  });

  it('says nothing more when every saved project was exported', () => {
    const {asked, flash} = exporting(0);

    expect(asked[0]?.message).toMatch(/^Exported 1 project to /);
    expect(flash).not.toHaveBeenCalled();
  });
});
