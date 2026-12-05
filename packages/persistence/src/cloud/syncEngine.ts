import {
  BodyHash,
  type ChangeCursor,
  type CloudMeta,
  type CloudFileList,
  type CloudResult,
  type DeviceName,
  type DocId,
  type DocKind,
  DriverId,
  type FileId,
  PrId,
  ProjectId,
  type RevisionId,
  type WriteMeta,
  bodyHashOf,
  type CloudError,
  cloudFaultOf,
  type ConflictCopy,
  type SyncActivity,
  decideDocSync,
  type SyncRuleAction,
  shouldPurgeTombstone,
} from '@openisd/design/cloud';
import type { CloudStore, VersionStore } from './cloudStore.js';
import type { KeptCopy, LocalDoc, LocalDocs } from './localDocs.js';
import type { LedgerRow, SyncLedger, VersionSyncLedger } from './syncLedger.js';
import type { RunOutcome, VersionSyncEngine, SyncProgress } from './syncRun.js';
import { createVersionWriter, ownershipKey, pendingVersions, reconcileVersions, tipsOf } from './versionSync.js';
import type { Guarded, RoomShortfall, StorageBackup } from '../repos/storageBackup.js';

export interface SyncEngineDeps {
  readonly cloud: CloudStore;
  readonly local: readonly LocalDocs[];
  readonly ledger: SyncLedger;
  readonly backup: StorageBackup;
  readonly layout: number;
  readonly now: () => number;
  /** Names this device in conflict copies. */
  readonly deviceName: DeviceName;
  /** Told when a run starts and after each push lands. */
  readonly progress: SyncProgress;
}

export interface VersionSyncEngineDeps extends SyncEngineDeps {
  readonly ledger: VersionSyncLedger;
  readonly versionSync: {
    readonly store: VersionStore;
    /** The connected account, or null until its identity is known. */
    readonly account: () => string | null;
  };
}

/** New items upload this many at a time; each is one request that names nothing another uses. */
const CREATE_CONCURRENCY = 4;

/** The hash of the body a store holds for `id` after a write: a store may re-save a body in its
 *  own form, and the ledger must record what is there, or the doc counts as changed forever. */
function storedHashOf(bucket: LocalDocs, id: DocId): BodyHash | null {
  const read = bucket.list();
  if (read.kind !== 'ok') return null;
  const key = docIdKey(id);
  const doc = read.docs.find(d => docIdKey(d.id) === key);
  return doc === undefined ? null : bodyHashOf(doc.body);
}

/** The body a store lists for `id`, in its own form; null when it lists none. */
function storedBodyOf(bucket: LocalDocs, id: DocId): string | null {
  const read = bucket.list();
  if (read.kind !== 'ok') return null;
  const key = docIdKey(id);
  return read.docs.find(d => docIdKey(d.id) === key)?.body ?? null;
}

function docIdKey(id: DocId): string {
  switch (id.kind) {
    case 'project':
    case 'driver':
    case 'pr':
    case 'projectBin':
      return `${id.kind}:${id.uuid}`;
    case 'settings':
      return 'settings';
    case 'favourites':
      return 'favourites';
  }
}

function toConflictCopyId(id: DocId): ProjectId | DriverId | PrId | null {
  switch (id.kind) {
    case 'project':
      return ProjectId.of(id.uuid);
    case 'driver':
      return DriverId.of(id.uuid);
    case 'pr':
      return PrId.of(id.uuid);
    case 'projectBin':
    case 'settings':
    case 'favourites':
      return null;
  }
}

interface PlannedLocalWrite {
  readonly kind: 'applyRemote';
  readonly bucket: LocalDocs;
  readonly doc: LocalDoc;
  /** The name of the device that wrote it. */
  readonly from: string;
  readonly row: LedgerRow;
  readonly replacesExisting: boolean;
}

interface PlannedLocalRemove {
  readonly kind: 'removeLocal';
  readonly bucket: LocalDocs;
  readonly id: DocId;
  /** The device that deleted it ('' when Drive did not say). */
  readonly from: string;
}

interface PlannedConflict {
  readonly kind: 'conflict';
  readonly bucket: LocalDocs;
  readonly localDoc: LocalDoc;
  readonly remoteDoc: LocalDoc;
  readonly remoteMeta: CloudMeta;
  readonly remoteHash: BodyHash;
  readonly replacesExisting: boolean;
}

interface PushedDoc {
  readonly docId: DocId;
  readonly bucket: LocalDocs;
  readonly body: string;
  readonly hash: BodyHash;
}

