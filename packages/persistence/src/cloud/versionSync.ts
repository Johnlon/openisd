import {
  bodyHashOf, docFileName, docIdEquals, field, versionTips,
  type DocId, type VersionDocId, type VersionRecord,
} from '@openisd/design/cloud';
import type { VersionHistory, VersionReadReceipt } from './cloudStore.js';
import type { LocalDoc, LocalDocs } from './localDocs.js';
import type { RoomShortfall, StorageBackup } from '../repos/storageBackup.js';
import type { AppliedVersion, IndexedVersion, VersionIndex, VersionOwnership } from './syncLedger.js';

export function ownershipId(id: DocId): VersionDocId {
  return id.kind === 'projectBin' ? { kind: 'project', uuid: id.uuid } : id;
}

export function ownershipKey(id: DocId): string {
  return docFileName(ownershipId(id));
}

export function tipsOf(document: VersionOwnership): readonly IndexedVersion[] {
  if (document.owner === 'legacy') return [];
  // Edges were validated before this index was accepted.
  const parents = new Set(document.versions.flatMap(({ record }) => record.parents.map(parent => parent.value)));
  return document.versions.filter(({ record }) => !parents.has(record.version.value));
}

function readDoc(bucket: LocalDocs | undefined, id: DocId): LocalDoc | null | 'unreadable' {
  if (bucket === undefined) return null;
  const read = bucket.list();
  return read.kind === 'ok' ? read.docs.find(doc => docIdEquals(doc.id, id)) ?? null : 'unreadable';
}

function markHash(mark: LocalDoc | null): unknown {
  if (mark === null) return null;
  try {
    const parsed: unknown = JSON.parse(mark.body);
    return typeof parsed === 'object' && parsed !== null ? field(parsed, 'hash') : null;
  } catch {
    return null;
  }
}

interface LocalState {
  readonly doc: LocalDoc | null;
  readonly hash: string | null;
  readonly deleted: boolean;
}

function localState(local: readonly LocalDocs[], id: VersionDocId): LocalState | null {
  const doc = readDoc(local.find(bucket => bucket.kind === id.kind), id);
  const mark = id.kind === 'project'
    ? readDoc(local.find(bucket => bucket.kind === 'projectBin'), { kind: 'projectBin', uuid: id.uuid })
    : null;
  if (doc === 'unreadable' || mark === 'unreadable') return null;
  const hash = doc === null ? null : bodyHashOf(doc.body)?.value ?? null;
  if (doc !== null && hash === null) return null;
  return { doc, hash, deleted: hash !== null && hash === markHash(mark) };
}

function isClean(local: LocalState, applied: AppliedVersion | null): boolean {
  if (applied === null) return local.doc === null;
  if (local.doc === null) return applied.state === 'deleted';
  return local.hash === applied.hash && local.deleted === (applied.state === 'deleted');
}

export function pendingVersions(local: readonly LocalDocs[], index: VersionIndex | undefined): readonly VersionDocId[] {
  return index?.documents.flatMap(doc => {
    if (doc.owner === 'legacy') return [];
    const state = localState(local, doc.id);
    return state !== null && !isClean(state, doc.applied) ? [doc.id] : [];
  }) ?? [];
}

/** Find the live body a deletion follows. A choice of deletion follows its selected tip. */
function deletedBody(tip: VersionRecord, versions: readonly VersionReadReceipt[]): VersionRecord | null {
  const records = new Map(versions.map(({ record }) => [record.version.value, record]));
  const pending = [tip];
  const seen = new Set<string>();
  let live: VersionRecord | null = null;
  for (const record of pending) {
    if (seen.has(record.version.value)) continue;
    seen.add(record.version.value);
    if (record.state === 'live') {
      if (live !== null) return null;
      live = record;
    } else {
      for (const parent of record.source === null ? record.parents : [record.source]) {
        const prior = records.get(parent.value);
        if (prior !== undefined) pending.push(prior);
      }
    }
  }
  return live;
}

interface VersionProjection {
  readonly local: readonly LocalDocs[];
  readonly layout: number;
  readonly now: () => number;
  readonly guard: StorageBackup['guard'];
  readonly moved: (id: DocId, state: 'live' | 'deleted', name: string, device: string) => void;
}

