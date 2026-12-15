/**
 * Storage layout 8: a driver's calculated Mmd (moving mass without the air load) is saved, marked C.
 * (a) a layout-7 store upgrades to 8 and reads back the same; (b) a layout-7 loader leaves a layout-8
 * store alone; (c) a stated Mms without Mmd saves Mmd marked C, and a stated Mmd is kept as entered.
 */
import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {createEngine} from '@openisd/design/engine';
import {createBackupRepo} from '../src/repos/backupRepo.js';
import {createBuildStamp} from '../src/repos/buildStamp.js';
import {createLayoutSteps} from '../src/repos/layoutSteps.js';
import {OPENISD_MY_DRIVERS_KEY, OPENISD_STORAGE_LAYOUT_KEY} from '../src/repos/storageKeys.js';
import {createStoreOpening} from '../src/repos/storeGate.js';
import {STORAGE_LAYOUT} from '../src/storageLayout.js';
import {createMemoryStorage, type ListableStorage} from '../src/storage/keyValueStorage.js';
import {APP_RULES, FIXED_NOW_MS, myDriverRepoOn} from './fixtures/repoOn.js';
import {type Dump, goldenText, storeCases} from './fixtures/goldens.js';
import {dumpOf, summaryOf} from './fixtures/storeSummary.js';

const engine = createEngine();
const BUILD = createBuildStamp('v20260301T040506Z');
const rulesAt = (layout: number) => ({layout, steps: createLayoutSteps(engine, () => 'test-project-id')});
const openAt = (storage: ListableStorage, layout: number) => createStoreOpening(storage,
  {build: BUILD, now: () => FIXED_NOW_MS, rules: rulesAt(layout), memoryStorage: createMemoryStorage, projectRewritten: () => undefined}, () => undefined);
const dump7 = (name: string): Dump => {
  const found = storeCases().find(c => c.name === name)?.dumps.get(7);
  assert.ok(found !== undefined, `${name} has a layout-7 dump`);
  return found;
};

interface Entry {readonly uuid: string; readonly record: {readonly specs: {readonly woofer: Record<string, {readonly state: string; readonly value?: number}>}}}
const isEntry = (value: unknown): value is Entry => typeof value === 'object' && value !== null && 'uuid' in value && 'record' in value;
const entriesOf = (text: string | undefined): Entry[] => {
  const bucket: unknown = JSON.parse(text ?? '{"entries":[]}');
  const entries: unknown = typeof bucket === 'object' && bucket !== null && 'entries' in bucket ? bucket.entries : [];
  return Array.isArray(entries) ? entries.filter(isEntry) : [];
};
const withoutMmd = (e: Entry): unknown => {
  const woofer = Object.fromEntries(Object.entries(e.record.specs.woofer).filter(([k]) => k !== 'Mmd_kg'));
  return {...e, record: {...e.record, specs: {...e.record.specs, woofer}}};
};

describe('a layout-7 store opens as layout 8', () => {
  for (const name of ['custom-drivers', 'one-project', 'many-projects', 'open-sessions', 'passive-radiators', 'empty']) {
    it(`${name}: every project, driver and radiator reads back the same, apart from the layout number and the added calculated Mmd`, () => {
      const raw = createMemoryStorage({...dump7(name)});
      const opening = openAt(raw, STORAGE_LAYOUT);
      assert.ok(opening.kind === 'ready');
      assert.equal(STORAGE_LAYOUT, 8);
      if (name !== 'empty') assert.equal(raw.get(OPENISD_STORAGE_LAYOUT_KEY), '8');
      assert.deepEqual(JSON.parse(JSON.stringify(summaryOf(opening.storage))), JSON.parse(goldenText(name, 'expected.json')));
      const before = entriesOf(dump7(name)[OPENISD_MY_DRIVERS_KEY]);
      const after = entriesOf(raw.get(OPENISD_MY_DRIVERS_KEY) ?? undefined);
      assert.deepEqual(after.map(withoutMmd), before.map(withoutMmd), 'nothing but Mmd_kg differs in a stored driver');
      for (const e of after) {
        const mmd = e.record.specs.woofer.Mmd_kg;
        const mms = e.record.specs.woofer.Mms_kg;
        if (mms !== undefined) assert.equal(mmd?.state, 'C', 'a driver with Mms but no Mmd gains a calculated Mmd');
      }
    });
  }
});

