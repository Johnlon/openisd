/**
 * T055: every old layout loads into the current app, proved against golden dumps.
 *
 * `test/goldens/<case>` holds a full store dump as an app of each layout writes it
 * (`dump-layout-<K>.json`), and `expected.json`, what the current app yields from the case. A dump
 * is never edited once written: a later layout adds a file.
 *
 * The bump detector reads the goldens against STORAGE_LAYOUT. It decides the bump, not the author:
 *   - the loaders write a case's newest dump back differently  -> bump STORAGE_LAYOUT, add dumps;
 *   - STORAGE_LAYOUT was bumped but no case changed            -> the bump was not needed;
 *   - STORAGE_LAYOUT was bumped and a case lacks the new dump  -> add the dump.
 */
import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {OpenISDDriver, OpenISDProject} from '@openisd/design';
import {createEngine} from '@openisd/design/engine';
import {createBuildStamp} from '../src/repos/buildStamp.js';
import {createBackupRepo} from '../src/repos/backupRepo.js';
import {createExportedFiles} from '../src/repos/exportedFile.js';
import {createLayoutMigrator} from '../src/repos/layoutMigration.js';
import {readEnvelope} from '../src/repos/storageSnapshot.js';
import {OPENISD_BACKUP_PREFIX, OPENISD_STORAGE_LAYOUT_KEY} from '../src/repos/storageKeys.js';
import {createStoreOpening} from '../src/repos/storeGate.js';
import {STORAGE_LAYOUT} from '../src/storageLayout.js';
import {createMemoryStorage, type ListableStorage} from '../src/storage/keyValueStorage.js';
import {APP_RULES, FIXED_NOW_MS} from './fixtures/repoOn.js';
import {type Dump, goldenText, storeCases, type StoreCase} from './fixtures/goldens.js';
import {aDriverFromFile, aProjectFromFile, dumpOf, summaryOf, writeBack} from './fixtures/storeSummary.js';

const BUILD = createBuildStamp('v20260301T040506Z');
const cases = storeCases();

function open(storage: ListableStorage) {
  return createStoreOpening(storage, {build: BUILD, now: () => FIXED_NOW_MS, rules: APP_RULES, memoryStorage: createMemoryStorage, projectRewritten: () => undefined}, () => undefined);
}

function ready(storage: ListableStorage) {
  const opening = open(storage);
  assert.ok(opening.kind === 'ready', `expected ready, got ${opening.kind}`);
  return opening;
}

const sorted = (dump: Dump): [string, string][] => Object.entries(dump).sort(([a], [b]) => a.localeCompare(b));
const born = (c: StoreCase) => Math.min(...c.dumps.keys());
const dumpAt = (c: StoreCase, layout: number): Dump => {
  const dump = c.dumps.get(layout);
  assert.ok(dump !== undefined, `case ${c.name} has no dump for layout ${layout}`);
  return dump;
};
/** QO414: data-quality marks are derived, never stored, and an old dump that holds
 *  them still loads. The fixed-point check leaves `dq_calculated` and `dq_scraper` out of BOTH sides:
 *  the loaders no longer write them, which is not a layout change and needs no bump. */
const withoutDerivedMarks = (dump: Dump): Dump => Object.fromEntries(Object.entries(dump).map(([key, text]) => {
  try {
    return [key, JSON.stringify(JSON.parse(text), (k, v: unknown) => (k === 'dq_calculated' || k === 'dq_scraper' ? undefined : v), text.includes('\n') ? 2 : undefined)];
  } catch {
    return [key, text];
  }
}));
/** `value` with every `data_sources` emptied, at any depth, looking inside text that is itself JSON. The layout-3
 *  app wrote a project's embedded driver without its links (T158, the embedded-driver slimming, removed with QO395);
 *  the slim model keeps them, so a step from layout 2 gains the links the layout-3 dump never had. */
