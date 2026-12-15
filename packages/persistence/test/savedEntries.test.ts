import { describe, expect, it } from 'vitest';
import { createSavedEntries } from '../src/repos/savedEntries.js';
import { OPENISD_MY_DRIVERS_KEY, OPENISD_MY_PASSIVE_RADIATORS_KEY } from '../src/repos/storageKeys.js';
import { createMemoryStorage } from '../src/storage/keyValueStorage.js';
import { createStorageBackup } from '../src/repos/storageBackup.js';

const FIXED_NOW = new Date(2026, 9, 13, 21, 5, 0).getTime();

function setupDriver(initialData: Record<string, string> = {}) {
  const storage = createMemoryStorage(initialData);
  const backup = createStorageBackup(storage, () => FIXED_NOW);
  const entries = createSavedEntries<unknown>(
    storage,
    { key: OPENISD_MY_DRIVERS_KEY, open: r => r, snapshot: v => v },
    backup,
  );
  return { storage, backup, entries };
}

function setupPr(initialData: Record<string, string> = {}) {
  const storage = createMemoryStorage(initialData);
  const backup = createStorageBackup(storage, () => FIXED_NOW);
  const entries = createSavedEntries<unknown>(
    storage,
    { key: OPENISD_MY_PASSIVE_RADIATORS_KEY, open: r => r, snapshot: v => v },
    backup,
  );
  return { storage, backup, entries };
}

