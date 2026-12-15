import { expect, it, vi } from 'vitest';
import { bodyHashOf, buildVersionRecord, DeviceName, parseVersionRecord,
  type CloudResult, type DocId, type VersionId } from '@openisd/design/cloud';
import { DriveEmulator } from '../../../ui/test/fixtures/driveEmulator.js';
import { createDriveStore } from '../../src/cloud/drive/driveStore.js';
import { createFetchHttp } from '../../src/cloud/http.js';
import { createSyncEngine } from '../../src/cloud/syncEngine.js';
import { createSyncLedger, LEDGER_KEY } from '../../src/cloud/syncLedger.js';
import { createVersionActionId, type VersionAction, type VersionActionOutcome } from '../../src/cloud/syncRun.js';
import { createStorageBackup } from '../../src/repos/storageBackup.js';
import { createMemoryStorage } from '../../src/storage/keyValueStorage.js';
import { FakeLocalDocs } from './fakeLocalDocs.js';

const doc = { kind: 'project', uuid: '00000000-0000-4000-8000-000000000123' } as const;
const bin = { kind: 'projectBin', uuid: doc.uuid } as const;
const original = '{ "name": "Root", "volume": 42 }\n';
const edited = '{ "name": "Edit", "volume": 45 }\n';
const otherEdit = '{ "name": "Other", "volume": 50 }\n';

type SaveAction = Extract<VersionAction, { action: 'save' }>;
type Request = { method: string; url: URL; body: string | undefined };

function ok<T>(result: CloudResult<T>): T {
  if (result.kind !== 'ok') throw new Error(JSON.stringify(result));
  return result.value;
}

function saved(result: VersionActionOutcome) {
  if (result.kind !== 'saved') throw new Error(JSON.stringify(result));
  return result;
}

const posted = (requests: readonly Request[]) => requests.filter(request => request.method === 'POST');

function signal() {
  let release: () => void = () => { throw new Error('Signal is not initialised'); };
  const reached = new Promise<void>(resolve => { release = resolve; });
  return { reached, release };
}

function setup() {
  const drive = new DriveEmulator();
  const requests: Request[] = [];
  const network = {
    exchange: (_request: Request, send: () => Promise<Response>) => send(),
  };
  function device(seed: number) {
    const account = { name: 'test' };
    const cloud = createDriveStore({
      http: createFetchHttp(async (input, init) => {
        const request = {
          method: init?.method ?? 'GET', url: new URL(String(input)),
          body: typeof init?.body === 'string' ? init.body : undefined,
        };
        requests.push(request);
        return network.exchange(request, () => drive.fetch(input, init));
      }, () => true),
      session: {
        grant: () => ({ kind: 'connected', account: account.name }),
        accessToken: async () => ({ kind: 'ok', token: 'emulator' }),
        onBoot: async () => ({ kind: 'notACallback' }),
        nameAccount() {}, beginConnect() {}, async disconnect() {},
      },
    });
    const storage = createMemoryStorage();
    const projects = new FakeLocalDocs('project');
    const marks = new FakeLocalDocs('projectBin');
    function open() {
      const ledger = createSyncLedger({ storage, random: () => Uint8Array.of(seed) });
      const engine = createSyncEngine({
        cloud, ledger, local: [projects, marks], backup: createStorageBackup(storage, () => 50),
        now: () => 50, layout: 2, deviceName: DeviceName.ofBrowser('', 0),
        progress: { started() {}, pushed() {}, moved() {} },
        versionSync: { store: cloud.versions, account: () => account.name || null },
      });
      return { engine, ledger };
    }
    const { engine, ledger } = open();

    function captureSave(payload: string, displayedBase: VersionId | null, newDocument = false): SaveAction {
      const localWrite = projects.put({ id: doc, body: payload, layout: 2 });
      return { actionId: createVersionActionId(), doc, action: 'save', payload, displayedBase, newDocument, localWrite };
    }

    async function save(payload: string, base: VersionId | null, newDocument = false) {
      return saved(await engine.submitVersionAction(captureSave(payload, base, newDocument)));
    }

    async function moveToBin(displayedBase: VersionId, body: string) {
      const localWrite = marks.put({ id: bin, body: JSON.stringify({ hash: bodyHashOf(body)?.value }), layout: 2 });
      return saved(await engine.submitVersionAction({
        actionId: createVersionActionId(), doc, action: 'delete', payload: null, displayedBase, localWrite,
      }));
    }

    return { account, cloud, engine, ledger, storage, projects, marks, open, captureSave, save, moveToBin };
  }

  const a = device(1);
  const b = device(2);
  const observer = device(3);
  async function start() {
    const root = await a.save(original, null, true);
    expect(await b.engine.run()).toMatchObject({ kind: 'synced', pulled: 1 });
    return root;
  }

  async function history() {
    const histories = ok(await observer.cloud.versions.list());
    expect(histories).toHaveLength(1);
    return histories[0];
  }

  function expectAppends(count: number, physicalCount = count) {
    const writes = requests.filter(request => request.method !== 'GET');
    expect(writes).toHaveLength(count);
    expect(writes.map(({ method, url }) => [method, url.pathname])).toEqual(
      Array.from({ length: count }, () => ['POST', '/upload/drive/v3/files']));
    const files = drive.listFiles();
    expect(files).toHaveLength(physicalCount);
    expect(files.map(file => file.appProperties.app)).toEqual(Array.from({ length: physicalCount }, () => 'openisd-v2'));
  }

  return { a, b, observer, drive, requests, network, start, history, expectAppends };
}

