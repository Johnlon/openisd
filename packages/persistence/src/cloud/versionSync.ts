import {
  bodyHashOf, buildVersionRecord, docFileName, docIdEquals, field, parseVersionRecord, versionTips,
  type DocId, type VersionDocId, type VersionDraft, type VersionId, type VersionRecord,
} from '@openisd/design/cloud';
import type { CloudRun, OpenCloudRun, VersionHistory, VersionReadReceipt } from './cloudStore.js';
import type { LocalDoc, LocalDocs } from './localDocs.js';
import type { RoomShortfall, StorageBackup } from '../repos/storageBackup.js';
import type { AppliedVersion, IndexedVersion, VersionIndex, VersionOwnership } from './syncLedger.js';
import type { VersionSyncEngineDeps } from './syncEngine.js';
import type { RunOutcome, VersionAction, VersionActionOutcome } from './syncRun.js';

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
  readonly writing: ReadonlySet<string>;
}

function physicalFiles(versions: readonly IndexedVersion[]): Map<string, string> {
  return new Map(versions.flatMap(({ record, fileIds }) => fileIds.map(file => [file.value, record.checksum])));
}

function indexedVersions(versions: readonly VersionReadReceipt[]): IndexedVersion[] {
  return versions.map(({ record: { payload: _payload, format: _format, ...record }, fileIds }) => ({ record, fileIds }));
}

export function reconcileVersions(deps: ReadPass): {
  readonly excluded: ReadonlySet<string>;
  commit(): {
    readonly index: VersionIndex;
    readonly held: number;
    readonly pulled: number;
    readonly shortfall: RoomShortfall | null;
  };
} {
  const documents = new Map(deps.index.documents.map(doc => [ownershipKey(doc.id), doc]));
  const foreign = new Set(deps.otherAccounts.flatMap(index => index.documents
    .filter(doc => doc.owner === 'v2').map(doc => ownershipKey(doc.id))));
  const histories = new Map(deps.histories.map(history => [ownershipKey(history.doc), history]));
  const legacy = new Map(deps.legacyIds.map(id => [ownershipKey(id), ownershipId(id)]));
  const excluded = new Set(foreign);
  const held = new Set([...foreign].filter(key => histories.has(key) || legacy.has(key)));
  for (const key of deps.writing) {
    excluded.add(key);
    held.add(key);
  }
  let maxSeq = deps.index.maxSeq;
  const projections: (() => ReturnType<typeof applyTip>)[] = [];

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
    if (deps.writing.has(key)) continue;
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
      versions: indexedVersions(versions),
    };
    for (const { record } of versions) maxSeq = Math.max(maxSeq, record.seq);
    documents.set(key, doc);
    const tip = versions.find(entry => entry.record.version.value === tips.value[0].value);
    if (tips.value.length !== 1 || tip === undefined) {
      held.add(key);
      continue;
    }
    projections.push(() => {
      const result = applyTip(deps, doc, tip.record, versions);
      if (result.kind === 'applied') documents.set(key, { ...doc, applied: result.applied });
      else if (result.kind !== 'unchanged') held.add(key);
      return result;
    });
  }

  return {
    excluded,
    commit() {
      let pulled = 0;
      let shortfall: RoomShortfall | null = null;
      for (const project of projections) {
        const result = project();
        if (result.kind === 'applied') pulled++;
        if (result.kind === 'noRoom') shortfall ??= result.shortfall;
      }
      return {
        index: { ...deps.index, maxSeq, documents: [...documents].sort(([a], [b]) => a.localeCompare(b)).map(([, doc]) => doc) },
        held: held.size, pulled, shortfall,
      };
    },
  };
}

interface PendingAppend {
  readonly key: string;
  readonly draft: VersionDraft;
  readonly localHash: string | null;
}

type SavedAction = Extract<VersionActionOutcome, { kind: 'saved' }>;

function savedAction(entry: IndexedVersion | VersionReadReceipt): SavedAction | null {
  const fileId = entry.fileIds[0];
  return fileId === undefined ? null : { kind: 'saved', version: entry.record.version, fileId };
}

