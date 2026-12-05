import { readFileSync } from 'node:fs';
import { expect, it, vi } from 'vitest';
import {
  bodyHashOf, buildVersionRecord, DeviceName, field, FileId, parseChangeList, parseFileList,
  RevisionId, type VersionDraft, VersionId,
} from '@openisd/design/cloud';
import { DriveEmulator } from '../../../ui/test/fixtures/driveEmulator.js';
import { createDriveStore } from '../../src/cloud/drive/driveStore.js';
import { createFetchHttp } from '../../src/cloud/http.js';
import { createSyncEngine } from '../../src/cloud/syncEngine.js';
import { createSyncLedger } from '../../src/cloud/syncLedger.js';
import { createStorageBackup } from '../../src/repos/storageBackup.js';
import { createMemoryStorage } from '../../src/storage/keyValueStorage.js';
import { FakeLocalDocs } from './fakeLocalDocs.js';

function valueOf<T>(result: { readonly kind: 'ok'; readonly value: T } | { readonly kind: string }): T {
  if ('value' in result) return result.value;
  throw new Error(JSON.stringify(result));
}

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected a value');
  return value;
}

function versionId(index: number): VersionId {
  return required(VersionId.of(`00000000-0000-4000-8000-${String(index).padStart(12, '0')}`));
}

function actions(): readonly [VersionDraft, VersionDraft, VersionDraft, VersionDraft] {
  const save: VersionDraft = {
    version: versionId(1), doc: { kind: 'project', uuid: versionId(100).value },
    layout: 2, action: 'save', parents: [], writer: 'laptop', device: 'Laptop', seq: 1,
    state: 'live', source: null, payload: '{"name":"Café"}\n',
  };
  const deleted: VersionDraft = {
    ...save, version: versionId(2), action: 'delete', parents: [save.version], seq: 2, state: 'deleted', payload: null,
  };
  const restore: VersionDraft = {
    ...save, version: versionId(3), action: 'restore', parents: [deleted.version], source: save.version, seq: 3,
  };
  const choose: VersionDraft = {
    ...save, version: versionId(4), action: 'choose', parents: [restore.version], source: restore.version, seq: 4,
  };
  return [save, deleted, restore, choose];
}

interface RequestRecord {
  readonly method: string;
  readonly url: URL;
  readonly body: BodyInit | null | undefined;
  readonly contentType: string | null;
}

function setup() {
  const drive = new DriveEmulator();
  const requests: RequestRecord[] = [];
  const responses = {
    intercept: (_request: RequestRecord, reply: Response): Response | Promise<Response> => reply,
  };
  const http = createFetchHttp(async (input, init) => {
    const request = {
      method: init?.method ?? 'GET', url: new URL(String(input)), body: init?.body,
      contentType: new Headers(init?.headers).get('content-type'),
    };
    requests.push(request);
    return responses.intercept(request, await drive.fetch(input, init));
  }, () => true);
  const cloud = createDriveStore({ http, session: {
    grant: () => ({ kind: 'connected', account: 'test' }),
    accessToken: async () => ({ kind: 'ok', token: 'emulator' }),
    onBoot: async () => ({ kind: 'notACallback' }),
    nameAccount() {}, beginConnect() {}, async disconnect() {},
  } });
  return { drive, requests, responses, cloud, versions: cloud.versions };
}

function wireMetadata(request: RequestRecord): object {
  const boundary = required(request.contentType).split('boundary=')[1];
  if (typeof request.body !== 'string') throw new Error('Expected multipart text');
  const part = request.body.split(`--${boundary}`)[1];
  const json: unknown = JSON.parse(part.slice(part.indexOf('\r\n\r\n') + 4));
  if (typeof json !== 'object' || json === null) throw new Error('Expected metadata object');
  return json;
}

function seedVersion(drive: DriveEmulator, draft: VersionDraft): void {
  const { metadata, media } = valueOf(buildVersionRecord(draft));
  drive.seed(metadata.name, metadata.appProperties, media);
}

