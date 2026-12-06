import type { KeyValueStorage } from '../storage/keyValueStorage.js';
import {
  BodyHash,
  ChangeCursor,
  type ConflictCopy,
  DeviceId,
  type DocId,
  docIdEquals,
  DriverId,
  field,
  FileId,
  PrId,
  ProjectId,
  RevisionId,
  docFileName,
  parseSyncActivity,
  VersionId,
  type VersionDocId,
  type VersionRecord,
  type SyncActivity,
  withActivity,
} from '@openisd/design/cloud';

/** Where the ledger is stored; absent on a device that never synced. */
export const LEDGER_KEY = 'openisd_cloud_state';

interface StoredRow {
  readonly id: DocId;
  readonly fileId: string;
  readonly revision: string;
  readonly hash: string;
  readonly seq: number;
}

interface StoredConflict {
  readonly id: { readonly kind: 'project' | 'driver' | 'pr'; readonly text: string };
  readonly name: string;
  readonly item: string;
  readonly otherDevice: string;
  readonly from: string;
  readonly at_ms: number;
}

export interface AppliedVersion {
  readonly version: VersionId;
  readonly state: 'live' | 'deleted';
  /** Hash of the body held locally, including a project kept in the Bin. */
  readonly hash: string | null;
}

export interface IndexedVersion {
  readonly record: Omit<VersionRecord, 'payload' | 'format'>;
  readonly fileIds: readonly FileId[];
}

export type VersionOwnership =
  | { readonly id: VersionDocId; readonly owner: 'legacy' }
  | {
      readonly id: VersionDocId;
      readonly owner: 'v2';
      readonly versions: readonly IndexedVersion[];
      readonly applied: AppliedVersion | null;
    };

export interface VersionIndex {
  readonly account: string;
  readonly documents: readonly VersionOwnership[];
  readonly maxSeq: number;
}

interface StoredLedger {
  readonly rows: readonly StoredRow[];
  readonly cursor: string | null;
  readonly conflicts: readonly StoredConflict[];
  readonly deviceId: string;
  readonly maxSeq: number;
  /** What sync moved lately, newest first, at most SYNC_ACTIVITY_KEPT. */
  readonly activity: readonly SyncActivity[];
  /** The name each synced doc was last known by, by its Drive file name: what a deletion is named by
   *  once the doc itself is gone. */
  readonly names: Readonly<Record<string, string>>;
  readonly account?: string;
  readonly v2?: unknown;
}

function parseDocId(val: unknown): DocId | null {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) return null;
  const kind = field(val, 'kind');
  if (kind === 'settings') return { kind: 'settings' };
  if (kind === 'favourites') return { kind: 'favourites' };
  if (kind === 'project' || kind === 'driver' || kind === 'pr' || kind === 'projectBin') {
    const uuid = field(val, 'uuid');
    if (typeof uuid === 'string' && uuid.length > 0) {
      return { kind, uuid };
    }
  }
  return null;
}

function parseStoredRow(val: unknown): StoredRow | null {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) return null;
  const id = parseDocId(field(val, 'id'));
  if (id === null) return null;
  const fileId = field(val, 'fileId');
  if (typeof fileId !== 'string') return null;
  const revision = field(val, 'revision');
  if (typeof revision !== 'string') return null;
  const hash = field(val, 'hash');
  if (typeof hash !== 'string') return null;
  const seq = field(val, 'seq');
  if (typeof seq !== 'number' || !Number.isFinite(seq)) return null;
  return { id, fileId, revision, hash, seq };
}

function parseStoredConflict(val: unknown): StoredConflict | null {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) return null;
  const idVal = field(val, 'id');
  if (typeof idVal !== 'object' || idVal === null || Array.isArray(idVal)) return null;
  const kindVal = field(idVal, 'kind');
  if (kindVal !== 'project' && kindVal !== 'driver' && kindVal !== 'pr') return null;
  const textVal = field(idVal, 'text');
  if (typeof textVal !== 'string' || textVal === '') return null;
  const nameVal = field(val, 'name');
  if (typeof nameVal !== 'string') return null;
  const fromVal = field(val, 'from');
  if (typeof fromVal !== 'string' || fromVal === '') return null;
  const atMsVal = field(val, 'at_ms');
  if (typeof atMsVal !== 'number' || !Number.isFinite(atMsVal)) return null;
  // A conflict stored before the item and device were recorded names only the copy.
  const itemVal = field(val, 'item');
  const otherDeviceVal = field(val, 'otherDevice');
  return {
    id: { kind: kindVal, text: textVal },
    name: nameVal,
    item: typeof itemVal === 'string' && itemVal !== '' ? itemVal : nameVal,
    otherDevice: typeof otherDeviceVal === 'string' ? otherDeviceVal : '',
    from: fromVal,
    at_ms: atMsVal,
  };
}

