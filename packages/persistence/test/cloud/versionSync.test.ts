import { expect, it, vi } from 'vitest';
import { bodyHashOf, buildVersionRecord, DeviceName, field, VersionId, type CloudResult, type VersionDraft } from '@openisd/design/cloud';
import { DriveEmulator } from '../../../ui/test/fixtures/driveEmulator.js';
import { createDriveStore } from '../../src/cloud/drive/driveStore.js';
import { createFetchHttp } from '../../src/cloud/http.js';
import { createSyncEngine } from '../../src/cloud/syncEngine.js';
import { createSyncLedger } from '../../src/cloud/syncLedger.js';
import { createStorageBackup } from '../../src/repos/storageBackup.js';
import { createMemoryStorage } from '../../src/storage/keyValueStorage.js';
import { FakeLocalDocs } from './fakeLocalDocs.js';

function required<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('Expected a value');
  return value;
}

function ok<T>(result: CloudResult<T>): T {
  if (result.kind !== 'ok') throw new Error(JSON.stringify(result));
  return result.value;
}

function id(n: number): VersionId {
  return required(VersionId.of(`00000000-0000-4000-8000-${String(n).padStart(12, '0')}`));
}

function setup() {
  const drive = new DriveEmulator();
  const requests: { method: string; url: URL }[] = [];
  const network = {
    intercept: async (_url: URL, reply: Response) => reply,
  };

  function device(name: string, seed: number) {
    const account = { name: 'test' };
    const cloud = createDriveStore({
      http: createFetchHttp(async (input, init) => {
        const url = new URL(String(input));
        requests.push({ method: init?.method ?? 'GET', url });
        return network.intercept(url, await drive.fetch(input, init));
      }, () => true),
      session: {
        grant: () => ({ kind: 'connected', account: account.name }),
        accessToken: async () => ({ kind: 'ok', token: name }),
        onBoot: async () => ({ kind: 'notACallback' }),
        nameAccount() {}, beginConnect() {}, async disconnect() {},
      },
    });
    const storage = createMemoryStorage();
    const backup = createStorageBackup(storage, () => 50);
    const projects = new FakeLocalDocs('project');
    const marks = new FakeLocalDocs('projectBin');
    function open() {
      const ledger = createSyncLedger({ storage, random: () => Uint8Array.of(seed) });
      const engine = createSyncEngine({
        cloud, ledger, backup, local: [projects, marks], now: () => 50, layout: 2,
        deviceName: DeviceName.ofBrowser('', 0),
        progress: { started() {}, pushed() {}, moved() {} },
        versionSync: { store: cloud.versions, account: () => account.name || null },
      });
      return { ledger, engine };
    }
    return { ...open(), account, backup, open, storage, projects, marks, versions: cloud.versions };
  }

  const laptop = device('laptop', 1);
  const phone = device('phone', 2);
  const root: VersionDraft = {
    version: id(1), doc: { kind: 'project', uuid: id(100).value }, layout: 2,
    action: 'save', parents: [], source: null, writer: 'laptop', device: 'Laptop',
    seq: 1, state: 'live', payload: '{"name":"Root","volume":42}',
  };
  const a = { ...root, version: id(2), parents: [root.version], seq: 2, payload: '{"name":"A","volume":45}' };
  const b = {
    ...root, version: id(3), parents: [root.version], seq: 2, payload: '{"name":"B","volume":50}',
    writer: 'phone', device: 'Phone',
  };
  const deletion: VersionDraft = {
    ...root, version: id(4), parents: [root.version], seq: 2, action: 'delete', state: 'deleted', payload: null,
  };

  async function projectRoot() {
    const receipt = ok(await laptop.versions.append(root));
    expect(await laptop.engine.run()).toMatchObject({ kind: 'synced', pulled: 1, held: 0, left: 0 });
    expect(await phone.engine.run()).toMatchObject({ kind: 'synced', pulled: 1, held: 0, left: 0 });
    return receipt;
  }

  function expectNoWritesOnPhone() {
    requests.length = 0;
    const writes = vi.spyOn(phone.storage, 'set');
    const puts = phone.projects.putCalls.length;
    const removes = phone.projects.removeCalls.length;
    return () => {
      expect(requests.length).toBeGreaterThan(0);
      expect(requests.every(request => request.method === 'GET')).toBe(true);
      expect(phone.projects.putCalls).toHaveLength(puts);
      expect(phone.projects.removeCalls).toHaveLength(removes);
      expect(phone.marks.putCalls).toHaveLength(0);
      expect(writes).not.toHaveBeenCalled();
    };
  }

  return { drive, requests, network, laptop, phone, root, a, b, deletion, projectRoot, expectNoWritesOnPhone };
}