async function snapshot(drive: DriveEmulator, fileId: FileId) {
  const url = `https://www.googleapis.com/drive/v3/files/${fileId.value}`;
  const [metadata, media] = await Promise.all([drive.fetch(url), drive.fetch(`${url}?alt=media`)]);
  expect([metadata.status, media.status]).toEqual([200, 200]);
  return [await metadata.text(), await media.text()];
}

function seedLegacy(drive: DriveEmulator, name: string, body: string, seq: string, deleted: string): void {
  drive.seed(name, {
    app: 'openisd', kind: 'project', uuid: deleted === '1' ? 'gone' : 'legacy',
    layout: '2', seq, writer: 'old-device', hash: required(bodyHashOf(body)).value, deleted,
  }, body);
}

it('sends an own openisd-v2 appProperties object on one fresh multipart POST per action', async () => {
  const { versions, requests } = setup();
  const ids = new Set<string>();
  for (const [index, draft] of actions().entries()) {
    const result = await versions.append(draft);
    expect(requests).toHaveLength(index + 1);
    const request = requests[index];
    expect([request.method, request.url.pathname, request.url.searchParams.get('uploadType')])
      .toEqual(['POST', '/upload/drive/v3/files', 'multipart']);
    const metadata = wireMetadata(request);
    expect(Object.hasOwn(metadata, 'appProperties')).toBe(true);
    expect(field(metadata, 'appProperties')).toEqual({
      app: 'openisd-v2', format: '2', version: draft.version.value, kind: 'project', uuid: versionId(100).value,
    });
    expect(metadata).toMatchObject({ name: `openisd-v2-${draft.version.value}.json`, parents: ['appDataFolder'] });
    expect(Object.hasOwn(metadata, 'id')).toBe(false);
    const receipt = valueOf(result);
    expect(receipt.version).toEqual(draft.version);
    ids.add(receipt.fileId.value);
  }
  expect(ids.size).toBe(4);
});

it('feeds emitted metadata to both legacy parsers and preserves the missing-properties failure', async () => {
  const { drive, requests, versions, cloud } = setup();
  seedLegacy(drive, 'legacy', '{}', '1', '0');
  const legacy = valueOf(await cloud.listAll()).docs.map(doc => doc.fileId);
  const legacyReply = await drive.fetch('https://www.googleapis.com/drive/v3/files/file-1');
  const old: unknown = await legacyReply.json();
  const uploads = await Promise.all(actions().map(draft => versions.append(draft)));
  const emitted = requests.filter(request => request.method === 'POST').map((request, index) => ({
    ...wireMetadata(request), id: valueOf(uploads[index]).fileId.value, headRevisionId: 'rev-1',
  }));
  expect(valueOf(parseFileList(JSON.stringify({ files: [...emitted, old] }))).docs.map(doc => doc.fileId)).toEqual(legacy);
  const changes = [...emitted, { id: 'file-1' }].map((file, index) => ({
    fileId: file.id, removed: false, file: index < emitted.length ? file : old,
  }));
  expect(valueOf(parseChangeList(JSON.stringify({ changes, newStartPageToken: '42' })))
    .changed.map(change => change.fileId)).toEqual(legacy);
  const broken = { id: emitted[0].id, name: field(emitted[0], 'name'), headRevisionId: 'rev-1' };
  expect(parseFileList(JSON.stringify({ files: [old, broken] }))).toEqual({
    kind: 'malformed', reason: `File ${broken.id}: Missing appProperties`,
  });
});