function objectOf(value: unknown): object | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : null;
}

function parseIndexedVersion(value: unknown, doc: VersionDocId): IndexedVersion | null {
  const entry = objectOf(value);
  if (entry === null) return null;
  const record = objectOf(field(entry, 'record'));
  const locations = field(entry, 'fileIds');
  if (record === null || !Array.isArray(locations) || locations.length === 0) return null;

  const version = VersionId.of(field(record, 'version'));
  const sourceValue = field(record, 'source');
  const source = VersionId.of(sourceValue);
  const parentValues = field(record, 'parents');
  const action = field(record, 'action');
  const state = field(record, 'state');
  const layout = field(record, 'layout');
  const writer = field(record, 'writer');
  const device = field(record, 'device');
  const seq = field(record, 'seq');
  const checksum = field(record, 'checksum');
  if (!version || (sourceValue !== null && source === null) || !Array.isArray(parentValues) ||
      (action !== 'save' && action !== 'delete' && action !== 'restore' && action !== 'choose') ||
      (state !== 'live' && state !== 'deleted') || typeof layout !== 'number' ||
      typeof writer !== 'string' || typeof device !== 'string' || typeof seq !== 'number' ||
      typeof checksum !== 'string') return null;

  const parents: VersionId[] = [];
  for (const value of parentValues) {
    const parent = VersionId.of(value);
    if (parent === null) return null;
    parents.push(parent);
  }
  const fileIds: FileId[] = [];
  for (const location of locations) {
    if (typeof location !== 'string') return null;
    const fileId = FileId.of(location);
    if (fileId === null) return null;
    fileIds.push(fileId);
  }
  return { record: { version, doc, layout, action, parents, writer, device, seq, state, source, checksum }, fileIds };
}

function parseApplied(value: unknown, versions: readonly IndexedVersion[]): AppliedVersion | null {
  const applied = objectOf(value);
  if (applied === null) return null;
  const version = VersionId.of(field(applied, 'version'));
  const state = field(applied, 'state');
  const hash = field(applied, 'hash');
  if (version === null || (state !== 'live' && state !== 'deleted') ||
      (typeof hash !== 'string' && hash !== null)) return null;
  if (!versions.some(entry => entry.record.version.value === version.value && entry.record.state === state)) return null;
  return { version, state, hash };
}

function parseOwnership(value: unknown): VersionOwnership | null {
  const doc = objectOf(value);
  if (doc === null) return null;
  const id = parseDocId(field(doc, 'id'));
  if (id === null || id.kind === 'projectBin') return null;
  const owner = field(doc, 'owner');
  if (owner === 'legacy') return { id, owner };
  const rawVersions = field(doc, 'versions');
  if (owner !== 'v2') return null;
  const hold: VersionOwnership = { id, owner, versions: [], applied: null };
  if (!Array.isArray(rawVersions)) return hold;
  const versions: IndexedVersion[] = [];
  for (const item of rawVersions) {
    const receipt = parseIndexedVersion(item, id);
    if (receipt === null) return hold;
    versions.push(receipt);
  }
  return { id, owner, versions, applied: parseApplied(field(doc, 'applied'), versions) };
}

function parseVersionIndexes(value: unknown): VersionIndex[] {
  const indexes: VersionIndex[] = [];
  if (!Array.isArray(value)) return indexes;
  for (const item of value) {
    const index = objectOf(item);
    if (index === null) continue;
    const account = field(index, 'account');
    const maxSeq = field(index, 'maxSeq');
    const documents = field(index, 'documents');
    if (typeof account !== 'string' || account === '' || typeof maxSeq !== 'number' ||
        !Number.isSafeInteger(maxSeq) || maxSeq < 0 || !Array.isArray(documents)) continue;
    const parsed: VersionOwnership[] = [];
    for (const doc of documents) {
      const ownership = parseOwnership(doc);
      if (ownership !== null) parsed.push(ownership);
    }
    indexes.push({ account, documents: parsed, maxSeq });
  }
  return indexes;
}

