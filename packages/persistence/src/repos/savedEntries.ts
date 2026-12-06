/** The envelope both saved libraries share — My Drivers and My Passive Radiators.
 *
 *      { entries: [{ uuid: string, record: <the thing's own record> }] }
 *
 *  The bucket carries no version of its own: the store's layout covers it (T055). A bucket from
 *  layout 1 (`schema` beside `entries`, or a bare array) is brought to this shape by the layout
 *  step, and an old one met here is adopted in place.
 *
 *  The two libraries differ in ONE thing: what `record` holds, and therefore which domain seam
 *  validates it. Everything else — the uuid the repo mints, the broken-entry bucket, the
 *  read-only refusal over an unreadable payload, the upgrade write-back — is identical, so it
 *  lives here once and each library supplies its own `open`/`snapshot` pair.
 *
 *  THE GOVERNING PRINCIPLE (docs/design/MY_DRIVERS_STORAGE_FAILURES.md, QO81 rulings): a saved
 *  entry in the browser has no other copy anywhere. This module therefore NEVER destroys or
 *  silently hides those bytes on its own — data leaves a bucket only by an explicit deleting
 *  call, and a corrupt bucket makes every ordinary write a refusal (read-only) so the one copy
 *  cannot be overwritten.
 *
 *  IDENTITY is a uuid minted here at save time when absent, stored ALONGSIDE the record and
 *  never inside it — an id that travelled with the record could leak into a file export. A
 *  stored uuid is ADOPTED on read, never re-minted (the driver precedent, QO81: an id already
 *  on file is provenance).
 */
import {newUuid} from '@openisd/design';
import {stringifyWithOverflow} from '@openisd/design/json';
import type {KeyValueStorage} from '../storage/keyValueStorage.js';
import type {Guarded, StorageBackup} from './storageBackup.js';
import {OPENISD_MY_PASSIVE_RADIATORS_KEY} from './storageKeys.js';

/** One stored slot: the uuid this repo minted or adopted, plus the thing's own record,
 *  unopened until the library's own domain seam validates it. */
export interface SavedEntry { uuid: string; record: unknown }

/** The bucket as written. `entries` is the shared field name — both libraries, one shape. */
export interface SavedEnvelope { entries: SavedEntry[]; /** false for a layout-1 bucket (a bare array, or `schema` beside `entries`). */ current: boolean }

/** A stored entry the current shape cannot read — preserved untouched, surfaced by name. */
export interface BrokenEntry {
  /** Position in the stored broken set — the handle `removeBroken` takes. */
  key: number;
  /** Best-effort display name recovered from the blob, for the surface to say WHICH entry. */
  label: string;
  /** The entry's own bytes, verbatim JSON — what Export offers before any destructive choice. */
  raw: string;
}

/** How a write that removes or replaces entries ended. */
export type SavedWrite =
  | 'done'
  | SavedWriteFailure;

export type SavedWriteFailure =
  | 'readFailed'
  | 'storageFull'
  | 'writeFailed'
  /** The whole-store backup that must come first did not fit; nothing was changed. */
  | 'noRoom'
  /** The bucket is damaged or the entry is absent. */
  | 'refused';

export type SavedUpsert = { uuid: string; overwrote: boolean } | SavedWriteFailure;

/** How a library read ended. */
export type SavedRead<T> =
  /** Bucket readable. `broken` entries are preserved in storage and surfaced, never hidden. */
  | { kind: 'ok'; entries: { uuid: string; value: T }[]; broken: BrokenEntry[] }
  /** Storage itself is inaccessible (private mode, browser policy). Not a corruption. */
  | { kind: 'unavailable' }
  /** The bucket's string is not a readable envelope. The bucket is READ-ONLY until the user
   *  decides; `raw` is the one copy of their data, offered verbatim by Export. */
  | { kind: 'unreadable'; raw: string };

/** Writes for the user's saved records. Ordinary writes require a readable bucket.
 *  Explicit deletion can clear damaged data after a successful storage read. */
export interface SavedRecordRepoWrites<T> {
  /** Replace the whole collection. Each entry mints a fresh uuid. */
  replaceAll(list: T[]): SavedWrite;
  /** Save under the requested uuid or mint a fresh one when none is supplied. */
  upsert(record: T, uuid: string | undefined): SavedUpsert;
  /** Remove the saved record with this uuid. */
  remove(uuid: string): SavedWrite;
  /** Remove ONE broken entry by its `BrokenEntry.key` — the surface challenges first. */
  removeBroken(key: number): SavedWrite;
  /** The stored string, verbatim — what the unreadable-bucket Export downloads. */
  exportRaw(): string | null;
  /** Wipe the bucket and start fresh — NEVER automatic. */
  deleteAll(): SavedWrite;
}

/** The library's storage key and the conversion between stored records and domain objects. */
export interface SavedEntriesSpec<T> {
  key: string;
  /** The domain's own seam — `OpenISDDriver.fromConformingRecord` and friends. Answers with
   *  the object, or the reasons the record is not one. */
  open(record: unknown): T | string[];
  /** The record to store for this object — its own deep-cloned JSON. */
  snapshot(value: T): unknown;
}

