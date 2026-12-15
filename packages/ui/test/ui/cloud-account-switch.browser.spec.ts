import type {Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {DriveEmulator} from '../fixtures/driveEmulator.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {CURRENT_STORAGE_LAYOUT, enableCloudSync} from './fixtures/cloudSyncStubs.js';

async function storeSignIn(page: Page, accessToken: string, account: string): Promise<void> {
  await page.evaluate(({accessToken, account}) => {
    localStorage.setItem('openisd_cloud_auth', JSON.stringify({
      kind: 'token', accessToken, account, expiresAt_ms: Date.now() + 3_600_000,
    }));
  }, {accessToken, account});
}

test('boot sync stops without uploading when another tab switches Drive accounts', async ({page, context}) => {
  const driveA = new DriveEmulator();
  const driveB = new DriveEmulator();
  const writes: string[] = [];
  let releaseCursor = () => {};
  const cursorGate = new Promise<void>(resolve => { releaseCursor = resolve; });
  let cursorHeld = false;

  await page.route('**/www.googleapis.com/**', async route => {
    const request = route.request();
    const auth = request.headers()['authorization'];
    const method = request.method();
    const path = new URL(request.url()).pathname;
    if (method !== 'GET') writes.push(`${method} ${path} ${auth}`);
    const drive = auth === 'Bearer tokenA' ? driveA : auth === 'Bearer tokenB' ? driveB : null;
    if (drive === null) {
      await route.fulfill({status: 401, json: {}});
      return;
    }
    const reply = await drive.fetch(request.url(), {method, headers: request.headers(), body: request.postData() ?? undefined});
    const body = await reply.text();
    if (auth === 'Bearer tokenA' && path === '/drive/v3/changes/startPageToken' && !cursorHeld) {
      cursorHeld = true;
      await cursorGate;
    }
    // A later run must read B before it can write. Leave that read pending while asserting A's outcome.
    if (auth === 'Bearer tokenB' && method === 'GET') return;
    await route.fulfill({status: reply.status, contentType: 'application/json', body});
  });

  await enableCloudSync(page);
  await page.addInitScript(layout => localStorage.setItem('openisd_storage_layout', layout), CURRENT_STORAGE_LAYOUT);
  await page.goto('/');
  await openAProject(page);
  await page.locator('.tb-btn[title^="Save - "]').click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem('openisd_projects'))).not.toBeNull();

  // The second tab represents the sign-in result without starting a sync of its own.
  const signInTab = await context.newPage();
  await signInTab.route('**/drive-sign-in', route => route.fulfill({contentType: 'text/html', body: '<title>Drive sign-in</title>'}));
  await signInTab.goto(new URL('/drive-sign-in', page.url()).href);
  await page.bringToFront();
  await storeSignIn(page, 'tokenA', 'a@example.com');
  await page.reload();
  await expect.poll(() => cursorHeld, {timeout: 20_000}).toBe(true);

  const ledgerBefore = await page.evaluate(() => localStorage.getItem('openisd_cloud_state'));
  try {
    await storeSignIn(signInTab, 'tokenB', 'b@example.com');
  } finally {
    releaseCursor();
  }

  const reconnect = page.locator('.cloud-reconnect-strip').getByRole('button', {name: 'Reconnect'});
  await expect.poll(async () => writes.length > 0 || await reconnect.isVisible()).toBe(true);
  expect(writes).toEqual([]);
  await expect(reconnect).toBeVisible();
  expect(driveA.listFiles()).toEqual([]);
  expect(driveB.listFiles()).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem('openisd_cloud_state'))).toBe(ledgerBefore);
});

const PAUSE_MESSAGE = 'You are signed in to a different Google account, so syncing has stopped. Your projects stay on this device until you press Start syncing.';

