import {mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {expect, openAMobileProject, test} from '../fixtures.js';
import {forceMobileSkin, tapMobileMenuItem} from '../fixtures/mobileSkin.js';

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