it('runs legacy inventory, pull, cursor recovery, push, duplicate cleanup and purge beside immutable files', async () => {
  const { drive, cloud, versions, requests, responses } = setup();
  const live = '{"name":"Monitor","volume":18}';
  seedLegacy(drive, 'legacy', live, '5', '0');
  seedLegacy(drive, 'duplicate', '{}', '1', '0');
  seedLegacy(drive, 'gone', '{}', '1', '1');
  const drafts = actions();
  const receipts = [valueOf(await versions.append(drafts[0]))];
  const storage = createMemoryStorage();
  const now = () => Date.UTC(2026, 11, 5);
  const oldTime = Date.UTC(2026, 0, 1);
  const ledger = createSyncLedger({ storage, random: () => new Uint8Array(16).fill(7) });
  const local = new FakeLocalDocs('project');
  const capture = cloud.captureRun;
  vi.spyOn(cloud, 'captureRun').mockImplementation(() => {
    const open = capture();
    return async () => {
      const run = await open();
      if (run.kind !== 'ok') return run;
      const scoped = run.value.cloud;
      const list = scoped.listAll;
      vi.spyOn(scoped, 'listAll').mockImplementation(async () => {
        const listed = await list();
        if (listed.kind !== 'ok') return listed;
        // Supply the age the legacy adapter omits so the real engine can exercise its purge path.
        return { kind: 'ok', value: { ...listed.value, docs: listed.value.docs.map(doc => ({ ...doc, tombstonedAt_ms: oldTime })) } };
      });
      return run;
    };
  });
  const engine = createSyncEngine({
    cloud, ledger, local: [local], layout: 2, now, backup: createStorageBackup(storage, now),
    deviceName: DeviceName.ofBrowser('', 0), progress: { started() {}, moved() {}, pushed() {} },
  });
  const protectedCopies = new Map<FileId, readonly string[]>();
  protectedCopies.set(receipts[0].fileId, await snapshot(drive, receipts[0].fileId));
  expect(await engine.run()).toMatchObject({ kind: 'synced', pulled: 1, removedDuplicates: 1 });
  expect(local.docs.map(doc => doc.body)).toEqual([live]);
  expect(requests.map(req => req.url.pathname)).toContain('/drive/v3/files');
  expect(ledger.cursor()).not.toBeNull();

  for (const draft of drafts.slice(1)) {
    const receipt = valueOf(await versions.append(draft));
    receipts.push(receipt);
    protectedCopies.set(receipt.fileId, await snapshot(drive, receipt.fileId));
  }
  const edited = '{"name":"Monitor","volume":22}';
  drive.editAsDevice('legacy', () => edited, 'phone');
  const afterAppends = requests.length;
  expect(await engine.run()).toMatchObject({ kind: 'synced', pulled: 1 });
  expect(local.docs.map(doc => doc.body)).toEqual([edited]);
  expect(requests[afterAppends].url.pathname).toBe('/drive/v3/changes');

  const nextEdit = '{"name":"Monitor","volume":28}';
  drive.editAsDevice('legacy', () => nextEdit, 'phone');
  responses.intercept = (request, reply) => request.url.pathname === '/drive/v3/changes'
    ? new Response(readFileSync(new URL('./fixtures/drive/error-410.json', import.meta.url), 'utf8'), { status: 410 })
    : reply;
  const expiry = requests.length;
  expect(await engine.run()).toMatchObject({ kind: 'synced', pulled: 1 });
  expect(requests.slice(expiry, expiry + 3).map(req => req.url.pathname)).toEqual([
    '/drive/v3/changes', '/drive/v3/files', '/drive/v3/changes/startPageToken',
  ]);
  expect(local.docs.map(doc => doc.body)).toEqual([nextEdit]);
  responses.intercept = (_request, reply) => reply;

  const legacyId = { kind: 'project', uuid: 'legacy' } satisfies VersionDraft['doc'];
  const localEdit = '{"name":"Monitor","volume":30}';
  local.put({ id: legacyId, layout: 2, body: localEdit });
  expect(await engine.run()).toMatchObject({ kind: 'synced', pushed: 1 });
  expect(drive.bodyOf('legacy')).toBe(localEdit);

  const versionId = receipts[0].fileId;
  const revision = required(RevisionId.of('rev-1'));
  const write = { parentRevision: null, layout: 2, seq: 1, writer: 'old-device', device: '', hash: required(bodyHashOf(live)) };
  const last = requests.length;
  for (const mutation of [
    () => cloud.removeFile(versionId), () => cloud.purge(versionId),
    () => cloud.update(versionId, revision, live, write), () => cloud.tombstone(versionId, revision, write),
  ]) {
    expect(await mutation()).toMatchObject({ kind: 'faulted', fault: { reason: 'Not an openisd file' } });
  }
  expect(requests.slice(last).map(req => [req.method, req.url.pathname])).toEqual(
    Array.from({ length: 4 }, () => ['GET', `/drive/v3/files/${versionId.value}`]),
  );
  const mutations = requests.filter(req => req.method !== 'GET').map(req => `${req.method} ${req.url.pathname}`);
  expect(mutations.filter(request => !request.startsWith('POST'))).toEqual([
    'DELETE /drive/v3/files/file-2', 'DELETE /drive/v3/files/file-3', 'PATCH /upload/drive/v3/files/file-1',
  ]);
  expect(mutations.filter(request => request.startsWith('POST'))).toEqual(
    Array.from({ length: 4 }, () => 'POST /upload/drive/v3/files'),
  );
  for (const [id, original] of protectedCopies) {
    expect(await snapshot(drive, id)).toEqual(original);
    expect(valueOf(await versions.read(id)).fileIds).toEqual([id]);
  }
});