async function openWithDifferentAccount(page: Page, phone: boolean) {
  const driveA = new DriveEmulator();
  const driveB = new DriveEmulator();
  const writes: string[] = [];
  await page.route('**/www.googleapis.com/**', async route => {
    const request = route.request();
    const method = request.method();
    const auth = request.headers()['authorization'];
    const drive = auth === 'Bearer tokenA' ? driveA : auth === 'Bearer tokenB' ? driveB : null;
    if (drive === null) {
      await route.fulfill({status: 401, json: {}});
      return;
    }
    const path = new URL(request.url()).pathname;
    if (method !== 'GET') writes.push(`${method} ${path} ${auth}`);
    if (path === '/drive/v3/about') {
      await route.fulfill({json: {user: {emailAddress: drive === driveA ? 'a@example.com' : 'b@example.com'}}});
      return;
    }
    const reply = await drive.fetch(request.url(), {method, headers: request.headers(), body: request.postData() ?? undefined});
    await route.fulfill({status: reply.status, contentType: 'application/json', body: await reply.text()});
  });

  if (phone) await forceMobileSkin(page, 'window');
  await enableCloudSync(page);
  await page.addInitScript(layout => localStorage.setItem('openisd_storage_layout', layout), CURRENT_STORAGE_LAYOUT);
  await page.goto('/');
  if (phone) {
    await openAMobileProject(page);
    await page.getByTestId('mob-save').click();
  } else {
    await openAProject(page);
    await page.locator('.tb-btn[title^="Save - "]').click();
  }

  const banner = page.getByTestId('reconnect-strip');
  const badge = page.locator('.cloud-sync-badge');
  const done = badge.locator('.icon-cloudDone');
  const alert = badge.locator('.icon-cloudAlert');
  const savedProjects = () => page.evaluate(() => localStorage.getItem('openisd_projects'));
  await expect.poll(savedProjects).not.toBeNull();
  await storeSignIn(page, 'tokenA', 'a@example.com');
  await page.reload();
  await expect(done).toBeVisible();
  await expect(banner).toHaveCount(0);
  expect(driveA.listFiles().filter(file => file.name.startsWith('project-'))).toHaveLength(1);

  // Reopening on the same account keeps the normal sync status.
  await page.reload();
  await expect(done).toBeVisible();
  await expect(banner).toHaveCount(0);

  const projectsBefore = await savedProjects();
  const driveABefore = driveA.listFiles();
  const bodyBefore = driveA.bodyOf('project-');
  writes.length = 0;
  // A manual OAuth callback must identify the token's account even when the old grant was for A.
  await page.evaluate(() => {
    localStorage.setItem('openisd_cloud_auth', JSON.stringify({
      kind: 'pending', state: 'switch-account', returnTo: '/', silent: false, account: 'a@example.com',
    }));
  });
  const callback = new URL('/', page.url());
  callback.hash = 'access_token=tokenB&expires_in=3600&state=switch-account';
  await page.goto(callback.href);
  await page.reload();
  const start = banner.getByRole('button', {name: 'Start syncing', exact: true});
  const later = banner.getByRole('button', {name: 'Later', exact: true});

  async function expectPaused(): Promise<void> {
    await expect(alert).toBeVisible();
    await expect(badge).toHaveCSS('color', 'rgb(192, 0, 22)');
    await expect(banner.getByText(PAUSE_MESSAGE, {exact: true})).toBeVisible();
    await expect(start).toBeVisible();
    await expect(later).toBeVisible();
  }

  async function expectNoSync(): Promise<void> {
    expect(writes).toEqual([]);
    expect(driveA.listFiles()).toEqual(driveABefore);
    expect(driveA.bodyOf('project-')).toBe(bodyBefore);
    expect(driveB.listFiles()).toEqual([]);
    expect(await savedProjects()).toBe(projectsBefore);
  }

  return {driveB, banner, badge, done, alert, start, later, expectPaused, expectNoSync};
}

for (const {skin, phone} of [{skin: 'desktop', phone: false}, {skin: 'phone', phone: true}]) {
  test(`${skin}: Start syncing approves and remembers the new Drive account`, async ({page}) => {
    const view = await openWithDifferentAccount(page, phone);
    await view.expectPaused();
    await view.expectNoSync();

    await view.start.click();
    await expect(view.banner).toHaveCount(0);
    await expect(view.done).toBeVisible();
    expect(view.driveB.listFiles().filter(file => file.name.startsWith('project-'))).toHaveLength(1);
    const recordedAccount = await page.evaluate(() => {
      const stored = localStorage.getItem('openisd_cloud_state');
      const state: unknown = stored === null ? null : JSON.parse(stored);
      return typeof state === 'object' && state !== null && 'account' in state ? state.account : null;
    });
    expect(recordedAccount).toBe('b@example.com');

    await page.reload();
    await expect(view.done).toBeVisible();
    await expect(view.banner).toHaveCount(0);

    // A different sign-in is now measured from B, even when it goes back to A.
    await storeSignIn(page, 'tokenA', 'a@example.com');
    await page.reload();
    await view.expectPaused();
  });

  test(`${skin}: Later leaves Drive sync paused and the notice returns on reload`, async ({page}) => {
    const view = await openWithDifferentAccount(page, phone);
    await view.expectPaused();
    await view.expectNoSync();

    await view.later.click();
    await expect(view.banner).toHaveCount(0);
    await expect(view.alert).toBeVisible();
    await expect(view.badge).toHaveCSS('color', 'rgb(192, 0, 22)');
    await view.expectNoSync();

    await page.reload();
    await view.expectPaused();
    await view.expectNoSync();
  });
}