function withoutLinks(value: unknown): unknown {
  if (typeof value === 'string') {
    try {
      const inner: unknown = JSON.parse(value);
      return typeof inner === 'object' && inner !== null ? JSON.stringify(withoutLinks(inner)) : value;
    } catch {
      return value;
    }
  }
  if (Array.isArray(value)) return value.map(withoutLinks);
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, key === 'data_sources' ? {value: {}} : withoutLinks(v)]));
}
const withoutDataSourceLinks = (dump: Dump): Dump => Object.fromEntries(Object.entries(dump).map(([key, text]) => [key, String(withoutLinks(text))]));
const withoutLayoutKey = (dump: Dump): Dump => Object.fromEntries(Object.entries(dump).filter(([k]) => k !== OPENISD_STORAGE_LAYOUT_KEY));

describe('the goldens hold every case', () => {
  it('has the cases the task names', () => {
    assert.deepEqual(cases.map(c => c.name), ['custom-drivers', 'empty', 'many-projects', 'one-project', 'open-sessions', 'passive-radiators']);
  });
});

for (const c of cases) {
  describe(`case ${c.name}`, () => {
    const oldest = dumpAt(c, born(c));

    it('migrates one layout at a time, each step reproducing that layout\'s golden dump', () => {
      const reached: number[] = [];
      const migrator = createLayoutMigrator(APP_RULES);
      // A step that reads and writes a record uses the domain's writer of today, so a step's output can differ from
      // the golden dump of its layout only in how today's writer spells the records (a field added since). Both are
      // compared after the rest of the steps have written them the same way.
      const settled = (data: Dump, layout: number): Dump => withoutDataSourceLinks(migrator.migrate(withoutLayoutKey(data), layout) ?? {});
      const migrated = migrator.migrate(oldest, born(c), (layout, data) => {
        reached.push(layout);
        const expected = dumpAt(c, layout);
        assert.deepEqual(sorted(settled(data, layout)), sorted(settled(expected, layout)), `layout ${layout}`);
      });
      assert.ok(migrated !== null);
      assert.deepEqual(reached, Array.from({length: STORAGE_LAYOUT - born(c)}, (_, i) => born(c) + 1 + i));
    });

    it('loads into the current app: backs up what the older build wrote, migrates, yields expected.json', () => {
      const raw = createMemoryStorage({...oldest});
      const opening = ready(raw);

      assert.deepEqual(sorted(dumpOf(raw)), sorted(dumpAt(c, STORAGE_LAYOUT)));
      assert.deepEqual(JSON.parse(JSON.stringify(summaryOf(opening.storage))), JSON.parse(goldenText(c.name, 'expected.json')));

      const backups = raw.keys().filter(k => k.startsWith(OPENISD_BACKUP_PREFIX));
      if (Object.keys(oldest).length === 0) {
        assert.deepEqual(backups, [], 'nothing was stored, so nothing is backed up');
        return;
      }
      assert.equal(backups.length, 1);
      assert.ok(backups[0].startsWith(`${OPENISD_BACKUP_PREFIX}vunknown_`), 'named for the build that wrote the store; a layout-1 store has no stamp');
      const backup = readEnvelope(raw.get(backups[0]) ?? '');
      assert.ok(backup.kind === 'ok');
      assert.equal(backup.snapshot.layout, born(c));
      assert.deepEqual(sorted(backup.snapshot.data), sorted(oldest));
    });

    it('a second load is silent: it writes nothing', () => {
      const raw = createMemoryStorage({...oldest});
      ready(raw);
      const writes: string[] = [];
      const watched: ListableStorage = {
        ...raw,
        get: key => raw.get(key),
        keys: () => raw.keys(),
        set: (key, value) => { if (raw.get(key) !== value) writes.push(key); raw.set(key, value); },
        remove: key => { writes.push(key); raw.remove(key); },
        watch: (key, onChange) => raw.watch(key, onChange),
      };
      ready(watched);
      assert.deepEqual(writes.filter(k => k !== 'openisd_storage_log'), [], 'only the start-up log may be written');
    });

    it('a current-layout dump writes back byte for byte with the current calculated Qtc', () => {
      const raw = createMemoryStorage({...dumpAt(c, STORAGE_LAYOUT)});
      writeBack(raw);
      const expected = dumpAt(c, STORAGE_LAYOUT);
      assert.deepEqual(sorted(withoutDerivedMarks(dumpOf(raw))), sorted(withoutDerivedMarks(expected)),
        `${c.name}: the loaders now write layout ${STORAGE_LAYOUT} differently. Layout changed: bump STORAGE_LAYOUT, add a migration step and dump-layout-${STORAGE_LAYOUT + 1}.json for every case.`);
    });
  });
}

