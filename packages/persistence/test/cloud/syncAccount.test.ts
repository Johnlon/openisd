import { expect, it } from 'vitest';
import { DeviceName, docFileName, type SyncActivity, type VersionDocId } from '@openisd/design/cloud';
import { DriveEmulator } from '../../../ui/test/fixtures/driveEmulator.js';
import { createImplicitSession } from '../../src/cloud/auth/implicitSession.js';
import { createTokenStore } from '../../src/cloud/auth/tokenStore.js';
import { createAccountNamer } from '../../src/cloud/accountNamer.js';
import { createCloudSync } from '../../src/cloud/cloudSync.js';
import { createDriveStore } from '../../src/cloud/drive/driveStore.js';
import { createFetchHttp } from '../../src/cloud/http.js';
import type { LocalDoc } from '../../src/cloud/localDocs.js';
import { createSyncEngine } from '../../src/cloud/syncEngine.js';
import { createSyncLedger, LEDGER_KEY } from '../../src/cloud/syncLedger.js';
import { createVersionActionId, type VersionAction } from '../../src/cloud/syncRun.js';
import { createSyncScheduler } from '../../src/cloud/syncScheduler.js';
import { createStorageBackup } from '../../src/repos/storageBackup.js';
import { createSharedMemoryStorage } from '../../src/storage/keyValueStorage.js';
import { FakeLocalDocs } from './fakeLocalDocs.js';

function fixture(useVersions: boolean) {
  const shared = createSharedMemoryStorage();
  const storage = shared.tab();
  const store = createTokenStore(storage);
  const otherTab = createTokenStore(shared.tab());
  const now = () => 50;
  const random = () => new Uint8Array(16).fill(5);
  const sessionDeps = {
    config: { clientId: 'client', redirectUri: 'https://openisd.app/', scopes: [] },
    guard: { leave() {} },
    revoker: { async revoke() {} },
    location: { href: 'https://openisd.app/', hash: '', replaceState() {} },
    clock: now,
    random,
  };
  const session = createImplicitSession({ ...sessionDeps, store });
  const secondSession = createImplicitSession({ ...sessionDeps, store: otherTab });
  const first = { token: 'first', renewedToken: 'first-renewed', email: 'first@example.com', drive: new DriveEmulator() };
  const second = { token: 'second', renewedToken: 'second-renewed', email: 'second@example.com', drive: new DriveEmulator() };
  function signIn(token: string, name: string): void {
    otherTab.write({ kind: 'token', accessToken: token, account: name, expiresAt_ms: 3_600_000 });
  }
  signIn(first.token, first.email);

  const requests: { method: string; path: string }[] = [];
  const writes: { method: string; account: string }[] = [];
  let afterReply = (_path: string, _method: string): void | Promise<void> => {};
  let online = true;
  const http = createFetchHttp(async (input, init) => {
    const url = new URL(String(input));
    const authorization = new Headers(init?.headers).get('authorization');
    const account = [first, second].find(item =>
      authorization === `Bearer ${item.token}` || authorization === `Bearer ${item.renewedToken}`);
    if (account === undefined) throw new Error('Missing emulator account');
    const method = init?.method ?? 'GET';
    requests.push({ method, path: url.pathname });
    if (method !== 'GET') writes.push({ method, account: account.email });
    if (url.pathname === '/drive/v3/about') {
      expect(url.searchParams.get('fields')).toBe('user(emailAddress)');
      if (!online) throw new Error('Offline');
      return Response.json({ user: { emailAddress: account.email } });
    }
    const reply = await account.drive.fetch(input, init);
    await afterReply(url.pathname, method);
    return reply;
  }, () => online);
  const cloud = createDriveStore({ http, session });
  const ledger = createSyncLedger({ storage, random });
  const project = {
    id: { kind: 'project', uuid: '00000000-0000-4000-8000-000000000064' },
    body: '{"name":"Local project"}',
    layout: 2,
  } satisfies LocalDoc & { id: VersionDocId };
  const otherProject = {
    id: { kind: 'project', uuid: '00000000-0000-4000-8000-000000000065' },
    body: '{"name":"Second project"}',
    layout: 2,
  } satisfies LocalDoc & { id: VersionDocId };
  const local = new FakeLocalDocs('project', [project]);
  const activity: SyncActivity[] = [];
  const deps = {
    cloud, ledger, local: [local], layout: 2, now, backup: createStorageBackup(storage, now),
    deviceName: DeviceName.ofBrowser('Linux', 0),
    progress: { started() {}, pushed() {}, moved(event: SyncActivity) { activity.push(event); } },
  };
  const engine = useVersions ? createSyncEngine({
    ...deps,
    versionSync: { store: cloud.versions, account() {
      const grant = session.grant();
      return grant.kind === 'connected' ? grant.account : null;
    } },
  }) : createSyncEngine(deps);
  const scheduler = createSyncScheduler({
    engine, session, ledger, now, visible: () => true,
    namer: createAccountNamer({
      grant: () => session.grant(), identity: cloud,
      nameAccount: email => session.nameAccount(email), onRefused() {},
    }),
    timer: { after: () => () => {}, every: () => () => {} },
    lock: { withLock: (_name, run) => run() },
    debounce_ms: 1, focusGap_ms: 1, tick_ms: 1,
    onOutcome: outcome => sync.onOutcome(outcome),
  });
  const sync = createCloudSync({ session, scheduler, ledger, engine, now });
  return {
    cloud, engine, sync, local, ledger, project, otherProject, first, second, session, secondSession, signIn, requests, writes, activity,
    ledgerText: () => storage.get(LEDGER_KEY),
    afterReply(fn: typeof afterReply) { afterReply = fn; },
    async renew(token: string) {
      otherTab.write({ kind: 'pending', state: 'renew', returnTo: '/', silent: true, account: first.email });
      // The callback is handled by a separate session during app boot.
      await secondSession.onBoot({ search: '', hash: `#access_token=${token}&expires_in=3600&state=renew` });
    },
    goOffline() { online = false; },
    goOnline() { online = true; },
  };
}

