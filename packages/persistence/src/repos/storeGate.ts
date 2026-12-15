/** REPO: the load rules — the one place that decides, before anything is read, whether this
 *  build may use the browser store.
 *
 *   - Same layout: open it. No backup, no prompt. Swapping between builds of one layout is silent.
 *   - Older layout: back the whole store up (named for the build that wrote it), migrate it one
 *     layout at a time, stamp it. If the backup does not fit the upgrade stops and the user
 *     exports first.
 *   - Newer layout: do not open the live store. Offer a backup this layout can read — restored
 *     into the live store (the live store is backed up first) or opened read-only — or a raw
 *     export of the live store. Never a silent loss.
 *
 *  A fresh store (no data) is opened as it is. */
import {BuildStamp} from './buildStamp.js';
import type {ListableStorage} from '../storage/keyValueStorage.js';
import {createBackupRepo} from './backupRepo.js';
import {createLayoutMigrator, type LayoutRules, type StoreData} from './layoutMigration.js';
import {type BackupInfo, createStorageBackup, type StorageBackup} from './storageBackup.js';
import {type LostKey, createStorageLog, type StorageLog} from './storageLog.js';
import {binMarksAfterRewrite} from './projectBinMarks.js';
import {OPENISD_PROJECT_BIN_KEY, OPENISD_PROJECTS_KEY, OPENISD_STORAGE_BUILD_KEY, OPENISD_STORAGE_LAYOUT_KEY} from './storageKeys.js';
import type {ProjectRewritten} from './storedTextCompaction.js';
import {createStorageSnapshot, emptySnapshot, envelopeText, isStoreDataKey, readEnvelope} from './storageSnapshot.js';
import {createStampedStore} from './stampedStore.js';

/** A store the app may use, with everything the composition root hands to the repos. */
export interface OpenStore {
  /** Every write goes through this: stamped with the app's layout and build, and kept in step
   *  with the storage log. */
  readonly storage: ListableStorage;
  readonly backup: StorageBackup;
  readonly log: StorageLog;
  /** Keys that were in the browser at the previous start and are gone now. */
  readonly lostKeys: readonly LostKey[];
  /** True when the app runs on a backup held in memory: nothing it does is saved. */
  readonly readOnly: boolean;
}

export type BlockReason = 'noRoom' | 'noStep';

export type StoreOpening =
  | ({kind: 'ready'} & OpenStore)
  /** The upgrade cannot go on. `exportRaw` is the live store, as it is, for the user to keep. */
  | {kind: 'blocked'; reason: BlockReason; storeLayout: number; exportRaw(): string}
  /** The store was written by a newer layout than this app reads. */
  | {
      kind: 'newer';
      storeLayout: number;
      /** Backups this layout can read, newest first. */
      readable: readonly BackupInfo[];
      /** Put a readable backup into the live store (after backing the live store up); the opening
       *  that follows. */
      restore(key: string): StoreOpening;
      /** Run on a readable backup held in memory; the live store is not touched. Null when the
       *  backup cannot be read. */
      readOnly(key: string): StoreOpening | null;
      exportRaw(): string;
    };

