import {sha256} from './sha256.js';
import {docIdEquals, field, type DocId} from './syncDoc.js';

export class VersionId {
  private declare readonly brand: 'VersionId';
  private constructor(readonly value: string) {}

  static of(value: unknown): VersionId | null {
    return isUuid(value) ? new VersionId(value) : null;
  }

  toJSON(): string {
    return this.value;
  }
}

export type VersionDocId = Exclude<DocId, {readonly kind: 'projectBin'}>;

export interface VersionDraft {
  readonly version: VersionId;
  readonly doc: VersionDocId;
  readonly layout: number;
  readonly action: 'save' | 'delete' | 'restore' | 'choose';
  readonly parents: readonly VersionId[];
  readonly writer: string;
  readonly device: string;
  readonly seq: number;
  readonly state: 'live' | 'deleted';
  readonly source: VersionId | null;
  readonly payload: string | null;
}

export interface VersionRecord extends VersionDraft {
  readonly format: 2;
  readonly checksum: string;
}

export interface VersionFile {
  readonly metadata: {
    readonly name: string;
    readonly parents: readonly ['appDataFolder'];
    readonly appProperties: Readonly<Record<string, string>>;
  };
  readonly media: string;
}

export type VersionResult<T> =
  | {readonly kind: 'ok'; readonly value: T}
  | {readonly kind: 'malformed'; readonly reason: string};

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && value.length === 36 &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function isObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseDoc(value: unknown): VersionDocId | null {
  if (!isObject(value)) return null;
  const kind = field(value, 'kind');
  const uuid = field(value, 'uuid');
  const size = Object.keys(value).length;
  if ((kind === 'settings' || kind === 'favourites') && size === 1) return {kind};
  if ((kind === 'project' || kind === 'driver' || kind === 'pr') && size === 2 && isUuid(uuid)) return {kind, uuid};
  return null;
}

function parseParents(value: unknown): readonly VersionId[] | null {
  if (!Array.isArray(value)) return null;
  const parents: VersionId[] = [];
  let previous = '';
  for (const item of value) {
    const parent = VersionId.of(item);
    if (parent === null || parent.value <= previous) return null;
    parents.push(parent);
    previous = parent.value;
  }
  return parents;
}

function validClocks(layout: number, seq: number): boolean {
  return Number.isSafeInteger(layout) && layout >= 1 && Number.isSafeInteger(seq) && seq >= 1;
}

function validContent(record: VersionDraft): boolean {
  const {action, state, payload, parents, source, version} = record;
  if ((state === 'live') !== (payload !== null)) return false;
  if (parents.some(parent => parent.value === version.value) || source?.value === version.value) return false;
  switch (action) {
    case 'save': return state === 'live' && source === null;
    case 'delete': return state === 'deleted' && source === null && parents.length > 0;
    case 'restore': return state === 'live' && source !== null && parents.length > 0;
    case 'choose': return source !== null && parents.some(parent => parent.value === source.value);
  }
}

function parseDraft(value: object): VersionDraft | null {
  const version = VersionId.of(field(value, 'version'));
  const doc = parseDoc(field(value, 'doc'));
  const parents = parseParents(field(value, 'parents'));
  const layout = field(value, 'layout');
  const seq = field(value, 'seq');
  const writer = field(value, 'writer');
  const device = field(value, 'device');
  const action = field(value, 'action');
  const state = field(value, 'state');
  const payload = field(value, 'payload');
  const rawSource = field(value, 'source');
  const source = VersionId.of(rawSource);
  if (!version || !doc || !parents || (rawSource !== null && source === null)) return null;
  if (typeof layout !== 'number' || typeof seq !== 'number' || !validClocks(layout, seq)) return null;
  if (typeof writer !== 'string' || writer.length === 0 || typeof device !== 'string') return null;
  if (action !== 'save' && action !== 'delete' && action !== 'restore' && action !== 'choose') return null;
  if ((state !== 'live' && state !== 'deleted') || (payload !== null && typeof payload !== 'string')) return null;
  return {version, doc, layout, action, parents, writer, device, seq, state, source, payload};
}

function checksumInput(record: VersionDraft): string {
  const {version, doc, layout, action, parents, writer, device, seq, state, source, payload} = record;
  return JSON.stringify([
    2, version.value, doc.kind, 'uuid' in doc ? doc.uuid : null, layout, action,
    parents.map(parent => parent.value), writer, device, seq, state, source?.value ?? null, payload,
  ]);
}

function propertiesOf(doc: VersionDocId, version: VersionId): Readonly<Record<string, string>> {
  return {
    app: 'openisd-v2', format: '2', version: version.value, kind: doc.kind,
    ...('uuid' in doc ? {uuid: doc.uuid} : {}),
  };
}