function parseStoredLedger(obj: unknown): StoredLedger | null {
  if (typeof obj !== 'object' || obj === null || Array.isArray(obj)) return null;
  const rowsVal = field(obj, 'rows');
  if (!Array.isArray(rowsVal)) return null;
  const parsedRows: StoredRow[] = [];
  for (const r of rowsVal) {
    const parsedRow = parseStoredRow(r);
    if (parsedRow !== null) {
      parsedRows.push(parsedRow);
    }
  }

  const cursorVal = field(obj, 'cursor');
  let cursor: string | null = null;
  if (cursorVal !== null && cursorVal !== undefined) {
    if (typeof cursorVal !== 'string') return null;
    cursor = cursorVal;
  }

  const conflictsVal = field(obj, 'conflicts');
  if (!Array.isArray(conflictsVal)) return null;
  const parsedConflicts: StoredConflict[] = [];
  for (const c of conflictsVal) {
    const parsedConflict = parseStoredConflict(c);
    if (parsedConflict !== null) {
      parsedConflicts.push(parsedConflict);
    }
  }

  const deviceIdVal = field(obj, 'deviceId');
  if (typeof deviceIdVal !== 'string') return null;

  const maxSeqVal = field(obj, 'maxSeq');
  if (typeof maxSeqVal !== 'number' || !Number.isFinite(maxSeqVal)) return null;

  // A ledger written before the activity list and names has neither.
  const activityVal = field(obj, 'activity');
  const activity = Array.isArray(activityVal)
    ? activityVal.map(parseSyncActivity).filter((a): a is SyncActivity => a !== null)
    : [];
  const namesVal = field(obj, 'names');
  const names: Record<string, string> = {};
  if (typeof namesVal === 'object' && namesVal !== null && !Array.isArray(namesVal)) {
    for (const [key, value] of Object.entries(namesVal)) if (typeof value === 'string') names[key] = value;
  }

  const account = field(obj, 'account');
  return {
    ...(typeof account === 'string' && account !== '' ? { account } : {}),
    rows: parsedRows,
    cursor,
    conflicts: parsedConflicts,
    deviceId: deviceIdVal,
    maxSeq: maxSeqVal,
    activity,
    names,
    ...('v2' in obj ? { v2: obj.v2 } : {}),
  };
}

function emptyLedger(): StoredLedger {
  return {
    rows: [],
    cursor: null,
    conflicts: [],
    deviceId: '',
    maxSeq: 0,
    activity: [],
    names: {},
  };
}

function readLedger(storage: KeyValueStorage): StoredLedger {
  const raw = storage.get(LEDGER_KEY);
  if (!raw) return emptyLedger();
  try {
    const parsed: unknown = JSON.parse(raw);
    const ledger = parseStoredLedger(parsed);
    if (ledger === null) return emptyLedger();
    return ledger;
  } catch {
    return emptyLedger();
  }
}

function writeLedger(storage: KeyValueStorage, ledger: StoredLedger): void {
  storage.set(LEDGER_KEY, JSON.stringify(ledger));
}

function mintDeviceId(random: () => Uint8Array): string {
  const bytes = random();
  const hex = Array.from(bytes).map(b => b.toString(16).padStart(2, '0')).join('');
  return hex !== '' ? hex : '00';
}

function getOrCreateDeviceId(storage: KeyValueStorage, random: () => Uint8Array): DeviceId {
  const ledger = readLedger(storage);
  const existing = DeviceId.of(ledger.deviceId);
  if (existing !== null) return existing;
  // mintDeviceId never returns an empty string, so DeviceId.of always accepts it.
  const deviceId = DeviceId.of(mintDeviceId(random));
  if (deviceId === null) throw new Error('mintDeviceId produced an empty id');
  const updated: StoredLedger = { ...ledger, deviceId: deviceId.text };
  writeLedger(storage, updated);
  return deviceId;
}

function conflictIdToStored(id: ProjectId | DriverId | PrId): { readonly kind: 'project' | 'driver' | 'pr'; readonly text: string } {
  if (id instanceof ProjectId) return { kind: 'project', text: id.text };
  if (id instanceof DriverId) return { kind: 'driver', text: id.text };
  return { kind: 'pr', text: id.text };
}

function conflictIdFromStored(stored: { readonly kind: 'project' | 'driver' | 'pr'; readonly text: string }): ProjectId | DriverId | PrId | null {
  switch (stored.kind) {
    case 'project':
      return ProjectId.of(stored.text);
    case 'driver':
      return DriverId.of(stored.text);
    case 'pr':
      return PrId.of(stored.text);
  }
}