function sameEnvelope(expected: VersionRecord, actual: VersionRecord, media: string): boolean {
  const rebuilt = buildVersionRecord(actual);
  return actual.format === expected.format && actual.checksum === expected.checksum &&
    rebuilt.kind === 'ok' && rebuilt.value.media === media;
}

export function createVersionWriter(
  deps: VersionSyncEngineDeps, reconnect: () => Extract<RunOutcome, { kind: 'reconnect' }>,
) {
  const { account: currentAccount } = deps.versionSync;
  const writer = deps.ledger.deviceId().text;
  const queued = new Map<string, { readonly action: VersionAction; readonly key: string }>();
  const inFlight = new Map<string, Promise<VersionActionOutcome>>();
  const dependencies = new Map<string, VersionId>();
  // Retain a possibly sent envelope until the same action is verified, including after a failed
  // local ledger write. New actions for this document must not bypass it.
  const pending = new Map<string, PendingAppend>();
  const newRoots = new Set<string>();
  type CapturedDelivery = {
    readonly action: VersionAction;
    readonly account: string | null;
    readonly open: OpenCloudRun | undefined;
  };
  const deliveries = new Map<string, CapturedDelivery>();
  let tail: Promise<unknown> = Promise.resolve();

  function serialise<T>(work: () => Promise<T>): Promise<T> {
    const next = tail.then(work);
    tail = next.then(() => undefined, () => undefined);
    return next;
  }

  function writing(): ReadonlySet<string> {
    return new Set([
      ...newRoots, ...[...queued.values()].map(entry => entry.key),
      ...[...pending.values()].map(entry => entry.key),
      ...[...deliveries.values()].map(entry => ownershipKey(entry.action.doc)),
    ]);
  }

  function isWriting(key: string): boolean {
    return newRoots.has(key) || [...queued.values()].some(entry => entry.key === key) ||
      [...pending.values()].some(entry => entry.key === key) ||
      [...deliveries.values()].some(entry => ownershipKey(entry.action.doc) === key);
  }

  async function append(
    account: string, key: string, action: VersionAction, base: VersionId | null, localHash: string | null,
    binding: CloudRun | null, onInterrupted: () => Extract<RunOutcome, { kind: 'reconnect' }>,
  ): Promise<VersionActionOutcome> {
    if (currentAccount() !== account) return onInterrupted();
    const store = binding?.versions ?? deps.versionSync.store;
    const cloud = binding?.cloud ?? deps.cloud;
    const scope = JSON.stringify([account, key]);
    const indexes = deps.ledger.versionIndexes();
    const index = indexes.find(item => item.account === account) ?? { account, documents: [], maxSeq: 0 };
    const prior = index.documents.find(doc => ownershipKey(doc.id) === key);
    const replay = prior?.owner === 'v2' && prior.versions.find(entry =>
      entry.record.version.value === action.actionId.value && entry.record.writer === writer);
    if (replay) {
      const saved = savedAction(replay);
      if (saved !== null) return binding === null ? saved : binding.whileCurrent<VersionActionOutcome>(() => saved, onInterrupted);
    }

    const retained = pending.get(scope);
    if (retained && retained.draft.version.value !== action.actionId.value) {
      return { kind: 'held', reason: 'dependencyFailed' };
    }
    const legacy = await cloud.listAll();
    if (legacy.kind === 'unauthorised' || currentAccount() !== account) return onInterrupted();
    if (legacy.kind !== 'ok') return { kind: 'held', reason: 'inventoryIncomplete' };
    const inventory = await store.list();
    if (inventory.kind === 'unauthorised' || currentAccount() !== account) return onInterrupted();
    if (inventory.kind !== 'ok') return { kind: 'held', reason: 'inventoryIncomplete' };

    const history = inventory.value.find(item => docIdEquals(item.doc, action.doc));
    const versions = history?.versions ?? [];
    const legacyOwned = prior?.owner === 'legacy' || legacy.value.docs.some(doc => ownershipKey(doc.id) === key) ||
      deps.ledger.rows().some(row => ownershipKey(row.id) === key);
    const foreign = indexes.some(item => item.account !== account && item.documents.some(doc =>
      doc.owner === 'v2' && ownershipKey(doc.id) === key));
    if (foreign || (legacyOwned && (prior?.owner === 'v2' || history !== undefined))) {
      return { kind: 'held', reason: 'ownershipCollision' };
    }
    const initialSave = action.action === 'save' && action.newDocument && base === null;
    if (legacyOwned || (prior === undefined && history === undefined && !initialSave && !retained)) {
      return { kind: 'refused', reason: 'legacyOwned' };
    }

    const indexed = indexedVersions(versions);
    const observed = physicalFiles(indexed);
    if (prior?.owner === 'v2' && (history === undefined || [...physicalFiles(prior.versions)]
      .some(([file, checksum]) => observed.get(file) !== checksum))) {
      return { kind: 'held', reason: 'inventoryIncomplete' };
    }
    const records = new Map(versions.map(entry => [entry.record.version.value, entry.record]));
    const existing = versions.find(entry => entry.record.version.value === action.actionId.value);
    const versionInOtherDoc = inventory.value.some(item => item !== history &&
      item.versions.some(entry => entry.record.version.value === action.actionId.value));
    if (versionInOtherDoc || (!retained && existing)) {
      return retained ? { kind: 'failed', reason: 'readBack' } : { kind: 'refused', reason: 'invalidAction' };
    }
    if (!retained && ((base === null && !initialSave && action.action !== 'choose') ||
        (base === null && initialSave && history !== undefined) ||
        (prior?.owner !== 'v2' && history !== undefined))) {
      return { kind: 'held', reason: 'parentUnavailable' };
    }

    const observedClock = inventory.value.reduce((clock, item) => item.versions
      .reduce((max, entry) => Math.max(max, entry.record.seq), clock), index.maxSeq);
    let draft = retained?.draft;
    if (draft === undefined) {
      const parents = action.action === 'choose' ? action.presentedTips : base === null ? [] : [base];
      const source = action.action === 'choose' || action.action === 'restore' ? action.source : null;
      const ancestor = source === null ? undefined : records.get(source.value);
      if (parents.some(parent => !records.has(parent.value)) || (source !== null && !ancestor)) {
        return { kind: 'held', reason: 'parentUnavailable' };
      }
      if ((ancestor && ancestor.payload !== action.payload) ||
          (action.action === 'restore' && (base === null || records.get(base.value)?.state !== 'deleted'))) {
        return { kind: 'refused', reason: 'invalidAction' };
      }
      draft = {
        version: action.actionId, doc: action.doc, layout: ancestor?.layout ?? deps.layout,
        action: action.action, parents, writer, device: deps.deviceName.text,
        seq: Math.max(observedClock, deps.ledger.nextSeq() - 1) + 1,
        state: action.payload === null ? 'deleted' : 'live', source, payload: action.payload,
      };
    }
    const built = buildVersionRecord(draft);
    if (built.kind !== 'ok') return { kind: 'refused', reason: 'invalidAction' };
    const expected = parseVersionRecord(built.value.media, built.value.metadata.appProperties);
    if (expected.kind !== 'ok') return { kind: 'refused', reason: 'invalidAction' };
    if (existing && !sameEnvelope(expected.value, existing.record, built.value.media)) {
      return { kind: 'failed', reason: 'readBack' };
    }

    const captured = retained ?? { key, draft, localHash };
    pending.set(scope, captured);
    const located = existing && savedAction(existing);
    const receipt = located ?? await store.append(draft);
    if (receipt.kind === 'unauthorised' || currentAccount() !== account) return onInterrupted();
    if (receipt.kind !== 'ok' && receipt.kind !== 'saved') return { kind: 'failed', reason: 'append', error: receipt };
    const uploaded = receipt.kind === 'ok' ? receipt.value : receipt;
    if (uploaded.version.value !== draft.version.value) return { kind: 'failed', reason: 'readBack' };
    const read = await store.read(uploaded.fileId);
    if (read.kind === 'unauthorised' || currentAccount() !== account) return onInterrupted();
    if (read.kind !== 'ok') return { kind: 'failed', reason: 'readBack', error: read };
    if (!read.value.fileIds.some(file => file.value === uploaded.fileId.value) ||
        !sameEnvelope(expected.value, read.value.record, built.value.media)) return { kind: 'failed', reason: 'readBack' };

    const verified = existing ? versions : [...versions, read.value];
    function commit(): VersionActionOutcome {
      const document: VersionOwnership = {
        id: action.doc, owner: 'v2', versions: indexedVersions(verified),
        applied: { version: captured.draft.version, state: captured.draft.state, hash: captured.localHash },
      };
      const documents = [...index.documents.filter(doc => ownershipKey(doc.id) !== key), document];
      if (!deps.ledger.setVersionIndex({ account, maxSeq: Math.max(observedClock, captured.draft.seq), documents })) {
        return { kind: 'failed', reason: 'ledgerWrite' };
      }
      pending.delete(scope);
      return { kind: 'saved', version: captured.draft.version, fileId: uploaded.fileId };
    }
    return binding === null ? commit() : binding.whileCurrent(commit, onInterrupted);
  }

  function capture(action: VersionAction): () => Promise<VersionActionOutcome> {
    const id = action.actionId.value;
    const delivery = deliveries.get(id) ?? { action, account: currentAccount(), open: deps.cloud.captureRun?.() };
    if (delivery.account && action.localWrite === 'done') deliveries.set(id, delivery);
    return async () => {
      const outcome = await submit(delivery);
      if (outcome.kind === 'saved' || outcome.kind === 'refused') deliveries.delete(id);
      return outcome;
    };
  }

  async function submit({ action, account, open }: CapturedDelivery): Promise<VersionActionOutcome> {
    if (action.localWrite === 'refused') return { kind: 'refused', reason: 'localWrite' };
    const key = ownershipKey(action.doc);
    const root = action.action === 'save' && action.newDocument && action.displayedBase === null;
    if (!account) {
      if (root) newRoots.add(key);
      return { kind: 'held', reason: 'accountUnknown' };
    }
    const id = JSON.stringify([account, action.actionId.value]);
    const duplicate = inFlight.get(id);
    if (duplicate) return duplicate;
    const state = localState(deps.local, action.doc);
    if (state === null) return { kind: 'refused', reason: 'localWrite' };
    const hash = action.action === 'save' ? bodyHashOf(action.payload)?.value ?? null : state.hash;
    if (action.payload !== null && hash === null) return { kind: 'refused', reason: 'invalidAction' };
    if (root) newRoots.add(key);

    const scope = JSON.stringify([account, key]);
    const prior = queued.get(scope);
    const dependent = prior && action.action !== 'choose' &&
      (prior.action.displayedBase?.value === action.displayedBase?.value ||
        prior.action.actionId.value === action.displayedBase?.value);
    if (dependent && !dependencies.has(id)) dependencies.set(id, prior.action.actionId);
    const dependency = dependencies.get(id);
    const result = serialise<VersionActionOutcome>(async () => {
      let binding: CloudRun | null = null;
      if (open !== undefined) {
        const opened = await open();
        if (opened.kind === 'unauthorised') return reconnect();
        if (opened.kind !== 'ok') return { kind: 'held', reason: 'inventoryIncomplete' };
        binding = opened.value;
      }
      if (currentAccount() !== account) return reconnect();
      if (dependency) {
        const index = deps.ledger.versionIndexes().find(item => item.account === account);
        const doc = index?.documents.find(item => ownershipKey(item.id) === key);
        if (doc?.owner !== 'v2' || !doc.versions.some(entry => entry.record.version.value === dependency.value)) {
          return { kind: 'held', reason: 'dependencyFailed' };
        }
      }
      return append(account, key, action, dependency ?? action.displayedBase, hash, binding, reconnect);
    });
    const queuedAction = { action, key };
    queued.set(scope, queuedAction);
    inFlight.set(id, result);
    try {
      const outcome = await result;
      if (outcome.kind === 'saved' || (root && outcome.kind === 'refused')) newRoots.delete(key);
      if (outcome.kind === 'saved') {
        dependencies.delete(id);
      }
      return outcome;
    } finally {
      if (queued.get(scope) === queuedAction) queued.delete(scope);
      inFlight.delete(id);
    }
  }

  return {
    serialise, capture, writing, isWriting,
    pendingDocuments: () => [...deliveries.values()].map(entry => entry.action.doc),
  };
}