it('projects a clean version and reloads the same verified history with zero replay writes', async () => {
  const { phone, root, projectRoot, expectNoWritesOnPhone } = setup();
  const receipt = await projectRoot();
  expect(phone.projects.docs).toEqual([{ id: root.doc, body: root.payload, layout: 2 }]);
  expect(phone.engine.readTips(root.doc)).toMatchObject([{
    record: { version: root.version, doc: root.doc, state: 'live', parents: [] }, fileIds: [receipt.fileId],
  }]);
  expect(ok(await phone.versions.read(receipt.fileId)).record.payload).toBe(root.payload);
  const index = phone.ledger.versionIndexes();
  expect(index).toMatchObject([{ account: 'test', maxSeq: 1, documents: [{ owner: 'v2', applied: {
    version: root.version, state: 'live', hash: bodyHashOf(required(root.payload))?.value,
  } }] }]);

  const unchanged = expectNoWritesOnPhone();
  const reopened = phone.open();
  expect(reopened.ledger.versionIndexes()).toEqual(index);
  expect(reopened.engine.readTips(root.doc)).toEqual(phone.engine.readTips(root.doc));
  expect(await reopened.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, pushed: 0, held: 0, left: 0 });
  unchanged();
});

it('keeps both live tips, projects a choice that parents both, and exposes a later unseen sibling', async () => {
  const { laptop, phone, root, a, b, projectRoot } = setup();
  await projectRoot();
  const fileA = ok(await laptop.versions.append(a)).fileId;
  expect(await laptop.engine.run()).toMatchObject({ kind: 'synced', pulled: 1, held: 0 });
  const fileB = ok(await phone.versions.append(b)).fileId;
  expect(await laptop.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, held: 1 });
  expect(await phone.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, held: 1 });
  expect(laptop.projects.docs[0]?.body).toBe(a.payload);
  expect(phone.projects.docs[0]?.body).toBe(root.payload);
  expect(phone.engine.readTips(root.doc)).toMatchObject([
    { record: { version: a.version, writer: a.writer, parents: a.parents }, fileIds: [fileA] },
    { record: { version: b.version, writer: b.writer, parents: b.parents }, fileIds: [fileB] },
  ]);

  const choice: VersionDraft = {
    ...b, version: id(5), action: 'choose', parents: [a.version, b.version], source: b.version, seq: 3,
  };
  ok(await phone.versions.append(choice));
  expect(await laptop.engine.run()).toMatchObject({ kind: 'synced', pulled: 1, held: 0 });
  expect(laptop.projects.docs[0]?.body).toBe(b.payload);

  const sibling = { ...a, version: id(6), payload: '{"name":"Late sibling"}' };
  ok(await phone.versions.append(sibling));
  expect(await laptop.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, held: 1 });
  expect(laptop.engine.readTips(root.doc).map(tip => tip.record.version)).toEqual([choice.version, sibling.version]);
  expect(laptop.projects.docs[0]?.body).toBe(b.payload);
});

it('keeps a deletion and a concurrent live edit visible without changing either working copy', async () => {
  const { laptop, phone, a, deletion, root, projectRoot } = setup();
  await projectRoot();
  ok(await laptop.versions.append(a));
  ok(await phone.versions.append(deletion));

  for (const device of [laptop, phone]) {
    expect(await device.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, held: 1 });
    expect(device.engine.readTips(root.doc).map(tip => tip.record.state)).toEqual(['live', 'deleted']);
    expect(device.projects.docs[0]?.body).toBe(root.payload);
    expect(device.marks.docs).toEqual([]);
  }
});

it('projects a lone deletion to the Bin while retaining the body on both existing and fresh copies', async () => {
  const { laptop, phone, root, deletion } = setup();
  ok(await laptop.versions.append(root));
  await laptop.engine.run();
  ok(await laptop.versions.append(deletion));
  for (const device of [laptop, phone]) {
    expect(await device.engine.run()).toMatchObject({ kind: 'synced', pulled: 1, held: 0, left: 0 });
    expect(device.projects.docs[0]?.body).toBe(root.payload);
    expect(device.marks.docs).toEqual([{
      id: { ...root.doc, kind: 'projectBin' }, layout: 2,
      body: JSON.stringify({ at_ms: 50, by: deletion.device, hash: bodyHashOf(required(root.payload))?.value }),
    }]);
    expect(device.engine.readTips(root.doc)).toMatchObject([{ record: { version: deletion.version, state: 'deleted' } }]);
    expect(await device.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, held: 0, left: 0 });
    expect(device.marks.putCalls).toHaveLength(1);
  }
});