async function emulatorFiles(reply: Response): Promise<readonly object[]> {
  const json: unknown = await reply.json();
  if (typeof json !== 'object' || json === null) throw new Error('Expected list');
  const files = field(json, 'files');
  if (!Array.isArray(files)) throw new Error('Expected files');
  return files.map((file: unknown) => {
    if (typeof file !== 'object' || file === null) throw new Error('Expected file');
    return file;
  });
}

it('collects all pages before reading children and counts identical records once while keeping physical IDs', async () => {
  const { drive, requests, responses, versions } = setup();
  const [parent, child] = actions();
  seedVersion(drive, child);
  seedVersion(drive, parent);
  seedVersion(drive, child);
  seedLegacy(drive, 'legacy', '{}', '1', '0');
  responses.intercept = async (request, reply) => {
    if (request.url.pathname !== '/drive/v3/files') return reply;
    expect(request.url.searchParams.get('spaces')).toBe('appDataFolder');
    expect(request.url.searchParams.has('q')).toBe(false);
    const [childFile, rootFile, duplicate, legacy] = await emulatorFiles(reply);
    return request.url.searchParams.has('pageToken')
      ? Response.json({ files: [rootFile, childFile, duplicate] })
      : Response.json({ files: [childFile, legacy], nextPageToken: 'page two' });
  };
  const histories = valueOf(await versions.list());
  expect(histories).toHaveLength(1);
  expect(histories[0].tips).toEqual([child.version]);
  expect(histories[0].versions.map(item => [item.record.version.value, item.fileIds.map(id => id.value)])).toEqual([
    [child.version.value, ['file-1', 'file-3']], [parent.version.value, ['file-2']],
  ]);
  expect(requests.map(req => [req.url.pathname, req.url.searchParams.get('pageToken')])).toEqual([
    ['/drive/v3/files', null], ['/drive/v3/files', 'page two'],
    ['/drive/v3/files/file-1', null], ['/drive/v3/files/file-2', null], ['/drive/v3/files/file-3', null],
  ]);
});

it.each([false, true])('checks the full envelope after a lost create response (different device label = %s)', async (different) => {
  const { requests, responses, versions } = setup();
  const [draft] = actions();
  responses.intercept = (request, reply) => {
    if (request.method === 'POST') throw new Error('Response timed out');
    // Keep the version and payload while changing a checksummed field outside the payload.
    if (different && request.url.searchParams.get('alt') === 'media') {
      return new Response(valueOf(buildVersionRecord({ ...draft, device: 'Phone' })).media);
    }
    return reply;
  };
  const result = await versions.append(draft);
  expect(requests.map(req => [req.method, req.url.pathname])).toEqual([
    ['POST', '/upload/drive/v3/files'], ['GET', '/drive/v3/files'], ['GET', '/drive/v3/files/file-1'],
  ]);
  if (different) {
    expect(result).toMatchObject({ kind: 'faulted', fault: { reason: `Stored envelope differs for version ${draft.version.value}` } });
  } else {
    expect(valueOf(result)).toEqual({ version: draft.version, fileId: required(FileId.of('file-1')) });
  }
});