it.each(['disconnect', 'switch account', 'token before account name'])('stops after the cursor reply on %s', async change => {
  const f = fixture(false);
  const before = f.ledgerText();
  f.afterReply(async path => {
    if (path !== '/drive/v3/changes/startPageToken') return;
    if (change === 'disconnect') await f.secondSession.disconnect();
    else f.signIn(f.second.token, change === 'token before account name' ? f.first.email : f.second.email);
  });

  const outcome = await f.engine.run();
  if (change === 'token before account name') f.secondSession.nameAccount(f.second.email);

  expect.soft(f.writes).toEqual([]);
  expect.soft(f.first.drive.listFiles()).toEqual([]);
  expect.soft(f.second.drive.listFiles()).toEqual([]);
  expect.soft(outcome.kind).toBe('reconnect');
  expect.soft(f.ledger.cursor()).toBeNull();
  expect.soft(f.ledger.rows()).toEqual([]);
  expect.soft(f.ledgerText()).toBe(before);
  expect(f.local.docs).toEqual([f.project]);
});

it('stops after the first listing without reading the second account', async () => {
  const f = fixture(false);
  const before = f.ledgerText();
  f.afterReply(path => {
    if (path === '/drive/v3/files') f.signIn(f.second.token, f.first.email);
  });

  const outcome = await f.engine.run();
  expect.soft(f.requests).toEqual([{ method: 'GET', path: '/drive/v3/files' }]);
  expect.soft(f.writes).toEqual([]);
  expect.soft(f.first.drive.listFiles()).toEqual([]);
  expect.soft(f.second.drive.listFiles()).toEqual([]);
  expect.soft(outcome.kind).toBe('reconnect');
  expect.soft(f.ledger.cursor()).toBeNull();
  expect.soft(f.ledger.rows()).toEqual([]);
  expect.soft(f.ledgerText()).toBe(before);
  expect(f.local.docs).toEqual([f.project]);
});

