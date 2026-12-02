/**
 * Which saved projects are in the Bin: one mark per project id, kept apart from the projects. The
 * Bin then syncs as its own small docs, and Restore is a plain delete of a mark.
 */
import {bodyHashOf} from '@openisd/design/cloud';
import type {KeyValueStorage} from '../storage/keyValueStorage.js';
import type {StorageBackup} from './storageBackup.js';
import {OPENISD_PROJECT_BIN_KEY} from './storageKeys.js';

export interface BinMark {
  readonly at_ms: number;
  /** The binning device's name as people see it. */
  readonly by: string;
  /** The project body's hash when it was binned: an edit since then takes it out of the Bin. */
  readonly hash: string;
}

export interface BinMarkEntry {
  readonly id: string;
  readonly mark: BinMark;
}

export type BinMarksRead =
  | {readonly kind: 'ok'; readonly entries: readonly BinMarkEntry[]}
  | {readonly kind: 'unreadable'};

export interface ProjectBinMarks {
  read(): BinMarksRead;
  /** Sets the mark for project `id`, replacing one already held. */
  put(id: string, mark: BinMark): 'done' | 'refused';
  /** Drops the mark for project `id`, after a backup; 'done' when there was none. */
  remove(id: string): 'done' | 'refused';
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** `value` as a mark, or null when it is not one. */
export function binMarkOf(value: unknown): BinMark | null {
  if (!isRecord(value)) return null;
  const {at_ms, by, hash} = value;
  if (typeof at_ms !== 'number' || typeof by !== 'string' || typeof hash !== 'string' || hash === '') return null;
  return {at_ms, by, hash};
}

function entryOf(value: unknown): BinMarkEntry | null {
  if (!isRecord(value) || typeof value.id !== 'string' || value.id === '') return null;
  const mark = binMarkOf(value.mark);
  return mark === null ? null : {id: value.id, mark};
}

/** The marks the Bin record `text` holds (none when there is no record). */
function marksIn(text: string | null): BinMarksRead {
  if (text === null) return {kind: 'ok', entries: []};
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return {kind: 'unreadable'}; }
  if (!isRecord(parsed) || !Array.isArray(parsed.entries)) return {kind: 'unreadable'};
  const raw: readonly unknown[] = parsed.entries;
  const entries: BinMarkEntry[] = [];
  for (const value of raw) {
    const entry = entryOf(value);
    if (entry === null) return {kind: 'unreadable'};
    entries.push(entry);
  }
  return {kind: 'ok', entries};
}

/** The Bin record `text` after project `projectId`'s stored text was rewritten from `before` to `after` by the app
 *  itself (a compaction, a layout migration), which is not an edit: a mark that held for `before` now holds for
 *  `after`, so the project stays in the Bin. Null when the record is to stay as it is: it has no mark for the
 *  project, the mark did not hold (the project was edited after it was binned), or it will not read. */
export function binMarksAfterRewrite(text: string | null, projectId: string, before: string, after: string): string | null {
  const held = marksIn(text);
  const beforeHash = bodyHashOf(before);
  const afterHash = bodyHashOf(after);
  if (held.kind !== 'ok' || beforeHash === null || afterHash === null || beforeHash.value === afterHash.value) return null;
  if (!held.entries.some(entry => entry.id === projectId && entry.mark.hash === beforeHash.value)) return null;
  const entries = held.entries.map((entry): BinMarkEntry => (
    entry.id === projectId ? {id: entry.id, mark: {...entry.mark, hash: afterHash.value}} : entry));
  return JSON.stringify({entries});
}

export function createProjectBinMarks(storage: KeyValueStorage, backup: StorageBackup): ProjectBinMarks {
  function read(): BinMarksRead {
    return marksIn(storage.get(OPENISD_PROJECT_BIN_KEY));
  }

  function written(entries: readonly BinMarkEntry[]): boolean {
    return backup.write(OPENISD_PROJECT_BIN_KEY, JSON.stringify({entries}));
  }

  return {
    read,
    put(id, mark) {
      const held = read();
      if (held.kind !== 'ok') return 'refused';
      return written([...held.entries.filter(e => e.id !== id), {id, mark}]) ? 'done' : 'refused';
    },
    remove(id) {
      const held = read();
      if (held.kind !== 'ok') return 'refused';
      if (!held.entries.some(e => e.id === id)) return 'done';
      const guarded = backup.guard('binRestore', () => written(held.entries.filter(e => e.id !== id)));
      return guarded.kind === 'ran' && guarded.value ? 'done' : 'refused';
    },
  };
}
