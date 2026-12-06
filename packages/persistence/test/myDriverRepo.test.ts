/**
 * myDriverRepo — the My Drivers saved library. It stores ONE envelope shape,
 *
 *     { schema: number, entries: [{ uuid: string, record: <the driver's own record> }] }
 *
 * Every `record` is validated by the domain's own seam (`fromConformingRecord`), so the repo
 * names no schema and asserts no shape. The uuid is minted by the repo and lives OUTSIDE the
 * record — an id inside the record could leak into a file export.
 */
import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {createMyDriverRepo, MY_DRIVERS_KEY} from '../src/repos/myDriverRepo.js';
import {createSavedEntries} from '../src/repos/savedEntries.js';
import {createMemoryStorage, type ListableStorage} from '../src/storage/keyValueStorage.js';
import {ProjectBuilder} from '@openisd/design';
import {createEngine} from '@openisd/design/engine';
import {backupOn, myDriverRepoOn} from './fixtures/repoOn.js';
import {aDriver} from './fixtures/savedRecords.js';

const engine = createEngine();

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null;
}

/** An in-memory storage, so each test sees only what it put there itself. */
function memoryStorage(): ListableStorage & { raw(key: string): string | null } {
  const storage = createMemoryStorage();
  return { ...storage, raw: (k) => storage.get(k) };
}

describe('myDriverRepo', () => {
  it('two drivers saved from one project get different ids in their records, neither the null GUID', () => {
    const storage = memoryStorage();
    const repo = myDriverRepoOn(storage, engine);
    const project = ProjectBuilder.empty(engine);

    repo.upsert(project.driver.detach(), undefined);
    repo.upsert(project.driver.detach(), undefined);

    const written: unknown = JSON.parse(storage.raw(MY_DRIVERS_KEY) ?? 'null');
    if (!isRecord(written) || !Array.isArray(written.entries)) throw new Error('the bucket must hold entries');
    const recordIds = written.entries.map((entry: unknown) => {
      if (!isRecord(entry) || !isRecord(entry.record) || !isRecord(entry.record.uuid)) throw new Error('an entry carries a record with an id');
      return entry.record.uuid.value;
    });
    assert.equal(recordIds.length, 2);
    assert.notEqual(recordIds[0], recordIds[1]);
    assert.ok(!recordIds.includes('00000000-0000-0000-0000-000000000000'));
    assert.ok(!(storage.raw(MY_DRIVERS_KEY) ?? '').includes('00000000-0000-0000-0000-000000000000'));
  });

  it('writes { entries: [{ uuid, record }] }, with no version of its own', () => {
    const storage = memoryStorage();
    const repo = myDriverRepoOn(storage, engine);

    repo.upsert(aDriver(), undefined);

    const written: unknown = JSON.parse(storage.raw(MY_DRIVERS_KEY) ?? 'null');
    if (!isRecord(written)) throw new Error('the bucket must hold an object');
    assert.equal('schema' in written, false, 'the store layout covers the bucket; it states no version');
    if (!Array.isArray(written.entries)) throw new Error('the envelope holds `entries`, the shared field name');
    const entries: unknown[] = written.entries;

    const entry = entries[0];
    if (!isRecord(entry)) throw new Error('expected an entry object');
    assert.equal(typeof entry.uuid, 'string', 'the repo mints a uuid per entry');
    if (!isRecord(entry.record)) throw new Error('the entry carries the driver record');
    const recordUuid = isRecord(entry.record.uuid) ? entry.record.uuid.value : undefined;
    assert.ok(recordUuid !== entry.uuid,
      'the storage uuid stays OUTSIDE the record, so it cannot leak into a file export');
  });

  it('reads back an OpenISDDriver carrying every stored field', () => {
    const storage = memoryStorage();
    const repo = myDriverRepoOn(storage, engine);
    const driver = aDriver();
    driver.specs.Basket_m.set(-Infinity);
    repo.upsert(driver, undefined);

    const back = myDriverRepoOn(storage, engine).list();
    assert.equal(back.length, 1);
    assert.equal(back[0].driver.model.value, 'RS225');
    assert.equal(back[0].driver.brand.value, 'Dayton');
    assert.equal(back[0].driver.specs.Basket_m.value, -Infinity);
    assert.ok(back[0].driver.specs.Basket_m.dq.some(issue => issue.kind === 'invalid-value'));
  });

  describe('cloud sync onSaved trigger', () => {
    it('notifies onSaved when upserting or removing a driver', () => {
      const storage = memoryStorage();
      let savedCount = 0;
      const repo = createMyDriverRepo(storage, engine, backupOn(storage), () => { savedCount++; });

      const res = repo.upsert(aDriver(), undefined);
      assert.ok(typeof res !== 'string');
      assert.equal(savedCount, 1);

      repo.remove(res.uuid);
      assert.equal(savedCount, 2);
    });

    it('does not notify onSaved when cloud doc put/remove operates on storage entries directly', () => {
      const storage = memoryStorage();
      let savedCount = 0;
      createMyDriverRepo(storage, engine, backupOn(storage), () => { savedCount++; });

      const cloudEntries = createSavedEntries<unknown>(
        storage,
        { key: MY_DRIVERS_KEY, open: r => r, snapshot: v => v },
        backupOn(storage),
      );
      const res = cloudEntries.upsert({ brand: 'Test', model: 'M1' }, undefined);
      assert.ok(typeof res !== 'string');
      assert.equal(savedCount, 0);

      cloudEntries.removeById(res.uuid);
      assert.equal(savedCount, 0);
    });
  });
});