it('appends the exact displayed-base edit when another device has already saved, and joins both tips only on choice', async () => {
  const { a, b, observer, start, history, expectAppends } = setup();
  const root = await start();
  const right = await b.save(otherEdit, root.version);
  const left = await a.save(edited, root.version);
  expectAppends(3);
  const fork = await history();
  expect(new Set(fork.tips.map(tip => tip.value))).toEqual(new Set([left.version.value, right.version.value]));
  for (const [tip, payload] of [[left, edited], [right, otherEdit]] as const) {
    expect(ok(await observer.cloud.versions.read(tip.fileId)).record).toMatchObject({
      action: 'save', parents: [root.version], payload,
    });
  }
  expect(a.ledger.versionIndexes()[0].documents[0]).toMatchObject({
    applied: { version: left.version, hash: bodyHashOf(edited)?.value },
  });

  const localWrite = a.projects.put({ id: doc, body: otherEdit, layout: 2 });
  const choice = saved(await a.engine.submitVersionAction({
    actionId: createVersionActionId(), doc, action: 'choose', displayedBase: left.version, payload: otherEdit,
    presentedTips: [left.version, right.version], source: right.version, localWrite,
  }));
  const chosen = ok(await observer.cloud.versions.read(choice.fileId)).record;
  expect(new Set(chosen.parents.map(parent => parent.value))).toEqual(new Set([left.version.value, right.version.value]));
  expect(chosen).toMatchObject({ action: 'choose', source: right.version, payload: otherEdit });
  expect((await history()).tips).toEqual([choice.version]);
  expectAppends(4);
});

it('preserves a concurrent edit alongside deletion and restores from the live source without consuming the edit', async () => {
  const { a, b, observer, start, history, expectAppends } = setup();
  const root = await start();
  const right = await b.save(otherEdit, root.version);
  const deletion = await a.moveToBin(root.version, original);
  expect(ok(await observer.cloud.versions.read(deletion.fileId)).record).toMatchObject({
    action: 'delete', state: 'deleted', parents: [root.version], payload: null, source: null,
  });
  expect(new Set((await history()).tips.map(tip => tip.value))).toEqual(new Set([right.version.value, deletion.version.value]));
  expect(a.ledger.versionIndexes()[0].documents[0]).toMatchObject({
    applied: { version: deletion.version, state: 'deleted', hash: bodyHashOf(original)?.value },
  });
  expectAppends(3);

  const localWrite = a.marks.remove(bin);
  const restored = saved(await a.engine.submitVersionAction({
    actionId: createVersionActionId(), doc, action: 'restore', payload: original,
    displayedBase: deletion.version, source: root.version, localWrite,
  }));
  expect(ok(await observer.cloud.versions.read(restored.fileId)).record).toMatchObject({
    action: 'restore', state: 'live', parents: [deletion.version], source: root.version, payload: original,
  });
  expect(new Set((await history()).tips.map(tip => tip.value))).toEqual(new Set([right.version.value, restored.version.value]));
  expectAppends(4);
});