function projectedBody(record: VersionRecord, bucket: LocalDocs, layout: number): LocalDoc | null {
  if (record.payload === null || record.layout > layout) return null;
  const remote = { id: record.doc, body: record.payload, layout: record.layout };
  const body = record.layout === layout ? remote.body : bucket.migrate(remote);
  return body === null || bodyHashOf(body) === null ? null : { ...remote, body, layout };
}

function applyTip(
  deps: VersionProjection, doc: Extract<VersionOwnership, { owner: 'v2' }>, tip: VersionRecord,
  versions: readonly VersionReadReceipt[],
): { readonly kind: 'held' | 'unchanged' } |
   { readonly kind: 'applied'; readonly applied: AppliedVersion } |
   { readonly kind: 'noRoom'; readonly shortfall: RoomShortfall } {
  const bucket = deps.local.find(item => item.kind === doc.id.kind);
  const before = localState(deps.local, doc.id);
  if (!bucket || before === null || !isClean(before, doc.applied) || tip.layout > deps.layout) return { kind: 'held' };
  if (doc.applied?.version.value === tip.version.value) return { kind: 'unchanged' };

  const marks = deps.local.find(item => item.kind === 'projectBin');
  const bin: DocId | null = doc.id.kind === 'project' ? { kind: 'projectBin', uuid: doc.id.uuid } : null;
  const freshDeletion = bin !== null && before.doc === null && doc.applied === null;
  const source = tip.state === 'live' ? tip : freshDeletion ? deletedBody(tip, versions) : null;
  const next = source === null ? null : projectedBody(source, bucket, deps.layout);
  if (source !== null && next === null) return { kind: 'held' };

  function apply(target: LocalDocs, expected: LocalState): { readonly kind: 'held' } | { readonly kind: 'applied'; readonly applied: AppliedVersion } {
    const current = localState(deps.local, doc.id);
    if (current === null || current.hash !== expected.hash || current.deleted !== expected.deleted) return { kind: 'held' };
    if (tip.state === 'live') {
      if (next === null) return { kind: 'held' };
      if (current.hash !== bodyHashOf(next.body)?.value && target.put(next, tip.device) === 'refused') return { kind: 'held' };
      const after = localState(deps.local, doc.id);
      if (after === null || after.doc === null) return { kind: 'held' };
      if (after.deleted && (bin === null || marks?.remove(bin) !== 'done')) return { kind: 'held' };
    } else if (bin !== null && (current.doc !== null || freshDeletion)) {
      if (!marks || (current.doc === null && next === null)) return { kind: 'held' };
      if (current.doc === null && next !== null && target.put(next, tip.device) === 'refused') return { kind: 'held' };
      const hash = localState(deps.local, doc.id)?.hash;
      if (!hash || (!current.deleted && marks.put({
        id: bin, layout: deps.layout, body: JSON.stringify({ at_ms: deps.now(), by: tip.device, hash }),
      }, tip.device) === 'refused')) {
        if (current.doc === null) target.remove(doc.id);
        return { kind: 'held' };
      }
    } else if (bin === null && current.doc !== null && target.remove(doc.id) === 'refused') {
      return { kind: 'held' };
    }

    const after = localState(deps.local, doc.id);
    if (after === null || (after.doc !== null && after.deleted !== (tip.state === 'deleted'))) return { kind: 'held' };
    const named = after.doc ?? current.doc ?? next;
    deps.moved(doc.id, tip.state, named === null ? '' : target.nameOf(named), tip.device);
    return { kind: 'applied', applied: { version: tip.version, state: tip.state, hash: after.hash } };
  }

  const noReplacement = tip.state === 'live' && next !== null &&
    before.hash === bodyHashOf(next.body)?.value && !before.deleted;
  if (before.doc === null || noReplacement) return apply(bucket, before);
  const guarded = deps.guard('sync', () => apply(bucket, before));
  return guarded.kind === 'ran' ? guarded.value : { kind: 'noRoom', shortfall: guarded.shortfall };
}

interface ReadPass extends VersionProjection {
  readonly index: VersionIndex;
  readonly otherAccounts: readonly VersionIndex[];
  readonly histories: readonly VersionHistory[];
  readonly legacyIds: readonly DocId[];
}

function physicalFiles(versions: readonly IndexedVersion[]): Map<string, string> {
  return new Map(versions.flatMap(({ record, fileIds }) => fileIds.map(file => [file.value, record.checksum])));
}