describe('a store of layout 8 given to a layout-7 loader', () => {
  const layoutEight = () => {
    const raw = createMemoryStorage({...dump7('custom-drivers')});
    assert.ok(openAt(raw, STORAGE_LAYOUT).kind === 'ready');
    return raw;
  };

  it('is not opened, deleted or rewritten', () => {
    const raw = layoutEight();
    const before = dumpOf(raw);
    const opening = openAt(raw, 7);
    assert.ok(opening.kind === 'newer');
    assert.equal(opening.storeLayout, 8);
    assert.deepEqual(dumpOf(raw), before);
    assert.equal(raw.get(OPENISD_STORAGE_LAYOUT_KEY), '8');
  });
});

describe('a layout-8 backup file given to a layout-7 app', () => {
  it('is refused, and the store is left as it was', () => {
    const raw = createMemoryStorage({...dump7('one-project')});
    const before = dumpOf(raw);
    const opening = createStoreOpening(raw, {build: BUILD, now: () => FIXED_NOW_MS, rules: rulesAt(7), memoryStorage: createMemoryStorage, projectRewritten: () => undefined}, () => undefined);
    assert.ok(opening.kind === 'ready');
    const afterOpen = dumpOf(raw);
    const repo = createBackupRepo(opening.storage, opening.backup, () => FIXED_NOW_MS, {...APP_RULES, layout: 7}, () => undefined);
    const result = repo.importAll(goldenText('backup-file', 'file-layout-8.json'), {replaceEverything: true});
    assert.equal(result.kind, 'invalid');
    assert.deepEqual(dumpOf(raw), afterOpen);
    assert.notDeepEqual(before, {});
  });
});

describe('a driver saved in layout 8', () => {
  const stored = (): Dump => ({...dump7('custom-drivers')});

  it('that states Mms but not Mmd saves Mmd marked C, and the stated Mms is unchanged', () => {
    const raw = createMemoryStorage(stored());
    const repo = myDriverRepoOn(raw, engine);
    const read = repo.read();
    assert.ok(read.kind === 'ok');
    const first = read.drivers[0];
    repo.upsert(first.driver, first.uuid);
    const saved = entriesOf(raw.get(OPENISD_MY_DRIVERS_KEY) ?? undefined).find(e => e.uuid === first.uuid);
    assert.ok(saved !== undefined);
    assert.equal(saved.record.specs.woofer.Mms_kg.state, 'E');
    assert.equal(saved.record.specs.woofer.Mms_kg.value, 0.05);
    assert.equal(saved.record.specs.woofer.Mmd_kg?.state, 'C');
    assert.ok(typeof saved.record.specs.woofer.Mmd_kg?.value === 'number' && saved.record.specs.woofer.Mmd_kg.value < 0.05);
  });

  it('that states Mmd keeps it as entered', () => {
    const dump = stored();
    const entries = entriesOf(dump[OPENISD_MY_DRIVERS_KEY]);
    entries[0].record.specs.woofer.Mmd_kg = {state: 'E', value: 0.041};
    const raw = createMemoryStorage({...dump, [OPENISD_MY_DRIVERS_KEY]: JSON.stringify({entries})});
    const repo = myDriverRepoOn(raw, engine);
    const read = repo.read();
    assert.ok(read.kind === 'ok');
    repo.upsert(read.drivers[0].driver, read.drivers[0].uuid);
    const saved = entriesOf(raw.get(OPENISD_MY_DRIVERS_KEY) ?? undefined)[0];
    assert.deepEqual(saved.record.specs.woofer.Mmd_kg, {state: 'E', value: 0.041});
  });
});