it.each(['missing parent', 'missing media', 'failed final page', 'disappeared file', 'changed file'])(
  'holds a previously accepted graph on a %s', async fault => {
  const { drive, network, laptop, phone, root, a, projectRoot, expectNoWritesOnPhone } = setup();
  const rootFile = await projectRoot();
  const previous = phone.ledger.versionIndexes();
  const tip = fault === 'missing parent' ? { ...a, parents: [id(99)] } : a;
  const childFile = ok(await laptop.versions.append(tip)).fileId;
  const acceptedChild = fault === 'disappeared file' || fault === 'changed file';
  if (acceptedChild) expect(await phone.engine.run()).toMatchObject({ kind: 'synced', pulled: 1 });
  if (fault === 'disappeared file') {
    const removed = await drive.fetch(`https://www.googleapis.com/drive/v3/files/${childFile.value}`, { method: 'DELETE' });
    expect(removed.status).toBe(204);
  }
  const accepted = acceptedChild ? phone.ledger.versionIndexes() : previous;
  network.intercept = async (url, reply) => {
    if (url.pathname.endsWith(childFile.value) && url.searchParams.get('alt') === 'media') {
      if (fault === 'missing media') return new Response('', { status: 404 });
      if (fault === 'changed file') {
        const changed = buildVersionRecord({ ...a, payload: '{"name":"Changed in place"}' });
        if (changed.kind !== 'ok') throw new Error(changed.reason);
        return new Response(changed.value.media);
      }
    }
    if (fault === 'failed final page' && url.searchParams.get('fields') === 'nextPageToken,files(id,name,appProperties)') {
      if (url.searchParams.has('pageToken')) return new Response('', { status: 500 });
      const listing: unknown = await reply.json();
      if (typeof listing !== 'object' || listing === null) throw new Error('Expected a file list');
      return Response.json({ files: field(listing, 'files'), nextPageToken: 'final' });
    }
    return reply;
  };

  const unchanged = expectNoWritesOnPhone();
  expect(await phone.engine.run()).toMatchObject(acceptedChild
    ? { kind: 'synced', pulled: 0, held: 1 }
    : { kind: 'failed' });
  unchanged();
  expect(phone.ledger.versionIndexes()).toEqual(accepted);
  expect(phone.projects.docs[0]?.body).toBe(acceptedChild ? a.payload : root.payload);
  expect(phone.engine.readTips(root.doc)[0]?.fileIds).toEqual([acceptedChild ? childFile : rootFile.fileId]);
});

it('retains the materialised base through backup and bucket refusals and retries the pull', async () => {
  const { laptop, phone, root, a, projectRoot } = setup();
  await projectRoot();
  ok(await laptop.versions.append(a));
  const guard = vi.spyOn(phone.backup, 'guard').mockReturnValueOnce({
    kind: 'refused', shortfall: { copyChars: 10, storeChars: 20 },
  });

  expect(await phone.engine.run()).toMatchObject({ kind: 'refused', reason: 'noRoom' });
  expect(guard).toHaveBeenCalledTimes(1);
  expect(phone.ledger.versionIndexes()[0].documents[0]).toMatchObject({ applied: { version: root.version } });
  expect(phone.projects.docs[0]?.body).toBe(root.payload);

  phone.projects.refusePut = true;
  expect(await phone.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, held: 1 });
  expect(phone.ledger.versionIndexes()[0].documents[0]).toMatchObject({ applied: { version: root.version } });

  phone.projects.refusePut = false;
  expect(await phone.engine.run()).toMatchObject({ kind: 'synced', pulled: 1, held: 0 });
  expect(phone.projects.docs[0]?.body).toBe(a.payload);
});

