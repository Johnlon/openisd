import {afterEach, describe, expect, it, vi} from 'vitest';
import {createSavedEntries} from '../src/repos/savedEntries.js';
import {createStorageBackup} from '../src/repos/storageBackup.js';
import {OPENISD_MY_DRIVERS_KEY, OPENISD_MY_PASSIVE_RADIATORS_KEY} from '../src/repos/storageKeys.js';
import {createLocalStorage, createMemoryStorage} from '../src/storage/keyValueStorage.js';
import {StoragePrefix} from '../src/storage/storagePrefix.js';

afterEach(() => vi.unstubAllGlobals());

describe.each([OPENISD_MY_DRIVERS_KEY, OPENISD_MY_PASSIVE_RADIATORS_KEY])('%s through browser storage', key => {
  const raw = '{"entries":[{"uuid":"old","record":"old"}]}';

  function setup(read: () => string, write: () => void) {
    vi.stubGlobal('localStorage', {getItem: read, setItem: write});
    return createSavedEntries(createLocalStorage(StoragePrefix.ROOT), {
      key, open: (record: unknown) => record, snapshot: record => record,
    }, createStorageBackup(createMemoryStorage(), () => 0));
  }

  it('distinguishes a failed read and never writes from it', () => {
    const write = vi.fn();
    const entries = setup(() => { throw new Error('Read blocked'); }, write);
    expect(entries.read()).toEqual({kind: 'unavailable'});
    expect(entries.upsert('new', undefined)).toBe('readFailed');
    expect(write).not.toHaveBeenCalled();
  });

  it.each([
    ['QuotaExceededError', 'storageFull'],
    ['SecurityError', 'writeFailed'],
  ])('reports a failed write after %s', (name, outcome) => {
    const entries = setup(() => raw, () => { throw new DOMException('Write blocked', name); });
    expect(entries.upsert('new', undefined)).toBe(outcome);
    expect(entries.exportRaw()).toBe(raw);
  });
});