function rebuildRow(stored: StoredRow): LedgerRow | null {
  const fileId = FileId.of(stored.fileId);
  const revision = RevisionId.of(stored.revision);
  const hash = BodyHash.of(stored.hash);
  if (fileId === null || revision === null || hash === null) return null;
  return {
    id: stored.id,
    fileId,
    revision,
    hash,
    seq: stored.seq,
  };
}

export interface LedgerRow {
  readonly id: DocId;
  readonly fileId: FileId;
  readonly revision: RevisionId;
  readonly hash: BodyHash;
  readonly seq: number;
}

export interface SyncLedger {
  rows(): LedgerRow[];
  row(id: DocId): LedgerRow | null;
  set(row: LedgerRow): void;
  drop(id: DocId): void;
  cursor(): ChangeCursor | null;
  setCursor(c: ChangeCursor | null): void;
  deviceId(): DeviceId;
  observe(seq: number): void;
  nextSeq(): number;
  conflicts(): ConflictCopy[];
  addConflict(c: ConflictCopy): void;
  clearConflict(id: ConflictCopy['id']): void;
  /** What sync moved lately, newest first. */
  activity(): readonly SyncActivity[];
  /** Keep `added` (oldest first) at the head of the activity list. */
  addActivity(added: readonly SyncActivity[]): void;
  /** The name doc `id` was last known by; '' when never known. */
  nameOf(id: DocId): string;
  /** Remember each doc's current name. */
  rememberNames(named: readonly (readonly [DocId, string])[]): void;
  /** The Drive account this device's sync ledger belongs to. */
  account(): string | null;
  /** Starts a fresh Drive baseline on an approved account change. */
  useAccount(account: string): boolean;
  forgetAll(): void;
}

export interface VersionSyncLedger extends SyncLedger {
  versionIndexes(): readonly VersionIndex[];
  setVersionIndex(index: VersionIndex): boolean;
}