it.each(['disconnect', 'switch account'])('discards the interrupted run after a successful upload on %s', async change => {
  const f = fixture(false);
  f.local.docs = [f.otherProject];
  expect((await f.engine.run()).kind).toBe('synced');
  const before = f.ledgerText();
  f.writes.length = 0;
  f.activity.length = 0;
  const edited = { ...f.otherProject, body: '{"name":"Second project edited locally"}' };
  f.local.docs = [f.project, edited];
  // Create runs before update, so the edited project is still pending when the first upload finishes.
  f.afterReply(async (_path, method) => {
    if (method !== 'POST') return;
    if (change === 'disconnect') await f.secondSession.disconnect();
    else f.signIn(f.second.token, f.first.email);
  });

  const outcome = await f.engine.run();
  expect.soft(f.writes).toEqual([{ method: 'POST', account: f.first.email }]);
  expect.soft(f.first.drive.bodyOf(docFileName(f.project.id))).toBe(f.project.body);
  expect.soft(f.first.drive.bodyOf(docFileName(f.otherProject.id))).toBe(f.otherProject.body);
  expect.soft(f.second.drive.listFiles()).toEqual([]);
  expect.soft(outcome.kind).toBe('reconnect');
  expect.soft(f.ledger.row(f.project.id)).toBeNull();
  expect.soft(f.ledgerText()).toBe(before);
  expect.soft(f.activity).toEqual([]);
  expect(f.local.docs).toEqual([f.project, edited]);
});

it('syncs normally and uses a newly selected account on the next run', async () => {
  const f = fixture(false);
  expect(await f.engine.run()).toMatchObject({ kind: 'synced', pushed: 1 });
  expect(f.first.drive.bodyOf(docFileName(f.project.id))).toBe(f.project.body);
  f.signIn(f.second.token, f.second.email);
  f.local.docs.push(f.otherProject);

  expect(await f.engine.run()).toMatchObject({ kind: 'synced', pushed: 1 });
  expect(f.second.drive.bodyOf(docFileName(f.otherProject.id))).toBe(f.otherProject.body);
  expect(f.writes).toEqual([
    { method: 'POST', account: f.first.email },
    { method: 'POST', account: f.second.email },
  ]);
});

it('leaves both Drives and the device unchanged when sync is requested on a different account', async () => {
  const f = fixture(false);
  await f.sync.syncNow();
  expect(f.sync.status().kind).toBe('synced');
  const projectName = docFileName(f.project.id);
  expect(f.first.drive.bodyOf(projectName)).toBe(f.project.body);

  f.signIn(f.second.token, f.second.email);
  f.local.docs.push(f.otherProject);
  f.writes.length = 0;
  const before = f.ledgerText();
  await f.sync.syncNow();
  await f.sync.syncNow();

  expect.soft(f.writes).toEqual([]);
  expect.soft(f.first.drive.bodyOf(projectName)).toBe(f.project.body);
  expect.soft(f.second.drive.listFiles()).toEqual([]);
  expect.soft(f.ledgerText()).toBe(before);
  expect(f.local.docs).toEqual([f.project, f.otherProject]);
});

it('requires reconnect when silent renewal returns a different account', async () => {
  const f = fixture(false);
  const before = f.ledgerText();
  await f.renew(f.second.renewedToken);

  await f.sync.syncNow();
  expect.soft(f.sync.status()).toMatchObject({ kind: 'reconnect', account: f.first.email });
  expect.soft(f.session.grant()).toEqual({ kind: 'reconnect', account: f.first.email });
  expect.soft(f.requests).toEqual([{ method: 'GET', path: '/drive/v3/about' }]);
  expect.soft(f.writes).toEqual([]);
  expect.soft(f.first.drive.listFiles()).toEqual([]);
  expect.soft(f.second.drive.listFiles()).toEqual([]);
  expect.soft(f.ledger.cursor()).toBeNull();
  expect.soft(f.ledger.rows()).toEqual([]);
  expect.soft(f.ledgerText()).toBe(before);
  expect(f.local.docs).toEqual([f.project]);
});

it('verifies a silent renewal for the same account and syncs normally', async () => {
  const f = fixture(false);
  await f.renew(f.first.renewedToken);

  expect(await f.engine.run()).toMatchObject({ kind: 'synced', pushed: 1 });
  expect.soft(f.requests[0]).toEqual({ method: 'GET', path: '/drive/v3/about' });
  expect(f.first.drive.bodyOf(docFileName(f.project.id))).toBe(f.project.body);
  expect(f.second.drive.listFiles()).toEqual([]);
});

