import {expect, test} from '../fixtures.js';
import {forceMobileSkin, tapMobileMenuItem} from '../fixtures/mobileSkin.js';

test('using a driver on an empty phone starts a project with that driver', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await forceMobileSkin(page);
  await page.goto('/');
  await expect(page.locator('.mob-empty')).toBeVisible();
  await tapMobileMenuItem(page, 'Manage Drivers');
  await page.locator('.mob-drivers-library .ditem', {hasText: 'Tang Band W5-1138SMF'}).click();
  await page.locator('.mob-drivers-library .use-btn').click();
  const wizard = page.locator('.mob-np-overlay');
  await expect(wizard).toBeVisible();
  await wizard.locator('.np-primary').click();
  await expect(wizard.locator('.mob-np-banner-name')).toContainText('W5-1138SMF');
});