it.each(['missing ID', 'wrong marker', 'wrong version', 'wrong document'])('refuses a malformed create reply with %s', async defect => {
  const { responses, requests, versions } = setup();
  const [draft] = actions();
  const { metadata } = valueOf(buildVersionRecord(draft));
  responses.intercept = (request, reply) => request.method !== 'POST' ? reply : Response.json({
    id: defect === 'missing ID' ? undefined : 'file-1',
    name: metadata.name,
    appProperties: {
      ...metadata.appProperties,
      app: defect === 'wrong marker' ? 'openisd' : 'openisd-v2',
      version: defect === 'wrong version' ? versionId(10).value : draft.version.value,
      uuid: defect === 'wrong document' ? versionId(10).value : metadata.appProperties.uuid,
    },
  });
  expect(await versions.append(draft)).toMatchObject({ kind: 'faulted', fault: { operation: 'create', status: 200 } });
  expect(requests.map(req => req.method)).toEqual(['POST']);
});

it('rejects a physical read when the returned private metadata disagrees with the media', async () => {
  const { drive, responses, versions, requests } = setup();
  const [draft] = actions();
  seedVersion(drive, draft);
  const { metadata } = valueOf(buildVersionRecord(draft));
  responses.intercept = (request, reply) => request.url.searchParams.has('fields')
    ? Response.json({ ...metadata, id: 'file-1', appProperties: { ...metadata.appProperties, uuid: versionId(10).value } })
    : reply;
  expect(await versions.read(required(FileId.of('file-1')))).toMatchObject({
    kind: 'faulted', fault: { operation: 'read', reason: 'File file-1: Version metadata disagrees with media' },
  });
  expect(requests.map(req => req.method)).toEqual(['GET', 'GET']);
});

it.each([
  { issue: 'final page', reason: 'Page unavailable' },
  { issue: 'media', reason: 'Media unavailable' },
  { issue: 'checksum', reason: 'Invalid version checksum' },
  { issue: 'format', reason: 'Invalid version format' },
])('returns a typed failure without writes or a partial inventory for $issue', async ({ issue, reason }) => {
  const { drive, requests, responses, versions } = setup();
  const [parent, child] = actions();
  seedVersion(drive, parent);
  seedVersion(drive, child);
  const earlier = valueOf(await versions.list());
  const original = [await snapshot(drive, required(FileId.of('file-1'))), await snapshot(drive, required(FileId.of('file-2')))];
  requests.length = 0;
  responses.intercept = async (request, reply) => {
    if (request.url.pathname === '/drive/v3/files' && issue === 'final page') {
      if (request.url.searchParams.has('pageToken')) return Response.json({ error: { message: reason } }, { status: 503 });
      const [first] = await emulatorFiles(reply);
      return Response.json({ files: [first], nextPageToken: 'last' });
    }
    if (request.url.pathname !== '/drive/v3/files/file-2' || request.url.searchParams.get('alt') !== 'media') return reply;
    if (issue === 'media') return Response.json({ error: { message: reason } }, { status: 404 });
    const media = await reply.text();
    return new Response(issue === 'checksum' ? media.replace('"seq":2', '"seq":3') : media.replace('"format":2', '"format":3'));
  };
  const listed = await versions.list();
  if (listed.kind !== 'faulted') throw new Error(`Expected a fault, received ${listed.kind}`);
  expect(listed.fault.reason).toContain(reason);
  expect(requests.every(req => req.method === 'GET')).toBe(true);
  if (issue === 'final page') expect(requests).toHaveLength(2);
  expect([await snapshot(drive, required(FileId.of('file-1'))), await snapshot(drive, required(FileId.of('file-2')))]).toEqual(original);
  responses.intercept = (_request, reply) => reply;
  expect(valueOf(await versions.list())).toEqual(earlier);
});