it('joins exactly the presented tips while a new unseen tip survives', async () => {
  const { a, b, observer, start, history, expectAppends } = setup();
  const root = await start();
  expect(await observer.engine.run()).toMatchObject({ kind: 'synced', pulled: 1 });
  const right = await b.save(otherEdit, root.version);
  const left = await a.save(edited, root.version);
  const unseen = await observer.save('{"name":"Unseen"}', root.version);
  const localWrite = a.projects.put({ id: doc, body: edited, layout: 2 });
  const choice = saved(await a.engine.submitVersionAction({
    actionId: createVersionActionId(), doc, action: 'choose', displayedBase: left.version,
    payload: edited, presentedTips: [left.version, right.version], source: left.version, localWrite,
  }));
  expect(new Set((await history()).tips.map(tip => tip.value))).toEqual(new Set([choice.version.value, unseen.version.value]));
  expectAppends(5);
});

it('serialises two immediate saves and advances the parent and clock after verification', async () => {
  const { a, observer, network, expectAppends, requests } = setup();
  const entered = signal();
  const finish = signal();
  network.exchange = async (request, send) => {
    if (request.method === 'POST' && requests.filter(item => item.method === 'POST').length === 1) {
      entered.release();
      await finish.reached;
    }
    return send();
  };
  const firstAction = a.captureSave(original, null, true);
  const first = a.engine.submitVersionAction(firstAction);
  await Promise.race([entered.reached, first.then(outcome => { throw new Error(JSON.stringify(outcome)); })]);
  const second = a.engine.submitVersionAction(a.captureSave(edited, null));
  try {
    expect(a.ledger.versionIndexes()).toEqual([]);
    expect(posted(requests)).toHaveLength(1);
  } finally {
    finish.release();
  }
  const one = saved(await first);
  const two = saved(await second);
  expect(one.version).toEqual(firstAction.actionId);
  expect(ok(await observer.cloud.versions.read(one.fileId)).record).toMatchObject({ parents: [], seq: 1, payload: original });
  expect(ok(await observer.cloud.versions.read(two.fileId)).record).toMatchObject({
    parents: [one.version], seq: 2, payload: edited,
  });
  expect(a.ledger.versionIndexes()[0].documents[0]).toMatchObject({ applied: { version: two.version } });
  expectAppends(2);
});

it('verifies a timed-out create by re-listing its logical ID and replays without sending anything', async () => {
  const { a, network, history, requests, expectAppends } = setup();
  network.exchange = async (request, send) => {
    const reply = await send();
    if (request.method === 'POST') throw new Error('request timed out after Drive accepted it');
    return reply;
  };
  const action = a.captureSave(original, null, true);
  const receipt = saved(await a.engine.submitVersionAction(action));
  const post = requests.findIndex(request => request.method === 'POST');
  expect(requests.slice(post + 1).some(({ url }) => url.pathname === '/drive/v3/files')).toBe(true);
  expect(receipt.version).toEqual(action.actionId);
  expect((await history()).versions.map(entry => entry.record.version)).toEqual([action.actionId]);
  const requestCount = requests.length;
  expect(await a.engine.submitVersionAction(action)).toEqual(receipt);
  expect(await a.open().engine.submitVersionAction(action)).toEqual(receipt);
  expect(requests).toHaveLength(requestCount);
  expectAppends(1);
});