describe('the bump detector', () => {
  it('every case holds a dump for every layout from its birth up to STORAGE_LAYOUT', () => {
    for (const c of cases) {
      for (let layout = born(c); layout <= STORAGE_LAYOUT; layout++) {
        assert.ok(c.dumps.has(layout), `case ${c.name} lacks dump-layout-${layout}.json: add it for the new layout`);
      }
      assert.ok(Math.max(...c.dumps.keys()) <= STORAGE_LAYOUT, `case ${c.name} holds a dump newer than STORAGE_LAYOUT`);
    }
  });

  it('a bump changed something: some case differs between the previous layout and this one', () => {
    for (let layout = 2; layout <= STORAGE_LAYOUT; layout++) {
      const changed = cases.some(c => c.dumps.has(layout - 1) && c.dumps.has(layout)
        && JSON.stringify(sorted(withoutLayoutKey(dumpAt(c, layout - 1)))) !== JSON.stringify(sorted(withoutLayoutKey(dumpAt(c, layout)))));
      assert.ok(changed, `layout ${layout} changed no case: the bump was not needed`);
    }
  });

  it('no case shows a dump is edited: the oldest dump of each case is born in the layout its keys say', () => {
    for (const c of cases) {
      const oldest = dumpAt(c, born(c));
      const stamped = oldest[OPENISD_STORAGE_LAYOUT_KEY];
      assert.equal(stamped === undefined ? 1 : Number(stamped), born(c), c.name);
    }
  });
});

describe('case backup-file: an older backup file restores into the current app', () => {
  const file1 = goldenText('backup-file', 'file-layout-1.json');
  const file2 = goldenText('backup-file', 'file-layout-2.json');
  const file3 = goldenText('backup-file', 'file-layout-3.json');
  const file4 = goldenText('backup-file', 'file-layout-4.json');
  const file5 = goldenText('backup-file', 'file-layout-5.json');
  const file6 = goldenText('backup-file', 'file-layout-6.json');
  const file7 = goldenText('backup-file', 'file-layout-7.json');
  const file8 = goldenText('backup-file', 'file-layout-8.json');
  const expected: unknown = JSON.parse(goldenText('backup-file', 'expected.json'));

  function restoreInto() {
    const opening = ready(createMemoryStorage());
    const repo = createBackupRepo(opening.storage, opening.backup, () => FIXED_NOW_MS, APP_RULES, () => undefined);
    return {opening, repo};
  }

  for (const [layout, file] of [[1, file1], [2, file2], [3, file3], [4, file4], [5, file5]] as const) {
    it(`restoring the layout-${layout} file migrates it, and exporting again writes the layout-8 file`, () => {
      const {opening, repo} = restoreInto();
      assert.equal(repo.importAll(file, {replaceEverything: true}).kind, 'ok');
      assert.deepEqual(JSON.parse(JSON.stringify(summaryOf(opening.storage))), expected);
      // Layouts 3 and 4 wrote a project's embedded driver without its links (see `withoutLinks`): compare without them.
      assert.equal(String(withoutLinks(repo.exportAll())), String(withoutLinks(file8)));
    });
  }

  it('the layout-6 file restores to the same store, and exports as layout 8', () => {
    const {opening, repo} = restoreInto();
    assert.equal(repo.importAll(file6, {replaceEverything: true}).kind, 'ok');
    assert.deepEqual(JSON.parse(JSON.stringify(summaryOf(opening.storage))), expected);
    assert.equal(repo.exportAll(), file8);
  });

  it('the layout-7 file restores to the same store, and exports as layout 8', () => {
    const {opening, repo} = restoreInto();
    assert.equal(repo.importAll(file7, {replaceEverything: true}).kind, 'ok');
    assert.deepEqual(JSON.parse(JSON.stringify(summaryOf(opening.storage))), expected);
    assert.equal(repo.exportAll(), file8);
  });

  it('the layout-8 file restores to the same store, and exports as itself', () => {
    const {opening, repo} = restoreInto();
    assert.equal(repo.importAll(file8, {replaceEverything: true}).kind, 'ok');
    assert.deepEqual(JSON.parse(JSON.stringify(summaryOf(opening.storage))), expected);
    assert.equal(repo.exportAll(), file8);
  });
});

