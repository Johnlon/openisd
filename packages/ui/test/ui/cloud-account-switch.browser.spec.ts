import type {Page} from '@playwright/test';
import {expect, openAProject, test} from '../fixtures.js';
import {DriveEmulator} from '../fixtures/driveEmulator.js';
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