it('does not sync or request reconnect when silent renewal cannot verify identity offline', async () => {
  const f = fixture(false);
  const before = f.ledgerText();
  await f.renew(f.second.renewedToken);
  f.goOffline();

  expect.soft(await f.engine.run()).toMatchObject({ kind: 'stopped', reason: 'offline' });
  expect.soft(f.session.grant()).toEqual({ kind: 'connected', account: f.first.email });
  expect.soft(f.requests).toEqual([{ method: 'GET', path: '/drive/v3/about' }]);
  expect.soft(f.writes).toEqual([]);
  expect.soft(f.first.drive.listFiles()).toEqual([]);
  expect.soft(f.second.drive.listFiles()).toEqual([]);
  expect.soft(f.ledgerText()).toBe(before);
  expect(f.local.docs).toEqual([f.project]);

  f.goOnline();
  expect(await f.engine.run()).toMatchObject({ kind: 'reconnect' });
  expect(f.writes).toEqual([]);
});

it('leaves a pending pull untouched when the token changes during an upload', async () => {
  const f = fixture(false);
  const before = f.ledgerText();
  f.first.drive.seed(docFileName(f.otherProject.id), {
    app: 'openisd', kind: 'project', uuid: '00000000-0000-4000-8000-000000000065',
    layout: '2', seq: '1', writer: 'device', device: 'Other device',
  }, f.otherProject.body);
  f.afterReply((_path, method) => {
    if (method === 'POST') f.signIn(f.second.token, f.first.email);
  });

  const outcome = await f.engine.run();

  expect.soft(outcome.kind).toBe('reconnect');
  expect.soft(f.local.putCalls).toEqual([]);
  expect.soft(f.local.docs).toEqual([f.project]);
  expect.soft(f.ledgerText()).toBe(before);
  expect(f.second.drive.listFiles()).toEqual([]);
});

it('does not report synced or save a cursor when a read-only run loses its token', async () => {
  const f = fixture(false);
  f.local.docs = [];
  const before = f.ledgerText();
  f.afterReply(path => {
    if (path === '/drive/v3/changes/startPageToken') f.signIn(f.second.token, f.first.email);
  });

  expect.soft((await f.engine.run()).kind).toBe('reconnect');
  expect.soft(f.requests.map(request => request.method)).toEqual(['GET', 'GET']);
  expect(f.ledgerText()).toBe(before);
});

it('checks the token between an update head request and its upload', async () => {
  const f = fixture(false);
  expect((await f.engine.run()).kind).toBe('synced');
  const before = f.ledgerText();
  f.writes.length = 0;
  const name = docFileName(f.project.id);
  f.second.drive.seed(name, {
    app: 'openisd', kind: 'project', uuid: '00000000-0000-4000-8000-000000000064',
    layout: '2', seq: '1', writer: 'device', device: 'Other device',
  }, f.project.body);
  const edited = { ...f.project, body: '{"name":"Local edit"}' };
  f.local.docs = [edited];
  f.afterReply((path, method) => {
    if (method === 'GET' && path === '/drive/v3/files/file-1') f.signIn(f.second.token, f.first.email);
  });

  expect.soft((await f.engine.run()).kind).toBe('reconnect');
  expect.soft(f.writes).toEqual([]);
  expect.soft(f.first.drive.bodyOf(name)).toBe(f.project.body);
  expect.soft(f.second.drive.bodyOf(name)).toBe(f.project.body);
  expect.soft(f.ledgerText()).toBe(before);
  expect(f.local.docs).toEqual([edited]);
});

function saveAction(doc: VersionDocId, payload: string): VersionAction {
  return {
    action: 'save', actionId: createVersionActionId(), doc, payload,
    displayedBase: null, newDocument: true, localWrite: 'done',
  };
}