describe('savedEntries', () => {
  it.each([
    { operation: 'add', write: (entries: ReturnType<typeof setupDriver>['entries']) => entries.upsert('new', undefined), failure: 'readFailed' },
    { operation: 'update', write: (entries: ReturnType<typeof setupDriver>['entries']) => entries.upsert('new', 'old'), failure: 'readFailed' },
    { operation: 'replace all', write: (entries: ReturnType<typeof setupDriver>['entries']) => entries.replaceAll(['new']), failure: 'readFailed' },
    { operation: 'remove', write: (entries: ReturnType<typeof setupDriver>['entries']) => entries.remove('old'), failure: 'readFailed' },
    { operation: 'remove broken', write: (entries: ReturnType<typeof setupDriver>['entries']) => entries.removeBroken(0), failure: 'readFailed' },
    { operation: 'delete all', write: (entries: ReturnType<typeof setupDriver>['entries']) => entries.deleteAll(), failure: 'readFailed' },
  ])('refuses to $operation when reading the saved list throws', ({ write, failure }) => {
    const raw = JSON.stringify({ entries: [{ uuid: 'old', record: 'old' }, 'broken'] });
    const { storage, entries } = setupDriver({ [OPENISD_MY_DRIVERS_KEY]: raw });
    const get = storage.get;
    storage.get = key => {
      if (key === OPENISD_MY_DRIVERS_KEY) throw new Error('storage read failed');
      return get(key);
    };

    expect(entries.read()).toEqual({ kind: 'unavailable' });
    const result = write(entries);
    storage.get = get;

    expect.soft(entries.exportRaw()).toBe(raw);
    expect(result).toBe(failure);
  });

  it('determines kind from storage key', () => {
    const { entries: driverEntries } = setupDriver();
    expect(driverEntries.kind).toBe('driver');

    const { entries: prEntries } = setupPr();
    expect(prEntries.kind).toBe('pr');
  });

  it('reads empty entries when key is absent', () => {
    const { entries } = setupDriver();
    const read = entries.read();
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.entries).toHaveLength(0);
    expect(read.broken).toHaveLength(0);
  });

  it('reads stored entries when present', () => {
    const record = { brand: 'Scan-Speak', model: '18W' };
    const { entries } = setupDriver({
      [OPENISD_MY_DRIVERS_KEY]: JSON.stringify({
        entries: [{ uuid: 'd-1', record }],
      }),
    });
    const read = entries.read();
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.entries).toHaveLength(1);
    expect(read.entries[0]).toEqual({ uuid: 'd-1', value: record });
  });

  it('returns unreadable when stored JSON is invalid', () => {
    const { entries } = setupDriver({
      [OPENISD_MY_DRIVERS_KEY]: 'corrupt-not-json',
    });
    const read = entries.read();
    expect(read.kind).toBe('unreadable');
  });

  it('upsert mints fresh uuid when none provided', () => {
    const { entries } = setupDriver();
    const res = entries.upsert({ brand: 'Peerless' }, undefined);
    if (typeof res === 'string') throw new Error(`Expected a saved entry, got ${res}`);
    expect(res.overwrote).toBe(false);
    expect(res.uuid).toBeDefined();

    const read = entries.read();
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.entries).toHaveLength(1);
    expect(read.entries[0].uuid).toBe(res.uuid);
  });

  it('upsert overwrites existing entry by uuid and guards write with backup', () => {
    const { storage, entries } = setupDriver({
      [OPENISD_MY_DRIVERS_KEY]: JSON.stringify({
        entries: [{ uuid: 'd-1', record: { brand: 'Old' } }],
      }),
    });
    const res = entries.upsert({ brand: 'Updated' }, 'd-1');
    expect(res).toEqual({ uuid: 'd-1', overwrote: true });

    const read = entries.read();
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.entries).toHaveLength(1);
    expect(read.entries[0].value).toEqual({ brand: 'Updated' });

    const hasBackup = storage.keys().some(k => k.startsWith('openisd_backup_'));
    expect(hasBackup).toBe(true);
  });

  it('removeById deletes entry by uuid and guards write with backup', () => {
    const { storage, entries } = setupDriver({
      [OPENISD_MY_DRIVERS_KEY]: JSON.stringify({
        entries: [{ uuid: 'd-1', record: { brand: 'Old' } }],
      }),
    });
    const res = entries.removeById('d-1');
    expect(res).toBe('done');

    const read = entries.read();
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') return;
    expect(read.entries).toHaveLength(0);

    const hasBackup = storage.keys().some(k => k.startsWith('openisd_backup_'));
    expect(hasBackup).toBe(true);
  });

  it('removeById refuses when uuid is absent from slots', () => {
    const { entries } = setupDriver();
    expect(entries.removeById('d-missing')).toBe('refused');
    expect(entries.removeById('')).toBe('refused');
  });

  // A stored element that is not a {uuid, record} slot was listed as broken, with Export offered, and then
  // deleted by the next save of anything else.
  it('keeps a malformed stored element through later writes: it is still listed as broken and still in the store', () => {
    const malformed = { brand: 'Probe', model: 'probe-191919' };
    const { storage, entries } = setupDriver({
      [OPENISD_MY_DRIVERS_KEY]: JSON.stringify({ entries: [{ uuid: 'd-1', record: { brand: 'A' } }, malformed, 'probe-202020'] }),
    });
    const before = entries.read();
    if (before.kind !== 'ok') throw new Error('the bucket must read');
    expect(before.broken.map(b => b.label)).toEqual(['Probe probe-191919', '(unnamed entry)']);

    const added = entries.upsert({ brand: 'B' }, undefined);
    if (typeof added === 'string') throw new Error(`Expected a saved entry, got ${added}`);
    expect(typeof added.uuid).toBe('string');
    expect(entries.remove('d-1')).toBe('done');

    const after = entries.read();
    if (after.kind !== 'ok') throw new Error('the bucket must read');
    expect(after.entries.map(e => e.value)).toEqual([{ brand: 'B' }]);
    expect(after.broken.map(b => b.raw)).toEqual(before.broken.map(b => b.raw));
    expect(storage.get(OPENISD_MY_DRIVERS_KEY)).toContain('probe-191919');
    expect(storage.get(OPENISD_MY_DRIVERS_KEY)).toContain('probe-202020');
  });

  it('removeBroken removes the one malformed element asked for and keeps the other', () => {
    const { entries } = setupDriver({
      [OPENISD_MY_DRIVERS_KEY]: JSON.stringify({ entries: [{ brand: 'Probe', model: 'probe-212121' }, 'probe-222222'] }),
    });

    expect(entries.removeBroken(0)).toBe('done');

    const after = entries.read();
    if (after.kind !== 'ok') throw new Error('the bucket must read');
    expect(after.broken.map(b => b.raw)).toEqual(['"probe-222222"']);
  });
});
