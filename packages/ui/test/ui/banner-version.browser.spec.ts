import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import type {Locator} from '@playwright/test';
import {z} from 'zod';
import {expect, openAMobileProject, test} from '../fixtures.js';
import {forceMobileSkin, tapMobileMenuItem} from '../fixtures/mobileSkin.js';
import {PHONE_SIZES} from '../fixtures/phoneSizes.js';
import {connectedToDrive} from './fixtures/driveConnected.js';

async function capturePhoneHeader(header: Locator, size: string, screen: string): Promise<void> {
  const directory = process.env.OPENISD_PHONE_HEADER_EVIDENCE;
  if (directory) await header.screenshot({path: join(directory, `${size}-${screen.toLowerCase()}.png`), animations: 'disabled'});
}

test('a build with no public number shows no banner version on desktop or at 360px, and About leads with the day', async ({appPage: page}) => {
  await page.setViewportSize({width: 1280, height: 900});
  await page.goto('/');

  const heading = /^OpenISD · \d{1,2} [A-Z][a-z]{2} \d{4}$/;
  await page.locator('.tb-btn[title="Info"]').click();
  await page.locator('.dropdown-menu.open .menu-item', {hasText: /^About OpenISD$/}).click();
  await expect(page.getByTestId('running-heading')).toHaveText(heading);
  await expect(page.getByTestId('banner-version')).toHaveCount(0);
  await page.locator('.sp-x').click();

  await page.setViewportSize({width: 360, height: 800});
  await forceMobileSkin(page, 'window');
  await page.goto('/');
  await openAMobileProject(page);

  await expect(page.getByTestId('banner-version')).toHaveCount(0);
  await expect(page.locator('.mob-hamburger')).toBeVisible();
  await expect(page.getByTestId('mob-save')).toBeVisible();
  const phoneHeader = page.locator('.mob-topbar');
  const layout = await phoneHeader.evaluate(header => {
    const bounds = header.getBoundingClientRect();
    const controls = [...header.querySelectorAll<HTMLElement>('button')]
      .filter(button => button.getBoundingClientRect().width > 0);
    return {
      fitsViewport: bounds.left >= 0 && bounds.right <= window.innerWidth,
      controlsFit: controls.every(button => {
        const rect = button.getBoundingClientRect();
        return rect.left >= bounds.left && rect.right <= bounds.right;
      }),
      visibleControls: controls.length,
    };
  });
  expect(layout.fitsViewport).toBe(true);
  expect(layout.controlsFit).toBe(true);
  expect(layout.visibleControls).toBeGreaterThan(0);

  await tapMobileMenuItem(page, 'About OpenISD');
  await expect(page.getByTestId('running-heading')).toHaveText(heading);
  await page.locator('.sp-x').click();

  mkdirSync(join(process.cwd(), 'test-results'), {recursive: true});
  await phoneHeader.screenshot({path: join(process.cwd(), 'test-results', 'banner-version.png')});
});

for (const {width, height} of PHONE_SIZES) {
  test(`a numbered build keeps the ${width}px phone header for the project name`, async ({page}) => {
    const {version} = z.object({version: z.string()}).parse(await (await page.request.get('/build-info.json')).json());
    const stamp = version.slice(1);
    await page.route('**/v/index.json', route => route.fulfill({json: [
      {stamp, kind: 'release', tag: version, version: '7.0.964', url: 'https://example.test/release', published: stamp, subject: 'Test build', latest: true},
    ]}));
    await page.setViewportSize({width, height});
    await forceMobileSkin(page);
    await connectedToDrive(page);
    await page.goto('/');
    const header = page.locator('.mob-topbar');
    await tapMobileMenuItem(page, 'About OpenISD');
    await expect(page.getByTestId('running-heading')).toContainText('7.0.964');
    await page.locator('.sp-x').click();
    const size = `${width}x${height}`;
    await capturePhoneHeader(header, size, 'empty');

    await openAMobileProject(page, undefined, 'W5-1138SMF sealed 8 L.owpr');
    await expect(page.locator('.mob-header-sync')).toBeVisible();
    const title = header.locator('.mob-project-title-text');
    for (const tab of ['Box', 'Driver', 'Signal', 'Filters']) {
      await page.locator('.mob-tab').getByText(tab, {exact: true}).click();
      await capturePhoneHeader(header, size, tab);
    }
    await expect(header.getByTestId('banner-version')).toHaveCount(0);
    await expect(title).toHaveText('W5-1138SMF sealed 8 L');
    expect(await title.evaluate(el => el.scrollHeight <= el.clientHeight)).toBe(true);
  });
}