/** The operations both libraries expose, over whatever `T` each holds. */
export interface SavedEntries<T> {
  readonly kind: 'driver' | 'pr';
  /** The bucket, with its failure states made explicit. */
  read(): SavedRead<T>;
  /** Every saved entry, in saved order — `[]` when the bucket is unavailable or unreadable.
   *  Surfaces that must react to failure use `read()`. */
  list(): { uuid: string; value: T }[];
  /** Replace the whole collection. Requires a readable bucket. Each entry
   *  mints a fresh uuid. */
  replaceAll(next: T[]): SavedWrite;
  /** Save under the requested uuid or mint a fresh one when none is supplied. */
  upsert(value: T, uuid: string | undefined): SavedUpsert;
  /** Remove the entry with this uuid. Requires a readable bucket. */
  remove(uuid: string): SavedWrite;
  /** Remove the entry with this uuid. Requires a readable bucket. */
  removeById(uuid: string): SavedWrite;
  /** Remove ONE broken entry by its `BrokenEntry.key` — the surface challenges first. */
  removeBroken(key: number): SavedWrite;
  /** The stored string, verbatim — what the unreadable-bucket Export downloads. */
  exportRaw(): string | null;
  /** Wipe the bucket and start fresh — NEVER automatic; the surface challenges for an
   *  un-exported session before calling this. 'noRoom' when the store could not be backed up first. */
  deleteAll(): SavedWrite;
}

/** Best-effort name for a blob the shape cannot read — so the surface can say WHICH entry.
 *
 *  Reads a value that failed validation, so nothing about its shape is known and every read is
 *  a guarded probe rather than a field access. `stringAt` returns a string or nothing; there is
 *  no assertion anywhere. */
function labelOf(blob: unknown): string {
  const name = [stringAt(blob, 'brand'), stringAt(blob, 'model')].filter(Boolean).join(' ')
    || stringAt(blob, 'name') || stringAt(blob, 'uuid');
  return name || '(unnamed entry)';
}

/** The string at `key` of `blob`, taken either bare or from a `{value}` wrapper — the two forms
 *  a record's fields take. Empty when `blob` is not an object, the key is absent, or neither
 *  form holds a string. */
function stringAt(blob: unknown, key: string): string {
  if (!blob || typeof blob !== 'object' || !(key in blob)) return '';
  const v: unknown = Reflect.get(blob, key);
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && 'value' in v && typeof v.value === 'string') return v.value;
  return '';
}

/** Whether `blob` is a stored slot — a GUARD, so the caller reads `uuid` and `record` as the
 *  declared types rather than asserting them. */
function isSavedEntry(blob: unknown): blob is SavedEntry {
  return !!blob && typeof blob === 'object'
    && 'uuid' in blob && typeof blob.uuid === 'string'
    && 'record' in blob;
}

/** The envelope `raw` holds, or null when it is not one. Accepts the two shapes that reach a
 *  bucket: the envelope itself, and a bare array (the pre-envelope shape), which is RECOGNISED
 *  as an old shape rather than repaired. */
function envelopeOf(raw: string): SavedEnvelope | null {
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch { return null; }

  if (Array.isArray(parsed)) return { entries: entriesOf(parsed), current: false };
  if (!parsed || typeof parsed !== 'object') return null;
  if (!('entries' in parsed) || !Array.isArray(parsed.entries)) return null;

  return { entries: entriesOf(parsed.entries), current: !('schema' in parsed) };
}

/** Every element that is a stored slot, in order. A blob that is not one is dropped HERE and
 *  picked up again by the caller's broken-entry pass, which reads the same array. */
function entriesOf(list: readonly unknown[]): SavedEntry[] {
  return list.filter(isSavedEntry);
}

function storageFailureOf(error: unknown): SavedWriteFailure {
  return error instanceof Error && error.name === 'QuotaExceededError' ? 'storageFull' : 'writeFailed';
}