export interface OpenStoreDeps {
  readonly build: BuildStamp;
  readonly now: () => number;
  /** The layout this build writes and its migrations. */
  readonly rules: LayoutRules;
  /** A fresh storage held in memory, seeded with `initial` — where a backup is opened read-only. */
  readonly memoryStorage: (initial: Record<string, string>) => ListableStorage;
  /** Told of each saved project whose text a layout migration rewrote (id, text before, text after).
   *  A migration is not an edit: Cloud sync follows the rewrite and keeps its record. */
  readonly projectRewritten: ProjectRewritten;
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

/** The text of each saved project in `data`, by entry id; nothing for a bucket that is not readable. */
function savedProjectTexts(data: StoreData): ReadonlyMap<string, string> {
  const texts = new Map<string, string>();
  const bucketText = data[OPENISD_PROJECTS_KEY];
  if (bucketText === undefined) return texts;
  let bucket: unknown;
  try { bucket = JSON.parse(bucketText); } catch { return texts; }
  const entries: unknown = typeof bucket === 'object' && bucket !== null ? Object.getOwnPropertyDescriptor(bucket, 'entries')?.value : undefined;
  if (!isUnknownArray(entries)) return texts;
  for (const entry of entries) {
    if (typeof entry !== 'object' || entry === null) continue;
    const id: unknown = Object.getOwnPropertyDescriptor(entry, 'id')?.value;
    const text: unknown = Object.getOwnPropertyDescriptor(entry, 'text')?.value;
    if (typeof id === 'string' && typeof text === 'string') texts.set(id, text);
  }
  return texts;
}

export function createStoreOpening(
  raw: ListableStorage,
  deps: OpenStoreDeps,
  onReplaced: () => void,
): StoreOpening {
  const {rules} = deps;
  const {layout} = rules;
  const stamp = {layout, build: deps.build};
  const migrator = createLayoutMigrator(rules);
  const snapshots = createStorageSnapshot(raw, deps.now);

  function rawExport(): string {
    return envelopeText(snapshots.take() ?? emptySnapshot(layout, deps.now()), true, null);
  }

  function openLive(): StoreOpening {
    const log = createStorageLog(raw, deps.now);
    const lostKeys = log.recordStart();
    const storage = createStampedStore(log.observe(raw), stamp, false);
    return {kind: 'ready', storage, backup: createStorageBackup(raw, deps.now, storage), log, lostKeys, readOnly: false};
  }

  function setStoredValue(key: string, value: string | null): void {
    if (value === null) raw.remove(key);
    else raw.set(key, value);
  }

  /** Commit the migrated data before the layout stamp. Browser storage can silently refuse a write. */
  function writeMigration(before: StoreData, next: StoreData): boolean {
    const updates = new Map<string, string | null>();
    for (const key of Object.keys(before)) if (!Object.hasOwn(next, key)) updates.set(key, null);
    for (const [key, value] of Object.entries(next)) updates.set(key, value);
    updates.set(OPENISD_STORAGE_BUILD_KEY, stamp.build.text);
    updates.set(OPENISD_STORAGE_LAYOUT_KEY, String(layout));

    const written: [string, string | null][] = [];
    for (const [key, value] of updates) {
      const previous = raw.get(key);
      if (previous === value) continue;
      setStoredValue(key, value);
      if (raw.get(key) !== value) {
        // Undo in reverse order so each intermediate state fits in the space used during the write.
        for (const [writtenKey, oldValue] of written.reverse()) setStoredValue(writtenKey, oldValue);
        return false;
      }
      written.push([key, previous]);
    }
    return true;
  }

  const data = snapshots.data();
  const found = snapshots.layout();
  if (found === null || found === layout) return openLive();

  if (found < layout) {
    const taken = createStorageBackup(raw, deps.now).take('startUpRewrite');
    if (taken.kind === 'noRoom') return {kind: 'blocked', reason: 'noRoom', storeLayout: found, exportRaw: rawExport};
    const migrated = migrator.migrate(data, found);
    if (migrated === null) return {kind: 'blocked', reason: 'noStep', storeLayout: found, exportRaw: rawExport};
    if (!writeMigration(data, migrated)) return {kind: 'blocked', reason: 'noRoom', storeLayout: found, exportRaw: rawExport};
    const after = savedProjectTexts(migrated);
    for (const [id, before] of savedProjectTexts(data)) {
      const text = after.get(id);
      if (text === undefined || text === before) continue;
      deps.projectRewritten(id, before, text);
      // The migration is not an edit: a project in the Bin stays in the Bin.
      const marks = binMarksAfterRewrite(raw.get(OPENISD_PROJECT_BIN_KEY), id, before, text);
      if (marks !== null) raw.set(OPENISD_PROJECT_BIN_KEY, marks);
    }
    return openLive();
  }

  const backup = createStorageBackup(raw, deps.now);
  return {
    kind: 'newer',
    storeLayout: found,
    readable: backup.list().filter(info => info.layout >= 1 && info.layout <= layout),
    restore(key) {
      const text = backup.read(key);
      if (text === null) return openingAfterFailedRestore();
      const layoutBefore = raw.get(OPENISD_STORAGE_LAYOUT_KEY);
      const buildBefore = raw.get(OPENISD_STORAGE_BUILD_KEY);
      const repo = createBackupRepo(createStampedStore(raw, stamp, true), backup, deps.now, rules, onReplaced);
      const result = repo.importAll(text, {replaceEverything: true});
      if (result.kind !== 'ok') {
        // The data was rolled back; the stamps the restore lowered must go back too, or an older tab could write.
        if (layoutBefore !== null) raw.set(OPENISD_STORAGE_LAYOUT_KEY, layoutBefore);
        if (buildBefore !== null) raw.set(OPENISD_STORAGE_BUILD_KEY, buildBefore);
        return openingAfterFailedRestore();
      }
      return createStoreOpening(raw, deps, onReplaced);
    },
    readOnly(key) {
      const text = backup.read(key);
      const read = text === null ? null : readEnvelope(text);
      if (read === null || read.kind === 'invalid' || read.snapshot.layout > layout) return null;
      const migrated = migrator.migrate(read.snapshot.data, read.snapshot.layout);
      if (migrated === null) return null;
      const memory = deps.memoryStorage(Object.fromEntries(Object.entries(migrated).filter(([k]) => isStoreDataKey(k))));
      const log = createStorageLog(memory, deps.now);
      return {kind: 'ready', storage: memory, backup: createStorageBackup(memory, deps.now), log, lostKeys: [], readOnly: true};
    },
    exportRaw: rawExport,
  };

  /** A restore that did not happen leaves the store as it was: the same decision again. */
  function openingAfterFailedRestore(): StoreOpening {
    return createStoreOpening(raw, deps, onReplaced);
  }
}