it('holds a dependent save after an ambiguous create and retries the exact envelope before releasing it', async () => {
  const { a, observer, network, requests, expectAppends } = setup();
  const entered = signal();
  const finish = signal();
  network.exchange = async (request, send) => {
    if (request.method !== 'POST') return send();
    entered.release();
    await finish.reached;
    throw new Error('request timed out before Drive accepted it');
  };
  const firstAction = a.captureSave(original, null, true);
  const first = a.engine.submitVersionAction(firstAction);
  await Promise.race([entered.reached, first.then(outcome => { throw new Error(JSON.stringify(outcome)); })]);
  const secondAction = a.captureSave(edited, null);
  const second = a.engine.submitVersionAction(secondAction);
  finish.release();
  expect(await first).toMatchObject({ kind: 'failed', reason: 'append' });
  expect(await second).toEqual({ kind: 'held', reason: 'dependencyFailed' });
  expect(a.ledger.versionIndexes()).toEqual([]);
  expectAppends(1, 0);
  expect(await a.engine.run()).toMatchObject({ kind: 'synced', pushed: 0 });
  expectAppends(1, 0);

  network.exchange = (_request, send) => send();
  const parent = saved(await a.engine.submitVersionAction(firstAction));
  const retried = saved(await a.engine.submitVersionAction(secondAction));
  const posts = posted(requests);
  expect(posts[0].body).toBeDefined();
  expect(posts[1].body).toBe(posts[0].body);
  expect(ok(await observer.cloud.versions.read(retried.fileId)).record.parents).toEqual([parent.version]);
  expectAppends(3, 2);
});

it('records two identical physical files as one logical action', async () => {
  const { a, drive, network, history, expectAppends } = setup();
  network.exchange = async (request, send) => {
    const reply = await send();
    if (request.method === 'POST') {
      const [file] = drive.listFiles();
      drive.seed(file.name, file.appProperties, drive.bodyOf(file.name));
      throw new Error('create response lost');
    }
    return reply;
  };
  const action = a.captureSave(original, null, true);
  await expect(a.engine.submitVersionAction(action)).resolves.toMatchObject({ kind: 'saved', version: action.actionId });
  const verified = await history();
  expect(verified.tips).toEqual([action.actionId]);
  expect(verified.versions).toHaveLength(1);
  expect(verified.versions[0].fileIds).toHaveLength(2);
  expect(await a.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, pushed: 0 });
  const [owned] = a.ledger.versionIndexes()[0].documents;
  if (owned.owner !== 'v2') throw new Error('Expected version ownership');
  expect(owned.versions).toHaveLength(1);
  expect(owned.versions[0].fileIds).toHaveLength(2);
  expectAppends(1, 2);
});

it('refuses an unsuccessful local write without sending or advancing the ledger', async () => {
  const { a, requests } = setup();
  a.projects.refusePut = true;
  expect(await a.engine.submitVersionAction(a.captureSave(original, null, true)))
    .toEqual({ kind: 'refused', reason: 'localWrite' });
  expect(a.ledger.versionIndexes()).toEqual([]);
  expect(requests).toEqual([]);
});

it('reports failed read-back, preserves the old base, and verifies the existing upload on retry', async () => {
  const { a, start, network, expectAppends } = setup();
  const root = await start();
  const before = a.ledger.versionIndexes();
  network.exchange = (request, send) => request.url.searchParams.get('alt') === 'media' &&
    request.url.pathname.endsWith('/file-2') ? Promise.resolve(new Response('unavailable', { status: 503 })) : send();
  const action = a.captureSave(edited, root.version);
  expect(await a.engine.submitVersionAction(action)).toMatchObject({ kind: 'failed', reason: 'readBack' });
  expect(a.ledger.versionIndexes()).toEqual(before);
  network.exchange = (_request, send) => send();
  expect(await a.engine.run()).toMatchObject({ kind: 'synced', pulled: 0, held: 1 });
  expect(a.ledger.versionIndexes()).toEqual(before);
  expect(await a.engine.submitVersionAction(action)).toMatchObject({ kind: 'saved', version: action.actionId });
  expectAppends(2);
});