export function createSavedEntries<T>(storage: KeyValueStorage, spec: SavedEntriesSpec<T>, backup: StorageBackup): SavedEntries<T> {
  /** A failed read has no value. A successful read returns null for an absent key. */
  function rawString(): { ok: true; raw: string | null } | { ok: false } {
    try { return { ok: true, raw: storage.get(spec.key, 'throwOnError') }; } catch { return { ok: false }; }
  }

  function write(entries: readonly unknown[]): SavedWrite {
    try {
      const failure = storage.set(spec.key, stringifyWithOverflow({ entries }, {}));
      return failure === undefined ? 'done' : storageFailureOf(failure.error);
    } catch (error) {
      return storageFailureOf(error);
    }
  }

  /** The full read, plus the raw slots each value came from (for write-back). */
  function readFull(): { state: SavedRead<T>; slots: SavedEntry[]; brokenRaw: unknown[] } {
    const r = rawString();
    if (!r.ok) return { state: { kind: 'unavailable' }, slots: [], brokenRaw: [] };
    if (r.raw == null) return { state: { kind: 'ok', entries: [], broken: [] }, slots: [], brokenRaw: [] };

    const envelope = envelopeOf(r.raw);
    if (!envelope) return { state: { kind: 'unreadable', raw: r.raw }, slots: [], brokenRaw: [] };

    let all: unknown[];
    try { all = asArray(JSON.parse(r.raw)); } catch { return { state: { kind: 'unreadable', raw: r.raw }, slots: [], brokenRaw: [] }; }

    const entries: { uuid: string; value: T }[] = [];
    const slots: SavedEntry[] = [];
    const brokenRaw: unknown[] = [];
    const broken: BrokenEntry[] = [];
    for (const blob of all) {
      if (!isSavedEntry(blob)) {
        broken.push({ key: brokenRaw.length, label: labelOf(blob), raw: stringifyWithOverflow(blob, {}) });
        brokenRaw.push(blob);
        continue;
      }
      const opened = spec.open(blob.record);
      if (Array.isArray(opened)) {
        broken.push({ key: brokenRaw.length, label: labelOf(blob.record), raw: stringifyWithOverflow(blob.record, {}) });
        brokenRaw.push(blob);
        continue;
      }
      entries.push({ uuid: blob.uuid, value: opened });
      slots.push(blob);
    }

    // A bucket written in the pre-envelope shape is adopted in place, same identities, so the
    // next read no longer has to recognise it. An ordinary read never rewrites the user's bytes.
    if (!envelope.current) backup.guard('startUpRewrite', () => writeBack(slots, brokenRaw));

    return { state: { kind: 'ok', entries, broken }, slots, brokenRaw };
  }

  /** The stored list, whichever shape the bucket is in — the envelope's `entries`, or the whole
   *  thing when it is the pre-envelope bare array. */
  function asArray(parsed: unknown): unknown[] {
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object' && 'entries' in parsed && Array.isArray(parsed.entries)) {
      return parsed.entries;
    }
    return [];
  }

  /** A broken element is written back as it was read, a slot or not: it is the only copy, and it leaves the bucket
   *  only by `removeBroken` or `deleteAll`. */
  function writeBack(slots: SavedEntry[], brokenRaw: unknown[]): SavedWrite {
    return write([...slots, ...brokenRaw]);
  }

  function writeResult(guarded: Guarded<SavedWrite>): SavedWrite {
    return guarded.kind === 'refused' ? 'noRoom' : guarded.value;
  }

  const kind: 'driver' | 'pr' = spec.key === OPENISD_MY_PASSIVE_RADIATORS_KEY ? 'pr' : 'driver';

  return {
    kind,
    read: () => readFull().state,

    list() {
      const s = readFull().state;
      return s.kind === 'ok' ? s.entries : [];
    },

    replaceAll(next) {
      const { state } = readFull();
      if (state.kind !== 'ok') return state.kind === 'unavailable' ? 'readFailed' : 'refused';
      const replaced = backup.guard('overwrite', () => writeBack(next.map(v => ({ uuid: newUuid(), record: spec.snapshot(v) })), []));
      return writeResult(replaced);
    },

    upsert(value, uuid) {
      const { state, slots, brokenRaw } = readFull();
      if (state.kind !== 'ok') return state.kind === 'unavailable' ? 'readFailed' : 'refused';
      const id = uuid ?? newUuid();
      const idx = slots.findIndex(s => s.uuid === id);
      const nextSlots = [...slots];
      const slot = { uuid: id, record: spec.snapshot(value) };
      if (idx < 0) {
        nextSlots.push(slot);
        const result = writeBack(nextSlots, brokenRaw);
        return result === 'done' ? { uuid: id, overwrote: false } : result;
      }
      nextSlots[idx] = slot;
      const result = writeResult(backup.guard('overwrite', () => writeBack(nextSlots, brokenRaw)));
      return result === 'done' ? { uuid: id, overwrote: true } : result;
    },

    remove(uuid) {
      if (!uuid) return 'refused'; // an unminted identity names nothing — refuse, never guess
      const { state, slots, brokenRaw } = readFull();
      if (state.kind !== 'ok') return state.kind === 'unavailable' ? 'readFailed' : 'refused';
      const kept = slots.filter(s => s.uuid !== uuid);
      if (kept.length === slots.length) return 'refused';
      const removed = backup.guard('delete', () => writeBack(kept, brokenRaw));
      return writeResult(removed);
    },

    removeById(uuid) {
      return this.remove(uuid);
    },

    removeBroken(key) {
      const { state, slots, brokenRaw } = readFull();
      if (state.kind !== 'ok') return state.kind === 'unavailable' ? 'readFailed' : 'refused';
      if (key < 0 || key >= brokenRaw.length) return 'refused';
      const removed = backup.guard('delete', () => writeBack(slots, brokenRaw.filter((_, i) => i !== key)));
      return writeResult(removed);
    },

    exportRaw() {
      const r = rawString();
      return r.ok ? r.raw : null;
    },

    deleteAll() {
      if (!rawString().ok) return 'readFailed';
      return writeResult(backup.guard('delete', () => write([])));
    },
  };
}