export function buildVersionRecord(input: VersionDraft): VersionResult<VersionFile> {
  const {version, layout, action, writer, device, seq, state, source, payload} = input;
  const doc = parseDoc(input.doc);
  if (!doc || !validClocks(layout, seq) || !writer) return {kind: 'malformed', reason: 'Invalid version fields'};
  const uniqueParents = new Map(input.parents.map(parent => [parent.value, parent]));
  const parents = [...uniqueParents.values()].sort((a, b) => a.value < b.value ? -1 : 1);
  const draft: VersionDraft = {version, doc, layout, action, parents, writer, device, seq, state, source, payload};
  if (!validContent(draft)) return {kind: 'malformed', reason: 'Invalid version fields'};
  const record: VersionRecord = {...draft, format: 2, checksum: sha256(checksumInput(draft))};
  return {
    kind: 'ok',
    value: {
      metadata: {
        name: `openisd-v2-${record.version.value}.json`,
        parents: ['appDataFolder'],
        appProperties: propertiesOf(doc, record.version),
      },
      media: JSON.stringify(record),
    },
  };
}

/** appProperties is the private metadata returned with the file. */
export function parseVersionRecord(media: string, appProperties: unknown): VersionResult<VersionRecord> {
  let value: unknown;
  try {
    value = JSON.parse(media);
  } catch {
    return {kind: 'malformed', reason: 'Invalid version JSON'};
  }
  if (!isObject(value) || field(value, 'format') !== 2) {
    return {kind: 'malformed', reason: 'Invalid version format'};
  }
  const draft = parseDraft(value);
  if (!draft || Object.keys(value).length !== 13 || !validContent(draft)) {
    return {kind: 'malformed', reason: 'Invalid version fields'};
  }
  const expected = Object.entries(propertiesOf(draft.doc, draft.version));
  if (!isObject(appProperties) || Object.keys(appProperties).length !== expected.length ||
      expected.some(([key, val]) => field(appProperties, key) !== val)) {
    return {kind: 'malformed', reason: 'Version metadata disagrees with media'};
  }
  const checksum = sha256(checksumInput(draft));
  if (checksum !== field(value, 'checksum')) return {kind: 'malformed', reason: 'Invalid version checksum'};
  return {kind: 'ok', value: {...draft, format: 2, checksum}};
}

function validSource(record: VersionRecord, records: ReadonlyMap<string, VersionRecord>): boolean {
  if (record.source === null) return true;
  const source = records.get(record.source.value);
  if (!source || source.state !== record.state || source.payload !== record.payload) return false;
  return record.action !== 'restore' ||
    record.parents.some(parent => records.get(parent.value)?.state === 'deleted');
}

/** Walk from tips to roots, removing a parent only after all its children were visited. */
function isAcyclic(records: ReadonlyMap<string, VersionRecord>, children: Map<string, number>,
                   pending: VersionRecord[]): boolean {
  let visited = 0;
  for (const record of pending) {
    visited++;
    for (const parent of record.parents) {
      const ancestor = records.get(parent.value);
      const count = (children.get(parent.value) ?? 0) - 1;
      children.set(parent.value, count);
      if (count === 0 && ancestor) pending.push(ancestor);
    }
  }
  return visited === records.size;
}

/** Calculate tips from the complete verified history of a single document. */
export function versionTips(doc: VersionDocId, history: readonly VersionRecord[]): VersionResult<readonly VersionId[]> {
  const records = new Map<string, VersionRecord>();
  for (const record of history) {
    if (!docIdEquals(doc, record.doc)) return {kind: 'malformed', reason: 'Record belongs to another document'};
    const id = record.version.value;
    const prior = records.get(id);
    if (prior && checksumInput(prior) !== checksumInput(record)) {
      return {kind: 'malformed', reason: 'Conflicting records share a version ID'};
    }
    records.set(id, record);
  }
  const children = new Map<string, number>();
  for (const record of records.values()) {
    for (const parent of record.parents) {
      if (parent.value === record.version.value) return {kind: 'malformed', reason: 'Version is its own parent'};
      if (!records.has(parent.value)) return {kind: 'malformed', reason: 'Missing parent version'};
      children.set(parent.value, (children.get(parent.value) ?? 0) + 1);
    }
    if (!validSource(record, records)) return {kind: 'malformed', reason: 'Invalid source version'};
  }
  const pending = [...records.values()].filter(record => !children.has(record.version.value));
  const tips = pending.map(record => record.version).sort((a, b) => a.value < b.value ? -1 : 1);
  if (!isAcyclic(records, children, pending)) return {kind: 'malformed', reason: 'Cycle in version history'};
  return {kind: 'ok', value: tips};
}