it('requires the complete stored envelope even when the version ID and payload agree', async () => {
  const { a, drive, network, expectAppends } = setup();
  network.exchange = (request, send) => {
    if (request.url.searchParams.get('alt') === 'media') {
      const [file] = drive.listFiles();
      const read = parseVersionRecord(drive.bodyOf(file.name), file.appProperties);
      if (read.kind !== 'ok') throw new Error(read.reason);
      const replacement = buildVersionRecord({ ...read.value, device: 'Different device' });
      if (replacement.kind !== 'ok') throw new Error(replacement.reason);
      return Promise.resolve(new Response(replacement.value.media));
    }
    return send();
  };
  expect(await a.engine.submitVersionAction(a.captureSave(original, null, true)))
    .toMatchObject({ kind: 'failed', reason: 'readBack' });
  expect(a.ledger.versionIndexes()).toEqual([]);
  expectAppends(1);
});

it('reports a refused ledger write and acknowledges the verified upload on a retry after storage recovers', async () => {
  const { a, expectAppends } = setup();
  const set = a.storage.set;
  const fail = vi.spyOn(a.storage, 'set').mockImplementation((key, value) => {
    if (key !== LEDGER_KEY) set(key, value);
  });
  const action = a.captureSave(original, null, true);
  expect(await a.engine.submitVersionAction(action)).toEqual({ kind: 'failed', reason: 'ledgerWrite' });
  expect(a.ledger.versionIndexes()).toEqual([]);
  fail.mockRestore();
  expect(await a.engine.submitVersionAction(action)).toMatchObject({ kind: 'saved', version: action.actionId });
  expectAppends(1);
});

it('refuses a legacy-owned project through either its legacy body or Bin mark', async () => {
  for (const kind of ['project', 'projectBin'] as const) {
    const { a, drive, requests } = setup();
    const legacyId: DocId = { kind, uuid: doc.uuid };
    const hash = bodyHashOf(original);
    if (hash === null) throw new Error('Expected a valid body');
    ok(await a.cloud.create(legacyId, original, {
      parentRevision: null, layout: 2, seq: 1, writer: a.ledger.deviceId().text, device: 'Legacy', hash,
    }));
    requests.length = 0;
    expect(await a.engine.submitVersionAction(a.captureSave(edited, null, true)))
      .toEqual({ kind: 'refused', reason: 'legacyOwned' });
    expect(a.ledger.versionIndexes()).toEqual([]);
    expect(drive.listFiles().map(file => file.appProperties.app)).toEqual(['openisd']);
    expect(requests.every(request => request.method === 'GET')).toBe(true);
  }
});

it('holds an action while the account is unknown or version inventory is incomplete', async () => {
  const { a, network, requests, expectAppends } = setup();
  const action = a.captureSave(original, null, true);
  a.account.name = '';
  expect(await a.engine.submitVersionAction(action)).toEqual({ kind: 'held', reason: 'accountUnknown' });
  expect(requests).toEqual([]);
  a.account.name = 'test';
  network.exchange = (request, send) => request.url.searchParams.get('fields')?.includes('files(id,name,appProperties)')
    ? Promise.resolve(new Response('unavailable', { status: 503 })) : send();
  expect(await a.engine.submitVersionAction(action)).toEqual({ kind: 'held', reason: 'inventoryIncomplete' });
  expect(a.ledger.versionIndexes()).toEqual([]);
  expectAppends(0);
  network.exchange = (_request, send) => send();
  expect(await a.engine.run()).toMatchObject({ kind: 'synced', pushed: 0 });
  expect(await a.engine.submitVersionAction(action)).toMatchObject({ kind: 'saved', version: action.actionId });
  expectAppends(1);
});