export function createSyncLedger(deps: { readonly storage: KeyValueStorage; readonly random: () => Uint8Array }): VersionSyncLedger {
  const { storage, random } = deps;
  const deviceId = getOrCreateDeviceId(storage, random);

  function load(): StoredLedger {
    return readLedger(storage);
  }

  function save(ledger: StoredLedger): void {
    writeLedger(storage, ledger);
  }

  return {
    rows() {
      const ledger = load();
      const result: LedgerRow[] = [];
      for (const stored of ledger.rows) {
        const rebuilt = rebuildRow(stored);
        if (rebuilt !== null) result.push(rebuilt);
      }
      return result;
    },

    row(id: DocId) {
      const ledger = load();
      for (const stored of ledger.rows) {
        if (docIdEquals(stored.id, id)) {
          return rebuildRow(stored);
        }
      }
      return null;
    },

    set(row: LedgerRow) {
      const ledger = load();
      const storedRow: StoredRow = {
        id: row.id,
        fileId: row.fileId.toString(),
        revision: row.revision.toString(),
        hash: row.hash.toString(),
        seq: row.seq,
      };
      const existingIndex = ledger.rows.findIndex(r => docIdEquals(r.id, row.id));
      let newRows: StoredRow[];
      if (existingIndex >= 0) {
        newRows = [...ledger.rows];
        newRows[existingIndex] = storedRow;
      } else {
        newRows = [...ledger.rows, storedRow];
      }
      save({ ...ledger, rows: newRows, maxSeq: Math.max(ledger.maxSeq, row.seq) });
    },

    drop(id: DocId) {
      const ledger = load();
      const newRows = ledger.rows.filter(r => !docIdEquals(r.id, id));
      if (newRows.length !== ledger.rows.length) {
        save({ ...ledger, rows: newRows });
      }
    },

    cursor() {
      const ledger = load();
      if (ledger.cursor === null || ledger.cursor === '') return null;
      return ChangeCursor.of(ledger.cursor);
    },

    setCursor(c: ChangeCursor | null) {
      const ledger = load();
      save({ ...ledger, cursor: c !== null ? c.toString() : null });
    },

    deviceId() {
      return deviceId;
    },

    observe(seq: number) {
      if (seq < 0 || !Number.isFinite(seq)) return;
      const ledger = load();
      if (seq > ledger.maxSeq) {
        save({ ...ledger, maxSeq: seq });
      }
    },

    nextSeq() {
      const ledger = load();
      return ledger.maxSeq + 1;
    },

    conflicts() {
      const ledger = load();
      const result: ConflictCopy[] = [];
      for (const stored of ledger.conflicts) {
        const id = conflictIdFromStored(stored.id);
        const from = DeviceId.of(stored.from);
        if (id !== null && from !== null) {
          result.push({ id, name: stored.name, item: stored.item, otherDevice: stored.otherDevice, from, at_ms: stored.at_ms });
        }
      }
      return result;
    },

    addConflict(c: ConflictCopy) {
      const ledger = load();
      const stored: StoredConflict = {
        id: conflictIdToStored(c.id),
        name: c.name,
        item: c.item,
        otherDevice: c.otherDevice,
        from: c.from.text,
        at_ms: c.at_ms,
      };
      const existingIndex = ledger.conflicts.findIndex(
        st => st.id.kind === stored.id.kind && st.id.text === stored.id.text
      );
      let newConflicts: StoredConflict[];
      if (existingIndex >= 0) {
        newConflicts = [...ledger.conflicts];
        newConflicts[existingIndex] = stored;
      } else {
        newConflicts = [...ledger.conflicts, stored];
      }
      save({ ...ledger, conflicts: newConflicts });
    },

    clearConflict(id: ConflictCopy['id']) {
      const ledger = load();
      const storedId = conflictIdToStored(id);
      const newConflicts = ledger.conflicts.filter(
        st => !(st.id.kind === storedId.kind && st.id.text === storedId.text)
      );
      if (newConflicts.length !== ledger.conflicts.length) {
        save({ ...ledger, conflicts: newConflicts });
      }
    },

    activity() {
      return load().activity;
    },

    addActivity(added: readonly SyncActivity[]) {
      if (added.length === 0) return;
      const ledger = load();
      save({ ...ledger, activity: withActivity(ledger.activity, added) });
    },

    nameOf(id: DocId) {
      return load().names[docFileName(id)] ?? '';
    },

    rememberNames(named: readonly (readonly [DocId, string])[]) {
      const ledger = load();
      const names = { ...ledger.names };
      let changed = false;
      for (const [id, name] of named) {
        const key = docFileName(id);
        if (name === '' || names[key] === name) continue;
        names[key] = name;
        changed = true;
      }
      if (changed) save({ ...ledger, names });
    },

    versionIndexes() {
      return parseVersionIndexes(load().v2);
    },

    setVersionIndex(index) {
      if (index.account === '') return false;
      const ledger = load();
      const indexes = parseVersionIndexes(ledger.v2);
      const prior = indexes.findIndex(item => item.account === index.account);
      if (prior >= 0) {
        indexes[prior] = index;
      } else {
        if (index.documents.length === 0 && index.maxSeq === 0) return true;
        indexes.push(index);
      }
      const v2 = indexes.map(scope => ({
        account: scope.account,
        maxSeq: scope.maxSeq,
        documents: scope.documents.map(doc => doc.owner === 'legacy' ? doc : {
          id: doc.id,
          owner: doc.owner,
          applied: doc.applied,
          versions: doc.versions.map(entry => ({
            record: entry.record, fileIds: entry.fileIds.map(file => file.value),
          })),
        }),
      }));
      if (JSON.stringify(ledger.v2) === JSON.stringify(v2)) return true;
      const raw = JSON.stringify({ ...ledger, v2 });
      storage.set(LEDGER_KEY, raw);
      return storage.get(LEDGER_KEY) === raw;
    },

    account() {
      return load().account ?? null;
    },

    useAccount(account) {
      const ledger = load();
      if (ledger.account === account) return true;
      if (ledger.account === undefined) {
        save({ ...ledger, account });
      } else {
        // A cursor and file IDs from the old Drive are meaningless on the new one.
        save({ ...ledger, account, rows: [], cursor: null });
      }
      return load().account === account;
    },

    forgetAll() {
      const { v2: _versions, ...ledger } = load();
      save({
        ...ledger,
        rows: [],
        cursor: null,
        conflicts: [],
      });
    },
  };
}
/** Set once this device has listed every Drive file after the re-upload bug (T151) could leave
 *  duplicate copies; a full listing is what finds and removes them. Per device, never backed up. */
const RELISTED_KEY = 'openisd_cloud_relisted_t154';

/** Drops the change cursor the first time it is called on this device, so the next run lists
 *  every Drive file; afterwards it does nothing. */
export function relistOnce(storage: KeyValueStorage, ledger: SyncLedger): void {
  if (storage.get(RELISTED_KEY) !== null) return;
  ledger.setCursor(null);
  storage.set(RELISTED_KEY, '1');
}