export function reconcileVersions(deps: ReadPass): {
  readonly index: VersionIndex;
  readonly excluded: ReadonlySet<string>;
  readonly held: number;
  readonly pulled: number;
  readonly shortfall: RoomShortfall | null;
} {
  const documents = new Map(deps.index.documents.map(doc => [ownershipKey(doc.id), doc]));
  const foreign = new Set(deps.otherAccounts.flatMap(index => index.documents
    .filter(doc => doc.owner === 'v2').map(doc => ownershipKey(doc.id))));
  const histories = new Map(deps.histories.map(history => [ownershipKey(history.doc), history]));
  const legacy = new Map(deps.legacyIds.map(id => [ownershipKey(id), ownershipId(id)]));
  const excluded = new Set(foreign);
  const held = new Set([...foreign].filter(key => histories.has(key) || legacy.has(key)));
  let maxSeq = deps.index.maxSeq;
  let pulled = 0;
  let shortfall: RoomShortfall | null = null;

  // Physical IDs and logical IDs are immutable across document groups as well as within a group.
  const known = new Map<string, string>();
  for (const doc of documents.values()) {
    if (doc.owner !== 'v2') continue;
    for (const { record, fileIds } of doc.versions) {
      known.set(`version:${record.version.value}`, record.checksum);
      for (const file of fileIds) known.set(`file:${file.value}`, record.checksum);
    }
  }

  for (const [key, id] of legacy) {
    if (!histories.has(key) && !excluded.has(key) && !documents.has(key)) documents.set(key, { id, owner: 'legacy' });
  }
  for (const [key, doc] of documents) {
    if (doc.owner !== 'v2') continue;
    excluded.add(key);
    if (!histories.has(key)) held.add(key);
  }
  for (const [key, history] of histories) {
    excluded.add(key);
    const prior = documents.get(key);
    if (prior?.owner === 'legacy' || foreign.has(key) || (prior?.owner !== 'v2' && legacy.has(key))) {
      held.add(key);
      continue;
    }

    const versions = history.versions.map(entry => ({
      ...entry, fileIds: [...entry.fileIds].sort((a, b) => a.value.localeCompare(b.value)),
    })).sort((a, b) => a.record.version.value.localeCompare(b.record.version.value));
    // A local body is expected for an owned project, but a legacy file or row is still a collision.
    // The caller excludes owned local bodies from legacyIds.
    const observed = physicalFiles(versions);
    const disappeared = prior?.owner === 'v2' && [...physicalFiles(prior.versions)]
      .some(([file, checksum]) => observed.get(file) !== checksum);
    const changed = versions.some(({ record, fileIds }) =>
      (known.get(`version:${record.version.value}`) ?? record.checksum) !== record.checksum ||
      fileIds.some(file => (known.get(`file:${file.value}`) ?? record.checksum) !== record.checksum));
    const tips = versionTips(history.doc, versions.map(entry => entry.record));
    if (disappeared || changed || tips.kind !== 'ok' || tips.value.length === 0 || legacy.has(key)) {
      held.add(key);
      continue;
    }
    const doc: Extract<VersionOwnership, { owner: 'v2' }> = {
      id: history.doc, owner: 'v2', applied: prior?.owner === 'v2' ? prior.applied : null,
      versions: versions.map(({ record: { payload: _payload, format: _format, ...record }, fileIds }) => ({ record, fileIds })),
    };
    for (const { record } of versions) maxSeq = Math.max(maxSeq, record.seq);
    documents.set(key, doc);
    const tip = versions.find(entry => entry.record.version.value === tips.value[0].value);
    if (tips.value.length !== 1 || tip === undefined) {
      held.add(key);
      continue;
    }
    const result = applyTip(deps, doc, tip.record, versions);
    if (result.kind === 'applied') {
      documents.set(key, { ...doc, applied: result.applied });
      pulled++;
    } else if (result.kind !== 'unchanged') {
      held.add(key);
      if (result.kind === 'noRoom') shortfall ??= result.shortfall;
    }
  }

  return {
    index: { ...deps.index, maxSeq, documents: [...documents].sort(([a], [b]) => a.localeCompare(b)).map(([, doc]) => doc) },
    excluded, held: held.size, pulled, shortfall,
  };
}