it('counts a dirty v2 body as pending and preserves it and its base through a pull', async () => {
  const { laptop, phone, root, a, projectRoot } = setup();
  await projectRoot();
  const edited = { id: root.doc, layout: 2, body: '{"name":"Unsynced edit"}' };
  phone.projects.put(edited);
  ok(await laptop.versions.append(a));

  expect(await phone.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, pushed: 0, held: 1, left: 1 });
  expect(phone.engine.notOnDrive()).toEqual([root.doc]);
  expect(phone.projects.docs).toEqual([edited]);
  expect(phone.ledger.versionIndexes()[0].documents[0]).toMatchObject({ applied: { version: root.version } });
});

it('syncs a legacy neighbour and holds a legacy collision with a v2 project or its Bin mark', async () => {
  const { drive, requests, laptop, phone, root } = setup();
  const legacyBody = '{"name":"Legacy neighbour"}';
  drive.seed('project-legacy.owpr', {
    app: 'openisd', kind: 'project', uuid: 'legacy', layout: '2', seq: '1', writer: 'old',
    hash: required(bodyHashOf(legacyBody)).value,
  }, legacyBody);
  ok(await laptop.versions.append(root));
  expect(await laptop.engine.run()).toMatchObject({ kind: 'synced', pulled: 2 });
  expect(await phone.engine.run()).toMatchObject({ kind: 'synced', pulled: 2 });
  expect(phone.projects.docs).toContainEqual({ id: { kind: 'project', uuid: 'legacy' }, body: legacyBody, layout: 2 });
  expect(phone.ledger.row({ kind: 'project', uuid: 'legacy' })).not.toBeNull();

  if (!('uuid' in root.doc)) throw new Error('Expected project ID');
  for (const name of ['mark-a', 'mark-b']) {
    drive.seed(name, {
      app: 'openisd', kind: 'projectBin', uuid: root.doc.uuid, layout: '2', seq: '3', writer: 'old',
    }, '{"hash":"unused"}');
  }
  phone.ledger.setCursor(null);
  requests.length = 0;
  expect(await phone.engine.run()).toMatchObject({ kind: 'synced', held: 1, pulled: 0, pushed: 0, removedDuplicates: 0 });
  expect(requests.every(request => request.method === 'GET')).toBe(true);
  expect(phone.marks.docs).toEqual([]);
  expect(laptop.engine.readTips(root.doc)).toEqual(phone.engine.readTips(root.doc));
});

it('holds an unknown account before reading or claiming a document', async () => {
  const { requests, laptop, phone, root } = setup();
  ok(await laptop.versions.append(root));
  phone.account.name = '';
  requests.length = 0;
  expect(await phone.engine.run()).toMatchObject({ kind: 'reconnect' });
  expect(requests).toEqual([]);
  expect(phone.ledger.versionIndexes()).toEqual([]);
  expect(phone.engine.readTips(root.doc)).toEqual([]);
  expect(phone.projects.docs).toEqual([]);
});

it('holds a first-seen version that collides with a pre-existing local project', async () => {
  const { requests, laptop, phone, root } = setup();
  const local = { id: root.doc, layout: 2, body: '{"name":"Pre-existing project"}' };
  phone.projects.put(local);
  ok(await laptop.versions.append(root));
  requests.length = 0;

  expect(await phone.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, pushed: 0, held: 1, left: 1 });
  expect(requests.every(request => request.method === 'GET')).toBe(true);
  expect(phone.projects.docs).toEqual([local]);
  expect(phone.engine.readTips(root.doc)).toEqual([]);
  expect(phone.ledger.versionIndexes()).toEqual([]);
});

it('holds a disappeared history while projecting a different complete document', async () => {
  const { drive, laptop, phone, root, projectRoot } = setup();
  const lost = await projectRoot();
  const removed = await drive.fetch(`https://www.googleapis.com/drive/v3/files/${lost.fileId.value}`, { method: 'DELETE' });
  expect(removed.status).toBe(204);
  const neighbour: VersionDraft = {
    ...root, version: id(7), doc: { kind: 'project', uuid: id(101).value }, payload: '{"name":"Another project"}',
  };
  const added = ok(await laptop.versions.append(neighbour));

  expect(await phone.engine.run()).toMatchObject({ kind: 'synced', pulled: 1, pushed: 0, held: 1 });
  expect(phone.projects.docs).toEqual([
    { id: root.doc, layout: 2, body: root.payload },
    { id: neighbour.doc, layout: 2, body: neighbour.payload },
  ]);
  expect(phone.engine.readTips(root.doc)[0]?.fileIds).toEqual([lost.fileId]);
  expect(phone.engine.readTips(neighbour.doc)[0]?.fileIds).toEqual([added.fileId]);
});
