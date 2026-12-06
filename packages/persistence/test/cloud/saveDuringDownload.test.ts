import { describe, it, expect } from 'vitest';
import { DeviceName, FileId, bodyHashOf, type CloudDoc, type CloudResult, type DocId } from '@openisd/design/cloud';
import type { KeyValueStorage } from '../../src/storage/keyValueStorage.js';
import { createSyncLedger } from '../../src/cloud/syncLedger.js';
import type { CloudRun, VersionStore } from '../../src/cloud/cloudStore.js';
import { FakeCloudStore } from './fakeCloudStore.js';
import { FakeLocalDocs } from './fakeLocalDocs.js';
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

const LAYOUT = 2;
const id: DocId = { kind: 'project', uuid: 'proj-1' };
const original = JSON.stringify({ name: 'Sub 12', volume: 45 });
const remoteEdit = JSON.stringify({ name: 'Sub 12', volume: 60 });
const userEdit = JSON.stringify({ name: 'Sub 12', volume: 99 });

class RunningBackup implements StorageBackup {
  guard<T>(_reason: BackupReason, destructive: () => T): Guarded<T> { return { kind: 'ran', value: destructive() }; }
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

const unusedVersions: VersionStore = {
  append: () => Promise.reject(new Error('versions are not used here')),
  list: () => Promise.reject(new Error('versions are not used here')),
  read: () => Promise.reject(new Error('versions are not used here')),
};

/** A store whose runs are bound to an account, as the Drive store's are in production. */
class BoundCloud extends FakeCloudStore {
  onRead: (() => void) | null = null;
  override async read(fileId: FileId): Promise<CloudResult<CloudDoc>> {
    const result = await super.read(fileId);
    const hook = this.onRead;
    this.onRead = null;
    hook?.();
    return result;
  }
  captureRun() {
    const run: CloudRun = { cloud: new Proxy(this, {}), versions: unusedVersions, whileCurrent: (complete) => complete() };
    return async (): Promise<CloudResult<CloudRun>> => ({ kind: 'ok', value: run });
  }
}

describe('a local save made while a Drive download runs', () => {
  it('is kept, and is not overwritten by the downloaded copy', async () => {
    const cloud = new BoundCloud();
    const local = new FakeLocalDocs('project');
    const ledger = createSyncLedger({ storage: new MemoryStorage(), random: () => new Uint8Array(16).fill(1) });
    const backup = new RunningBackup();
    local.docs = [{ id, body: original, layout: LAYOUT }];
    const engine = createSyncEngine({
      progress: { started: () => {}, pushed: () => {}, moved: () => {} },
      cloud, local: [local], ledger, backup, layout: LAYOUT,
      now: () => 1776100000000, deviceName: DeviceName.ofBrowser('', 0),
    });
    expect(await engine.run()).toMatchObject({ kind: 'synced' });
    expect(await engine.run()).toMatchObject({ kind: 'synced' });
    const file = [...cloud.files.values()][0]!;
    cloud.simulateConcurrentUpdate(file.meta.fileId, remoteEdit, { hash: bodyHashOf(remoteEdit)!, writer: 'device-other' });

    cloud.onRead = () => { local.docs = [{ id, body: userEdit, layout: LAYOUT }]; };
    await engine.run();
    expect(local.docs.find(d => d.body === userEdit)).toBeDefined();
    expect(local.putCalls.some(d => d.body === remoteEdit)).toBe(false);

    await engine.run();
    expect(local.conflictCalls).toHaveLength(1);
    expect(local.conflictCalls[0]!.doc.body).toBe(userEdit);
    expect(local.docs.map(d => d.body)).toContain(remoteEdit);
    // The conflict copy carries the user's edit under a renamed project, and reaches Drive.
    expect([...cloud.files.values()].some(f => f.body === JSON.stringify({ name: 'Sub 12 (conflict)', volume: 99 }))).toBe(true);
  });
});
