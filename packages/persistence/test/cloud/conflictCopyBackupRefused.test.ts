import { describe, it, expect } from 'vitest';
import { DeviceName, bodyHashOf, type DocId } from '@openisd/design/cloud';
import type { KeyValueStorage } from '../../src/storage/keyValueStorage.js';
import { createSyncLedger } from '../../src/cloud/syncLedger.js';
import type { CloudRun, VersionStore } from '../../src/cloud/cloudStore.js';
import { FakeCloudStore } from './fakeCloudStore.js';
import { FakeLocalDocs } from './fakeLocalDocs.js';
import type { LocalDoc, PreparedConflict } from '../../src/cloud/localDocs.js';
import type { StorageBackup, Guarded, BackupResult, PreRepairCopy, BackupInfo, RefusedCopy, RefusedCopyRecord } from '../../src/repos/storageBackup.js';
import type { BackupReason } from '../../src/repos/storageSnapshot.js';
import { createSyncEngine } from '../../src/cloud/syncEngine.js';

class MemoryStorage implements KeyValueStorage {
  private data = new Map<string, string>();
  get(key: string) { return this.data.get(key) ?? null; }
  set(key: string, value: string) { this.data.set(key, value); }
  remove(key: string) { this.data.delete(key); }
  watch() { return () => {}; }
  keys() { return Array.from(this.data.keys()); }
}

/** A backup that refuses (the device has no room for it) until `room` is set. */
class SpaceBackup implements StorageBackup {
  room = false;
  guard<T>(_reason: BackupReason, destructive: () => T): Guarded<T> {
    return this.room ? { kind: 'ran', value: destructive() } : { kind: 'refused', shortfall: { copyChars: 10, storeChars: 5 } };
  }
  take(): BackupResult { return { kind: 'nothingToBackUp' }; }
  list(): BackupInfo[] { return []; }
  read(): string | null { return null; }
  discard(): boolean { return false; }
  keepPreRepairCopy(): void { /* none kept */ }
  preRepairCopies(): PreRepairCopy[] { return []; }
  readPreRepairCopy(): string | null { return null; }
  discardCopy(): boolean { return false; }
  discardAll(): number { return 0; }
  write(): boolean { return true; }
  refuse(): boolean { return true; }
  refusedCopies(): RefusedCopy[] { return []; }
  readRefused(): RefusedCopyRecord | null { return null; }
  discardRefused(): boolean { return false; }
}

/** Every conflict copy gets a new id, as the app's do (a fresh uuid per copy). */
class FreshIdDocs extends FakeLocalDocs {
  private made = 0;
  override prepareConflictCopy(doc: LocalDoc, from: DeviceName, at_ms: number): PreparedConflict | null {
    const prepared = super.prepareConflictCopy(doc, from, at_ms);
    if (prepared === null) return null;
    const fresh: DocId = { kind: 'project', uuid: `copy-${++this.made}` };
    return {
      copy: { ...prepared.copy, id: fresh },
      kept: prepared.kept,
      save: () => {
        const result = prepared.save();
        const saved = this.docs.at(-1);
        if (result === 'done' && saved !== undefined) this.docs[this.docs.length - 1] = { ...saved, id: fresh };
        return result;
      },
    };
  }
}

const unusedVersions: VersionStore = {
  append: () => Promise.reject(new Error('versions are not used here')),
  list: () => Promise.reject(new Error('versions are not used here')),
  read: () => Promise.reject(new Error('versions are not used here')),
};

/** A store whose runs are bound to an account, as the Drive store's are in production. */
class BoundCloud extends FakeCloudStore {
  captureRun() {
    const run: CloudRun = { cloud: new Proxy(this, {}), versions: unusedVersions, whileCurrent: (complete) => complete() };
    return async () => ({ kind: 'ok' as const, value: run });
  }
}

const LAYOUT = 2;
const id: DocId = { kind: 'project', uuid: 'proj-1' };
const original = JSON.stringify({ name: 'Sub 12', volume: 45 });
const remoteEdit = JSON.stringify({ name: 'Sub 12', volume: 60 });
const userEdit = JSON.stringify({ name: 'Sub 12', volume: 99 });
const copyBody = JSON.stringify({ name: 'Sub 12 (conflict)', volume: 99 });

describe('a conflict copy while the device has no room for the sync backup', () => {
  it('is not uploaded again on every run; it reaches Drive once, after it is saved on the device', async () => {
    const cloud = new BoundCloud();
    const local = new FreshIdDocs('project');
    const ledger = createSyncLedger({ storage: new MemoryStorage(), random: () => new Uint8Array(16).fill(1) });
    const backup = new SpaceBackup();
    backup.room = true;
    local.docs = [{ id, body: original, layout: LAYOUT }];
    const engine = createSyncEngine({
      progress: { started: () => {}, pushed: () => {}, moved: () => {} },
      cloud, local: [local], ledger, backup, layout: LAYOUT,
      now: () => 1776100000000, deviceName: DeviceName.ofBrowser('', 0),
    });
    expect(await engine.run()).toMatchObject({ kind: 'synced' });
    const file = [...cloud.files.values()][0]!;
    cloud.simulateConcurrentUpdate(file.meta.fileId, remoteEdit, { hash: bodyHashOf(remoteEdit)!, writer: 'device-other' });
    local.docs = [{ id, body: userEdit, layout: LAYOUT }];
    const copiesOnDrive = () => [...cloud.files.values()].filter(f => f.body === copyBody).length;

    backup.room = false;
    for (let run = 0; run < 3; run++) await engine.run();
    expect(local.docs.filter(d => d.body === copyBody), 'nothing is saved on the device while the backup is refused').toHaveLength(0);
    expect(copiesOnDrive(), 'no copy the device does not hold is on Drive').toBe(0);

    backup.room = true;
    for (let run = 0; run < 3; run++) await engine.run();
    expect(local.docs.filter(d => d.body === copyBody), 'the copy is saved on the device').toHaveLength(1);
    expect(copiesOnDrive(), 'and reaches Drive once').toBe(1);
  });
});