describe('exported files: an older file opens, and the current app writes the layout-8 file', () => {
  const files = createExportedFiles(APP_RULES);
  const layoutSixFiles = createExportedFiles({...APP_RULES, layout: 6});
  const engine = createEngine();

  for (const [name, ext, read, write] of [
    ['exported-driver-file', 'owdr', aDriverFromFile, (text: string) => {
      const driver = OpenISDDriver.fromOwdrText(text, engine);
      assert.ok(!Array.isArray(driver), `could not open driver: ${driver}`);
      return driver.toOwdrText();
    }],
    ['exported-project-file', 'owpr', aProjectFromFile, (text: string) => {
      const project = OpenISDProject.fromOwprText(text, engine);
      assert.ok(!Array.isArray(project), `could not open project: ${project}`);
      return project.toOwprText();
    }],
  ] as const) {
    it(`${name}: layouts 1 to 8 read the same, and writing stamps the current layout`, () => {
      const file1 = goldenText(name, `file-layout-1.${ext}`);
      const file2 = goldenText(name, `file-layout-2.${ext}`);
      const file3 = goldenText(name, `file-layout-3.${ext}`);
      const file4 = goldenText(name, `file-layout-4.${ext}`);
      const file5 = goldenText(name, `file-layout-5.${ext}`);
      const file6 = goldenText(name, `file-layout-6.${ext}`);
      const file7 = goldenText(name, `file-layout-7.${ext}`);
      const file8 = goldenText(name, `file-layout-8.${ext}`);
      const expected: unknown = JSON.parse(goldenText(name, 'expected.json'));

      const fromOne = files.open(file1);
      const fromTwo = files.open(file2);
      const fromThree = files.open(file3);
      const fromFour = files.open(file4);
      const fromFive = files.open(file5);
      const fromSix = files.open(file6);
      const fromSeven = files.open(file7);
      const fromEight = files.open(file8);
      assert.ok(fromOne.kind === 'ok' && fromTwo.kind === 'ok' && fromThree.kind === 'ok' && fromFour.kind === 'ok'
        && fromFive.kind === 'ok' && fromSix.kind === 'ok' && fromSeven.kind === 'ok' && fromEight.kind === 'ok');
      assert.equal(fromOne.text, file1, 'a layout-1 file carries no stamp and no step changes it');
      assert.equal(fromTwo.text, file1, 'the stamp comes off, leaving the fields as they were');
      assert.equal(fromThree.text, file1, 'the stamp comes off, leaving the fields as they were');
      assert.ok(typeof expected === 'object' && expected !== null);
      assert.equal(layoutSixFiles.stamp(fromSix.text), file6, 'layout-6 stamp fixed point');
      assert.equal(files.stamp(write(fromSix.text)), file8, 'the layout-6 file saves as layout 8');
      assert.equal(files.stamp(write(fromSeven.text)), file8, 'the layout-7 file saves as layout 8, with the calculated Mmd');
      assert.equal(files.stamp(write(fromEight.text)), file8, 'the layout-8 file saves byte for byte');
      assert.equal(read(fromSeven.text), read(fromOne.text), 'the current file reads the same');
      assert.equal(read(fromSix.text), read(fromOne.text), 'the data-version-5 file reads the same');
      assert.equal(read(fromFour.text), read(fromOne.text), 'the version-stamped file reads the same');
      assert.equal(read(fromFive.text), read(fromOne.text), 'the slim file reads the same');
      assert.deepEqual(Object.values(expected), [read(fromOne.text)]);
      assert.ok(file5.startsWith('{\n  "layout": 5,'));
      assert.ok(file6.startsWith('{\n  "layout": 6,'));
      assert.ok(file7.startsWith('{\n  "layout": 7,'));
      assert.ok(file8.startsWith('{\n  "layout": 8,'));
      assert.ok(file4.includes('"schemaVersion": 4'), 'the current app writes the schema version');
    });
  }
});