type PlannedPush =
  | PushedDoc & { readonly kind: 'pushCreate' }
  | PushedDoc & { readonly kind: 'pushUpdate' | 'pushTombstone'; readonly fileId: FileId; readonly expectedRevision: RevisionId };

export function createSyncEngine(deps: SyncEngineDeps | VersionSyncEngineDeps): VersionSyncEngine {
  const versioned = 'versionSync' in deps ? deps : null;
  const writer = versioned === null ? null : createVersionWriter(versioned);

  function accountIndex() {
    if (versioned === null) return undefined;
    const account = versioned.versionSync.account();
    return versioned.ledger.versionIndexes().find(index => index.account === account);
  }

  function versionOwnedKeys(): ReadonlySet<string> {
    return new Set(versioned?.ledger.versionIndexes().flatMap(index => index.documents
      .filter(doc => doc.owner === 'v2').map(doc => ownershipKey(doc.id))));
  }

  function getBucket(kind: DocKind): LocalDocs | null {
    for (const b of deps.local) {
      if (b.kind === kind) return b;
    }
    return null;
  }

  /** The local docs whose body Drive does not have yet: never synced, or changed since. */
  function notOnDrive(): DocId[] {
    const ids: DocId[] = [...pendingVersions(deps.local, accountIndex())];
    const owned = versionOwnedKeys();
    for (const bucket of deps.local) {
      const read = bucket.list();
      if (read.kind === 'unreadable') continue;
      for (const doc of read.docs) {
        if (owned.has(ownershipKey(doc.id))) continue;
        const row = deps.ledger.row(doc.id);
        const hash = row === null ? null : bodyHashOf(doc.body);
        if (row === null || hash === null || hash.toString() !== row.hash.toString()) ids.push(doc.id);
      }
    }
    return ids;
  }

  function countPendingLocal(): number {
    const seenLocalKeys = new Set<string>();
    for (const bucket of deps.local) {
      const read = bucket.list();
      if (read.kind === 'unreadable') continue;
      for (const doc of read.docs) seenLocalKeys.add(docIdKey(doc.id));
    }
    // Deleted here, not yet on Drive.
    const owned = versionOwnedKeys();
    const deletions = deps.ledger.rows().filter(row =>
      !owned.has(ownershipKey(row.id)) && !seenLocalKeys.has(docIdKey(row.id))).length;
    return notOnDrive().length + deletions;
  }

  async function run(): Promise<RunOutcome> {
    function noteKept(copy: KeptCopy, otherDevice: string): void {
      const id = toConflictCopyId(copy.id);
      if (id === null) return;
      const at_ms = deps.now();
      const conflict: ConflictCopy = { id, name: copy.name, item: copy.item, otherDevice, from: deps.ledger.deviceId(), at_ms };
      deps.ledger.addConflict(conflict);
      const item = copy.id.kind;
      if (item === 'project' || item === 'driver' || item === 'pr') {
        deps.progress.moved({ kind: 'keptBoth', at_ms, item, name: copy.item, copyName: copy.name, device: otherDevice });
      }
    }

    /** Each local doc's name, by doc key, as this run found or wrote it. */
    const localNames = new Map<string, string>();
    /** A project's name, for its Bin mark: as this run knows it, else as last remembered. */
    function projectName(uuid: string): string {
      const id: DocId = { kind: 'project', uuid };
      return localNames.get(docIdKey(id)) ?? deps.ledger.nameOf(id);
    }
    function nameOf(bucket: LocalDocs, doc: LocalDoc): string {
      return doc.id.kind === 'projectBin' ? projectName(doc.id.uuid) : bucket.nameOf(doc);
    }
    /** The name of a doc that may be gone here: as this run found it, else as last remembered. */
    function goneName(id: DocId): string {
      if (id.kind === 'projectBin') return projectName(id.uuid);
      return localNames.get(docIdKey(id)) ?? deps.ledger.nameOf(id);
    }
    function moved(direction: 'up' | 'down', change: 'saved' | 'deleted', id: DocId, name: string, device: string): void {
      const activity: SyncActivity = { kind: 'moved', at_ms: deps.now(), direction, change, item: id.kind, name, device };
      deps.progress.moved(activity);
    }

    deps.progress.started();
    let removedDuplicates = 0;
    let skippedNewer = 0;

    /** Of several Drive files for one doc, keeps the newest (highest seq) and deletes the rest. */
    async function keepNewestCopies(docs: readonly CloudMeta[]): Promise<CloudResult<readonly CloudMeta[]>> {
      const byDoc = new Map<string, CloudMeta[]>();
      for (const doc of docs) {
        const key = docIdKey(doc.id);
        byDoc.set(key, [...(byDoc.get(key) ?? []), doc]);
      }
      const kept: CloudMeta[] = [];
      for (const copies of byDoc.values()) {
        const [newest, ...older] = [...copies].sort((a, b) => b.seq - a.seq || b.revision.toString().localeCompare(a.revision.toString()));
        if (newest === undefined) continue;
        kept.push(newest);
        for (const copy of older) {
          const res = await deps.cloud.removeFile(copy.fileId);
          if (res.kind !== 'ok') return res;
          removedDuplicates++;
        }
      }
      return { kind: 'ok', value: kept };
    }
    // 1. Check bucket readability
    for (const bucket of deps.local) {
      const read = bucket.list();
      if (read.kind === 'unreadable') {
        return {
          kind: 'refused',
          reason: 'bucketUnreadable',
          pendingLocal: countPendingLocal(),
        };
      }
    }

    // 2. Pull remote changes
    const cursor = deps.ledger.cursor();
    const remoteDocs = new Map<string, CloudMeta>();
    let newCursor: ChangeCursor | null = null;
    // True when remoteDocs holds only what changed since the cursor, not every Drive file.
    let changesOnly = false;

    const account = versioned?.versionSync.account() ?? null;
    let inventory: CloudFileList | null = null;
    if (versioned !== null) {
      if (!account) return { kind: 'reconnect', pendingLocal: countPendingLocal() };
      const listed = await deps.cloud.listAll();
      if (versioned.versionSync.account() !== account) return { kind: 'reconnect', pendingLocal: countPendingLocal() };
      if (listed.kind !== 'ok') return mapCloudError(listed, 0);
      inventory = listed.value;
    }

    if (cursor !== null) {
      const changes = await deps.cloud.changesSince(cursor);
      if (changes.kind === 'ok') {
        newCursor = changes.value.kind === 'done' ? changes.value.newStart : changes.value.next;
        changesOnly = true;
        skippedNewer += changes.value.skipped;
        for (const change of changes.value.changed) {
          if ('id' in change) remoteDocs.set(docIdKey(change.id), change);
        }
      } else if (changes.kind !== 'cursorExpired') {
        return mapCloudError(changes, 0);
      }
    }
    if (!changesOnly && inventory === null) {
      const listed = await deps.cloud.listAll();
      if (listed.kind !== 'ok') return mapCloudError(listed, 0);
      inventory = listed.value;
    }

    let pulledCount = 0;
    let pushedCount = 0;
    let heldCount = 0;
    let backupRan = false;
    let backupRefused: RoomShortfall | null = null;
    function guard<T>(reason: 'sync', action: () => T): Guarded<T> {
      if (backupRan) return { kind: 'ran', value: action() };
      const guarded = deps.backup.guard(reason, action);
      if (guarded.kind === 'ran') backupRan = true;
      return guarded;
    }
    let excluded: ReadonlySet<string> = new Set();
    if (versioned !== null && account && inventory !== null) {
      const versions = await versioned.versionSync.store.list();
      if (versioned.versionSync.account() !== account) return { kind: 'reconnect', pendingLocal: countPendingLocal() };
      if (versions.kind !== 'ok') return mapCloudError(versions, 0);

      const indexes = versioned.ledger.versionIndexes();
      const index = indexes.find(item => item.account === account) ?? { account, documents: [], maxSeq: 0 };
      const owned = new Set(index.documents.filter(doc => doc.owner === 'v2').map(doc => ownershipKey(doc.id)));
      const legacyIds = [
        ...inventory.docs.map(doc => doc.id),
        ...[...remoteDocs.values()].map(doc => doc.id),
        ...deps.ledger.rows().map(row => row.id),
      ];
      for (const bucket of deps.local) {
        const read = bucket.list();
        if (read.kind === 'unreadable') return { kind: 'refused', reason: 'bucketUnreadable', pendingLocal: countPendingLocal() };
        for (const doc of read.docs) {
          if (!owned.has(ownershipKey(doc.id))) legacyIds.push(doc.id);
        }
      }
      const pass = reconcileVersions({
        index, otherAccounts: indexes.filter(item => item.account !== account),
        histories: versions.value, legacyIds, local: deps.local, layout: deps.layout, now: deps.now, guard,
        moved: (id, state, name, device) => moved('down', state === 'live' ? 'saved' : 'deleted', id, name, device),
        writing: writer?.writing() ?? new Set(),
      });
      if (!versioned.ledger.setVersionIndex(pass.index)) {
        return mapCloudError({ kind: 'malformed', reason: 'Unable to persist the version index' }, 0);
      }
      excluded = pass.excluded;
      pulledCount = pass.pulled;
      heldCount = pass.held;
      backupRefused = pass.shortfall;
    }
    function routedToLegacy(id: DocId): boolean {
      const key = ownershipKey(id);
      return !excluded.has(key) && !writer?.isWriting(key);
    }

    if (!changesOnly && inventory !== null) {
      const kept = await keepNewestCopies(inventory.docs.filter(doc => routedToLegacy(doc.id)));
      if (kept.kind !== 'ok') return mapCloudError(kept, 0);
      for (const doc of kept.value) remoteDocs.set(docIdKey(doc.id), doc);
      skippedNewer += inventory.skipped;
      if (inventory.next !== null) {
        newCursor = inventory.next;
      } else {
        const start = await deps.cloud.startCursor();
        if (start.kind === 'ok') newCursor = start.value;
      }
    } else {
      for (const [key, doc] of remoteDocs) {
        if (!routedToLegacy(doc.id)) remoteDocs.delete(key);
      }
    }

    // Lamport observe all seen remote seqs
    for (const meta of remoteDocs.values()) {
      deps.ledger.observe(meta.seq);
    }

    // Index local docs
    const localDocs = new Map<string, LocalDoc>();
    for (const bucket of deps.local) {
      const read = bucket.list();
      if (read.kind === 'ok') {
        for (const doc of read.docs) {
          if (!routedToLegacy(doc.id)) continue;
          localDocs.set(docIdKey(doc.id), doc);
          if (doc.id.kind !== 'projectBin') localNames.set(docIdKey(doc.id), bucket.nameOf(doc));
        }
      }
    }

    // Index ledger rows
    const ledgerRows = new Map<string, LedgerRow>();
    for (const row of deps.ledger.rows()) {
      if (routedToLegacy(row.id)) ledgerRows.set(docIdKey(row.id), row);
    }

    // A changes-only pull omits every Drive file that did not change since the cursor. Such a file
    // is, for this device, exactly what its ledger row says: unchanged, at that revision and hash.
    const unchangedSinceLedger = new Set<string>();
    if (changesOnly) {
      for (const [key, row] of ledgerRows) {
        if (remoteDocs.has(key)) continue;
        unchangedSinceLedger.add(key);
        remoteDocs.set(key, {
          id: row.id,
          fileId: row.fileId,
          revision: row.revision,
          parentRevision: null,
          layout: deps.layout,
          seq: row.seq,
          writer: '',
          device: '',
          deleted: false,
          remoteHash: row.hash,
        });
      }
    }

    // Collect all doc keys
    const allKeys = new Set<string>([
      ...localDocs.keys(),
      ...ledgerRows.keys(),
      ...remoteDocs.keys(),
    ]);

    const plannedLocalWrites: PlannedLocalWrite[] = [];
    const plannedLocalRemoves: PlannedLocalRemove[] = [];
    const plannedConflicts: PlannedConflict[] = [];
    const plannedPushes: PlannedPush[] = [];
    const heldDocKeys = new Set<string>();

    for (const key of allKeys) {
      const localDoc = localDocs.get(key) ?? null;
      const ledgerRow = ledgerRows.get(key) ?? null;
      const remoteMeta = remoteDocs.get(key) ?? null;

      let id: DocId;
      if (localDoc !== null) id = localDoc.id;
      else if (ledgerRow !== null) id = ledgerRow.id;
      else if (remoteMeta !== null) id = remoteMeta.id;
      else continue;

      const bucket = getBucket(id.kind);
      if (bucket === null) continue;

      const localHash = localDoc !== null ? bodyHashOf(localDoc.body) : null;

      // Handle held docs (remote layout > app layout)
      if (remoteMeta !== null && remoteMeta.layout > deps.layout) {
        heldCount++;
        heldDocKeys.add(key);
        continue;
      }

      // Check remote content if needed
      let remoteBody: string | null = null;
      let remoteHash: BodyHash | null = remoteMeta?.remoteHash ?? null;

      if (remoteMeta !== null && !remoteMeta.deleted) {
        const canSkipRead = unchangedSinceLedger.has(key) || (
          localDoc !== null &&
          localHash !== null &&
          remoteMeta.remoteHash !== null &&
          remoteMeta.remoteHash.toString() === localHash.toString());

        if (!canSkipRead) {
          const readRes = await deps.cloud.read(remoteMeta.fileId);
          if (readRes.kind !== 'ok') {
            return mapCloudError(readRes, pushedCount);
          }
          let fetchedBody = readRes.value.body;
          if (remoteMeta.layout < deps.layout) {
            const migrated = bucket.migrate({
              id,
              body: fetchedBody,
              layout: remoteMeta.layout,
            });
            if (migrated !== null) {
              fetchedBody = migrated;
              // The hash Drive holds is of the older body; the rules compare this device's current
              // body with the remote's, so it is the migrated body's hash that counts.
              remoteHash = bodyHashOf(migrated);
            }
          }
          remoteBody = fetchedBody;
          if (remoteHash === null) {
            remoteHash = bodyHashOf(fetchedBody);
          }
        } else {
          // An unchanged file's body is never needed: the rules can only push or do nothing.
          remoteBody = localDoc?.body ?? null;
        }
      }

      // Pure rule decision
      const decided = decideDocSync({
        id,
        local: localDoc !== null && localHash !== null ? { hash: localHash, layout: localDoc.layout } : null,
        ledger: ledgerRow !== null ? { hash: ledgerRow.hash, revision: ledgerRow.revision, seq: ledgerRow.seq } : null,
        remote: remoteMeta === null ? null : {...remoteMeta, remoteHash},
        appLayout: deps.layout,
        deviceId: deps.ledger.deviceId().text,
        prospectiveSeq: ledgerRow !== null ? ledgerRow.seq + 1 : 1,
      });
      // A remote doc below the app layout that is the same project once upgraded is not a conflict and
      // not an edit: it is upgraded the way the local store was, and the upgraded doc replaces it on Drive.
      const action: SyncRuleAction = remoteMeta !== null && !remoteMeta.deleted && remoteMeta.layout < deps.layout
        && localDoc !== null && (decided.kind === 'nothing' || decided.kind === 'adopt')
        ? { kind: 'pushUpdate', expectedRevision: remoteMeta.revision }
        : decided;

      switch (action.kind) {
        case 'nothing':
          break;

        case 'held':
          heldCount++;
          heldDocKeys.add(key);
          break;

        case 'adopt': {
          const adoptHash = localHash ?? action.remote.remoteHash ?? remoteHash;
          if (adoptHash !== null) {
            deps.ledger.set({
              id,
              fileId: action.remote.fileId,
              revision: action.remote.revision,
              hash: adoptHash,
              seq: action.remote.seq,
            });
            if (ledgerRow === null || ledgerRow.revision.toString() !== action.remote.revision.toString()) {
              pulledCount++;
            }
          }
          break;
        }

        case 'applyRemote':
          if (remoteBody !== null && remoteHash !== null) {
            plannedLocalWrites.push({
              kind: 'applyRemote',
              bucket,
              doc: { id, body: remoteBody, layout: deps.layout },
              from: action.remote.device,
              row: {
                id,
                fileId: action.remote.fileId,
                revision: action.remote.revision,
                hash: remoteHash,
                seq: action.remote.seq,
              },
              replacesExisting: localDoc !== null,
            });
          }
          break;

        case 'removeLocal':
          plannedLocalRemoves.push({
            kind: 'removeLocal',
            bucket,
            id,
            from: remoteMeta?.device ?? '',
          });
          break;

        case 'conflict':
          if (localDoc !== null && remoteBody !== null && remoteHash !== null) {
            plannedConflicts.push({
              kind: 'conflict',
              bucket,
              localDoc,
              remoteDoc: { id, body: remoteBody, layout: deps.layout },
              remoteMeta: action.remote,
              remoteHash,
              replacesExisting: true,
            });
          }
          break;

        case 'dropLedger':
          deps.ledger.drop(id);
          break;

        case 'pushCreate':
          if (localDoc !== null && localHash !== null) {
            plannedPushes.push({
              kind: 'pushCreate',
              docId: id,
              bucket,
              body: localDoc.body,
              hash: localHash,
            });
          }
          break;

        case 'pushUpdate':
          if (localDoc !== null && localHash !== null) {
            // No known Drive file for this doc: it is pushed as new, never skipped.
            const fileId = ledgerRow?.fileId ?? remoteMeta?.fileId ?? null;
            const pushed = { docId: id, bucket, body: localDoc.body, hash: localHash };
            plannedPushes.push(fileId === null
              ? { ...pushed, kind: 'pushCreate' }
              : { ...pushed, kind: 'pushUpdate', fileId, expectedRevision: action.expectedRevision });
          }
          break;

        case 'pushTombstone':
          if (ledgerRow !== null) {
            plannedPushes.push({
              kind: 'pushTombstone',
              docId: id,
              bucket,
              body: '',
              hash: ledgerRow.hash,
              fileId: ledgerRow.fileId,
              expectedRevision: action.expectedRevision,
            });
          }
          break;
      }
    }

    // 3. Local writes & backup guard
    const hasDestructive =
      plannedLocalRemoves.length > 0 ||
      plannedLocalWrites.some(w => w.replacesExisting) ||
      plannedConflicts.some(c => c.replacesExisting);

    if (hasDestructive) {
      const guardRes = guard('sync', () => {
        applyLocalWrites();
      });
      if (guardRes.kind === 'refused') {
        backupRefused = guardRes.shortfall;
      }
    } else {
      applyLocalWrites();
    }

    function applyLocalWrites(): void {
      // Named first, so a Bin mark pulled with its project is named by the project.
      for (const w of plannedLocalWrites) {
        if (w.doc.id.kind !== 'projectBin') localNames.set(docIdKey(w.doc.id), w.bucket.nameOf(w.doc));
      }
      for (const w of plannedLocalWrites) {
        w.bucket.put(w.doc, w.from);
        deps.ledger.set({ ...w.row, hash: storedHashOf(w.bucket, w.doc.id) ?? w.row.hash });
        pulledCount++;
        moved('down', 'saved', w.doc.id, nameOf(w.bucket, w.doc), w.from);
      }
      for (const r of plannedLocalRemoves) {
        r.bucket.remove(r.id);
        deps.ledger.drop(r.id);
        pulledCount++;
        moved('down', 'deleted', r.id, goneName(r.id), r.from);
      }
      for (const c of plannedConflicts) {
        // Remote wins the original id
        c.bucket.put(c.remoteDoc, c.remoteMeta.device);
        deps.ledger.set({
          id: c.remoteDoc.id,
          fileId: c.remoteMeta.fileId,
          revision: c.remoteMeta.revision,
          hash: storedHashOf(c.bucket, c.remoteDoc.id) ?? c.remoteHash,
          seq: c.remoteMeta.seq,
        });
        pulledCount++;

        // Local body becomes a conflict copy
        const copyRes = c.bucket.putConflictCopy(c.localDoc, deps.deviceName, deps.now());
        if (copyRes !== 'refused') {
          noteKept(copyRes, c.remoteMeta.device);
          const copyBody = storedBodyOf(c.bucket, copyRes.id) ?? copyRes.body;
          const copyHash = bodyHashOf(copyBody);
          if (copyHash !== null) {
            plannedPushes.push({
              kind: 'pushCreate',
              docId: copyRes.id,
              bucket: c.bucket,
              body: copyBody,
              hash: copyHash,
            });
          }
        }
      }
    }

    // 4. Push local changes: new items CREATE_CONCURRENCY at a time, then changes and deletions
    // one at a time (each reads the Drive head before it writes).
    const creates = plannedPushes.filter(
      (push): push is PlannedPush & { readonly kind: 'pushCreate' } =>
        push.kind === 'pushCreate' && !heldDocKeys.has(docIdKey(push.docId)));
    let nextCreate = 0;
    let createFailure: CloudError | null = null;
    async function createWorker(): Promise<void> {
      while (createFailure === null && nextCreate < creates.length) {
        const push = creates[nextCreate++];
        if (push === undefined) return;
        const meta: WriteMeta = {
          parentRevision: null,
          layout: deps.layout,
          seq: deps.ledger.nextSeq(),
          writer: deps.ledger.deviceId().text,
          device: deps.deviceName.text,
          hash: push.hash,
        };
        const res = await deps.cloud.create(push.docId, push.body, meta);
        if (res.kind !== 'ok') {
          createFailure ??= res;
          return;
        }
        deps.ledger.set({
          id: push.docId,
          fileId: res.value.fileId,
          revision: res.value.revision,
          hash: push.hash,
          seq: res.value.seq,
        });
        pushedCount++;
        deps.progress.pushed(pushedCount);
        moved('up', 'saved', push.docId, nameOf(push.bucket, { id: push.docId, body: push.body, layout: deps.layout }), '');
      }
    }
    await Promise.all(Array.from({ length: Math.min(CREATE_CONCURRENCY, creates.length) }, createWorker));
    if (createFailure !== null) {
      return mapCloudError(createFailure, pushedCount);
    }

    for (const push of plannedPushes) {
      if (heldDocKeys.has(docIdKey(push.docId))) {
        continue;
      }

      if (push.kind === 'pushCreate') {
        continue;
      } else if (push.kind === 'pushUpdate') {
        const meta: WriteMeta = {
          parentRevision: push.expectedRevision,
          layout: deps.layout,
          seq: deps.ledger.nextSeq(),
          writer: deps.ledger.deviceId().text,
          device: deps.deviceName.text,
          hash: push.hash,
        };
        const res = await deps.cloud.update(push.fileId, push.expectedRevision, push.body, meta);
        if (res.kind === 'moved') {
          // OVERWRITE RACE
          deps.ledger.observe(res.head.seq);
          if (res.head.layout > deps.layout) {
            heldCount++;
            heldDocKeys.add(docIdKey(push.docId));
            continue;
          }

          if (res.head.remoteHash !== null && res.head.remoteHash.toString() === push.hash.toString()) {
            // Adopt
            deps.ledger.set({
              id: push.docId,
              fileId: res.head.fileId,
              revision: res.head.revision,
              hash: push.hash,
              seq: res.head.seq,
            });
          } else {
            const headRead = await deps.cloud.read(res.head.fileId);
            if (headRead.kind !== 'ok') {
              return mapCloudError(headRead, pushedCount);
            }
            const headHash = headRead.value.meta.remoteHash ?? bodyHashOf(headRead.value.body);

            if (push.docId.kind === 'settings' || push.docId.kind === 'favourites' || push.docId.kind === 'projectBin') {
              // One version wins: higher seq wins
              if (res.head.seq > meta.seq || (res.head.seq === meta.seq && res.head.writer > meta.writer)) {
                const pulledDoc: LocalDoc = { id: push.docId, body: headRead.value.body, layout: deps.layout };
                push.bucket.put(pulledDoc, res.head.device);
                deps.ledger.set({
                  id: push.docId,
                  fileId: res.head.fileId,
                  revision: res.head.revision,
                  hash: headHash ?? push.hash,
                  seq: res.head.seq,
                });
                pulledCount++;
                moved('down', 'saved', push.docId, nameOf(push.bucket, pulledDoc), res.head.device);
              } else {
                // Retry push with expected revision = head
                const retryRes = await deps.cloud.update(push.fileId, res.head.revision, push.body, {
                  ...meta,
                  parentRevision: res.head.revision,
                });
                if (retryRes.kind === 'ok') {
                  deps.ledger.set({
                    id: push.docId,
                    fileId: retryRes.value.fileId,
                    revision: retryRes.value.revision,
                    hash: push.hash,
                    seq: retryRes.value.seq,
                  });
                  pushedCount++;
                  deps.progress.pushed(pushedCount);
                  moved('up', 'saved', push.docId, nameOf(push.bucket, { id: push.docId, body: push.body, layout: deps.layout }), '');
                }
              }
            } else {
              // Multi-doc: keep both!
              const doConflict = () => {
                push.bucket.put({ id: push.docId, body: headRead.value.body, layout: deps.layout }, res.head.device);
                deps.ledger.set({
                  id: push.docId,
                  fileId: res.head.fileId,
                  revision: res.head.revision,
                  hash: headHash ?? push.hash,
                  seq: res.head.seq,
                });
                pulledCount++;

                const copyRes = push.bucket.putConflictCopy(
                  { id: push.docId, body: push.body, layout: deps.layout },
                  deps.deviceName,
                  deps.now()
                );
                return copyRes;
              };

              let copyRes: KeptCopy | 'refused';
              if (!backupRan) {
                const g = deps.backup.guard('sync', () => doConflict());
                if (g.kind === 'ran') {
                  copyRes = g.value;
                  backupRan = true;
                } else {
                  copyRes = 'refused';
                }
              } else {
                copyRes = doConflict();
              }

              if (copyRes !== 'refused') {
                noteKept(copyRes, res.head.device);
                const copyBody = storedBodyOf(push.bucket, copyRes.id) ?? copyRes.body;
                const copyMeta: WriteMeta = {
                  parentRevision: null,
                  layout: deps.layout,
                  seq: deps.ledger.nextSeq(),
                  writer: deps.ledger.deviceId().text,
                  device: deps.deviceName.text,
                  hash: bodyHashOf(copyBody) ?? push.hash,
                };
                const createRes = await deps.cloud.create(copyRes.id, copyBody, copyMeta);
                if (createRes.kind === 'ok') {
                  pushedCount++;
                  deps.progress.pushed(pushedCount);
                  moved('up', 'saved', copyRes.id, copyRes.name, '');
                }
              }
            }
          }
        } else if (res.kind !== 'ok') {
          return mapCloudError(res, pushedCount);
        } else {
          deps.ledger.set({
            id: push.docId,
            fileId: res.value.fileId,
            revision: res.value.revision,
            hash: push.hash,
            seq: res.value.seq,
          });
          pushedCount++;
          deps.progress.pushed(pushedCount);
          moved('up', 'saved', push.docId, nameOf(push.bucket, { id: push.docId, body: push.body, layout: deps.layout }), '');
        }
      } else {
        const meta: WriteMeta = {
          parentRevision: push.expectedRevision,
          layout: deps.layout,
          seq: deps.ledger.nextSeq(),
          writer: deps.ledger.deviceId().text,
          device: deps.deviceName.text,
          hash: push.hash,
        };
        const res = await deps.cloud.tombstone(push.fileId, push.expectedRevision, meta);
        if (res.kind === 'moved') {
          deps.ledger.observe(res.head.seq);
          if (res.head.deleted) {
            deps.ledger.drop(push.docId);
          }
        } else if (res.kind !== 'ok') {
          return mapCloudError(res, pushedCount);
        } else {
          deps.ledger.drop(push.docId);
          pushedCount++;
          deps.progress.pushed(pushedCount);
          moved('up', 'deleted', push.docId, goneName(push.docId), '');
        }
      }
    }

    // 5. Purge tombstones older than 90 days
    for (const meta of remoteDocs.values()) {
      if (meta.deleted) {
        const key = docIdKey(meta.id);
        const hasLocalRef = localDocs.has(key) || deps.ledger.row(meta.id) !== null;
        if (shouldPurgeTombstone(meta, hasLocalRef, deps.now())) {
          await deps.cloud.purge(meta.fileId);
        }
      }
    }

    // 6. Remember each doc's name, so a later deletion is named.
    const named: (readonly [DocId, string])[] = [];
    for (const id of [...[...localDocs.values()].map(d => d.id), ...plannedLocalWrites.map(w => w.doc.id)]) {
      const name = localNames.get(docIdKey(id));
      if (name !== undefined) named.push([id, name]);
    }
    deps.ledger.rememberNames(named);

    // 7. Update cursor
    // A held version-only pass leaves even the legacy cursor untouched.
    if (newCursor !== null && (versioned === null ||
        (newCursor.value !== cursor?.value && (heldCount === 0 || remoteDocs.size > 0 || pushedCount > 0)))) {
      deps.ledger.setCursor(newCursor);
    }

    if (backupRefused !== null) {
      return {
        kind: 'refused',
        reason: 'noRoom',
        shortfall: backupRefused,
        pendingLocal: countPendingLocal(),
      };
    }

    return {
      kind: 'synced',
      pulled: pulledCount,
      pushed: pushedCount,
      conflicts: deps.ledger.conflicts(),
      held: heldCount,
      left: countPendingLocal(),
      removedDuplicates,
      skippedNewer,
    };
  }

  function mapCloudError(err: CloudError, pushedSoFar: number): RunOutcome {
    switch (err.kind) {
      case 'offline':
      case 'quota':
        return { kind: 'stopped', reason: err.kind, pushedSoFar, pendingLocal: countPendingLocal() };
      case 'unauthorised':
        return { kind: 'reconnect', pendingLocal: countPendingLocal() };
      case 'faulted':
        return { kind: 'failed', fault: err.fault, pendingLocal: countPendingLocal() };
      case 'malformed':
        return { kind: 'failed', fault: cloudFaultOf('request', 0, err.reason, ''), pendingLocal: countPendingLocal() };
      case 'failed':
        return { kind: 'failed', fault: cloudFaultOf('request', err.status, err.reason, ''), pendingLocal: countPendingLocal() };
      case 'moved':
      case 'cursorExpired':
        return { kind: 'failed', fault: cloudFaultOf('request', 0, err.kind, ''), pendingLocal: countPendingLocal() };
    }
  }

  return {
    run: writer === null ? run : () => writer.serialise(run),
    pendingLocal: countPendingLocal,
    notOnDrive,
    readTips(id) {
      const key = ownershipKey(id);
      const document = accountIndex()?.documents.find(doc => ownershipKey(doc.id) === key);
      return document === undefined ? [] : tipsOf(document);
    },
    submitVersionAction(action) {
      return writer === null ? Promise.resolve({ kind: 'refused', reason: 'legacyOwned' }) : writer.submit(action);
    },
  };
}