it.each(['switch account', 'token before account name'])(
  'leaves the first version on the starting Drive and holds a second pending action on %s', async change => {
    const f = fixture(true);
    f.local.docs.push(f.otherProject);
    const first = saveAction(f.project.id, f.project.body);
    const second = saveAction(f.otherProject.id, f.otherProject.body);
    const before = f.ledgerText();
    f.afterReply((_path, method) => {
      if (method === 'POST') f.signIn(f.second.token, change === 'token before account name' ? f.first.email : f.second.email);
    });

    const outcomes = await Promise.all([f.engine.submitVersionAction(first), f.engine.submitVersionAction(second)]);

    expect.soft(outcomes.map(item => item.kind)).toEqual(['reconnect', 'reconnect']);
    expect.soft(f.writes).toEqual([{ method: 'POST', account: f.first.email }]);
    expect.soft(f.first.drive.listFiles()).toHaveLength(1);
    expect.soft(f.second.drive.listFiles()).toEqual([]);
    expect.soft(f.ledgerText()).toBe(before);
    expect.soft(f.local.docs).toEqual([f.project, f.otherProject]);
    expect(f.engine.notOnDrive()).toEqual([f.project.id, f.otherProject.id]);
  },
);

it('refuses a typed version action when the token changes before its queued send', async () => {
  const f = fixture(true);
  const action = saveAction(f.project.id, f.project.body);
  const before = f.ledgerText();
  const result = f.engine.submitVersionAction(action);
  f.signIn(f.second.token, f.first.email);

  expect.soft((await result).kind).toBe('reconnect');
  expect.soft(f.requests).toEqual([]);
  expect.soft(f.ledgerText()).toBe(before);
  expect.soft(f.local.docs).toEqual([f.project]);
  expect(f.engine.notOnDrive()).toEqual([f.project.id]);
});

it('verifies a silent renewal before reading or appending versions', async () => {
  const f = fixture(true);
  const before = f.ledgerText();
  await f.renew(f.second.renewedToken);

  const result = await f.engine.submitVersionAction(saveAction(f.project.id, f.project.body));

  expect.soft(result.kind).toBe('reconnect');
  expect.soft(f.requests).toEqual([{ method: 'GET', path: '/drive/v3/about' }]);
  expect.soft(f.session.grant()).toEqual({ kind: 'reconnect', account: f.first.email });
  expect.soft(f.writes).toEqual([]);
  expect.soft(f.ledgerText()).toBe(before);
  expect(f.local.docs).toEqual([f.project]);
});

it('discards a version pull when a subsequent legacy upload loses its token', async () => {
  const f = fixture(true);
  const version = await f.cloud.versions.append({
    version: createVersionActionId(), doc: f.otherProject.id, layout: 2, action: 'save',
    parents: [], writer: 'other-device', device: 'Other device', seq: 1, state: 'live',
    source: null, payload: f.otherProject.body,
  });
  expect(version.kind).toBe('ok');
  const before = f.ledgerText();
  f.afterReply((_path, method) => {
    if (method === 'POST') f.signIn(f.second.token, f.first.email);
  });

  expect.soft((await f.engine.run()).kind).toBe('reconnect');
  expect.soft(f.local.putCalls).toEqual([]);
  expect.soft(f.local.docs).toEqual([f.project]);
  expect.soft(f.activity).toEqual([]);
  expect.soft(f.ledgerText()).toBe(before);
  expect(f.second.drive.listFiles()).toEqual([]);
});

it('binds a captured action before delivery and keeps it out of a later account’s legacy uploads', async () => {
  const f = fixture(true);
  const action = saveAction(f.project.id, f.project.body);
  const deliver = f.engine.captureVersionAction(action);
  f.signIn(f.second.token, f.first.email);

  expect(await deliver()).toEqual({ kind: 'reconnect', pendingLocal: 1 });
  expect(f.requests).toEqual([]);
  f.secondSession.nameAccount(f.second.email);
  expect(await f.engine.run()).toMatchObject({ kind: 'synced', pushed: 0, left: 1 });
  expect(await f.engine.submitVersionAction(action)).toEqual({ kind: 'reconnect', pendingLocal: 1 });
  expect(f.writes).toEqual([]);
  expect(f.local.docs).toEqual([f.project]);
});
