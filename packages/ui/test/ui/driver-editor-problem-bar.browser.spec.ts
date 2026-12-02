/**
 * The Driver Editor states its problems inside the dialog, in the app's one style: a red bar just above the buttons
 * with the first error's sentence (and "and N more"), a red outline on the box that clears it, and no triangle on that
 * box. A blank figure that follows from another (Mms, Cms, Rms and BL when Vas is blank) is not outlined.
 */
import type {Locator, Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {driverWithoutVasProject} from '../fixtures/driverProblemProjects.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {PROBLEM_RED} from '../fixtures/problemBar.js';
import {fillAndCommit} from '../fixtures/numField.js';

type Viewport = 'desktop' | 'phone';

async function openEditor(page: Page, viewport: Viewport, path: string): Promise<void> {
  if (viewport === 'phone') {
    await page.setViewportSize(PIXEL_9);
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page, path);
    await page.locator('.mob-tab', {hasText: 'Driver'}).click();
    await page.getByText('Edit', {exact: true}).click();
  } else {
    await page.goto('/');
    await openAProject(page, path);
    await page.locator('.project-nav li', {hasText: 'Driver'}).click();
    await page.locator('.driver-id-row').getByRole('button', {name: 'Edit'}).click();
  }
  await expect(page.locator('.de-modal')).toBeVisible();
}

const field = (page: Page, key: string): Locator => page.locator(`.de-modal .ui-field[data-field-key="${key}"]`);
const box = (page: Page, key: string): Locator => field(page, key).locator('input').first();
const dialogBar = (page: Page): Locator => page.locator('.de-modal .problem-bar');
const barText = (page: Page): Locator => dialogBar(page).locator('.problem-bar-text');

async function expectRedBox(page: Page, key: string): Promise<void> {
  await expect(box(page, key)).toHaveCSS('outline-color', PROBLEM_RED);
  await expect(box(page, key)).toHaveCSS('outline-style', 'solid');
  await expect(field(page, key).locator('.ui-field-dq-btn')).toHaveCount(0);
}

async function expectPlainBox(page: Page, key: string): Promise<void> {
  await expect(box(page, key)).not.toHaveCSS('outline-color', PROBLEM_RED);
  await expect(field(page, key).locator('.ui-field-dq-btn')).toHaveCount(0);
}

for (const viewport of ['desktop', 'phone'] as const) {
  test.describe(`${viewport} Driver Editor problem bar`, () => {
    test('a blank Vas is one sentence in the dialog and one red box, and the figures that follow from it stay plain', async ({page}) => {
      await openEditor(page, viewport, driverWithoutVasProject('driver-without-vas'));
      await expect(dialogBar(page)).toHaveCount(1);
      await expect(barText(page)).toHaveText('Vas is blank. Enter Vas to draw the charts.');
      await expect(dialogBar(page)).toHaveCSS('background-color', PROBLEM_RED);
      await expect(dialogBar(page)).not.toContainText(/and \d+ more/);
      await expect(page.locator('.de-modal')).not.toContainText('Saves fine, but the charts stay blank');
      await expect(page.locator('.de-modal .de-incomplete')).toHaveCount(0);

      await expectRedBox(page, 'Vas_m3');
      for (const key of ['Mms_kg', 'Cms_m_per_N', 'Rms_kg_per_s', 'BL_Tm', 'Fs_hz', 'Qes', 'Qms', 'Re_ohm', 'Sd_m2']) await expectPlainBox(page, key);
      await expect(page.locator('.de-modal [data-problem="error"]')).toHaveCount(1);
    });

    test('a click on the bar focuses the missing box, and a legal value clears the bar, the outline and fills in the calculated figures', async ({page}) => {
      await openEditor(page, viewport, driverWithoutVasProject('driver-without-vas'));
      await dialogBar(page).click();
      await expect(box(page, 'Vas_m3')).toBeFocused();

      await fillAndCommit(box(page, 'Vas_m3'), '30');
      await expect(dialogBar(page)).toHaveCount(0);
      await expect(page.locator('.de-modal [data-problem="error"]')).toHaveCount(0);
      await expect(box(page, 'Vas_m3')).not.toHaveCSS('outline-color', PROBLEM_RED);
      for (const key of ['Mms_kg', 'Cms_m_per_N', 'Rms_kg_per_s', 'BL_Tm']) {
        await expect(box(page, key)).not.toHaveValue('');
        await expectPlainBox(page, key);
      }
    });

    test('two errors show the first with "and 1 more", and a second click goes to the next box', async ({page}) => {
      await openEditor(page, viewport, driverWithoutVasProject('driver-without-vas-mms-zero', {mmsZero: true}));
      await expect(barText(page)).toHaveText(/^Mms is 0 .*It must be greater than 0\. Change it to a number above 0\.$/);
      await expect(dialogBar(page).locator('.problem-bar-more')).toHaveText('and 1 more');
      await expectRedBox(page, 'Mms_kg');
      await expectRedBox(page, 'Vas_m3');
      await expectPlainBox(page, 'Cms_m_per_N');

      await dialogBar(page).click();
      await expect(box(page, 'Mms_kg')).toBeFocused();
      await dialogBar(page).click();
      await expect(barText(page)).toHaveText('Vas is blank. Enter Vas to draw the charts.');
      await expect(box(page, 'Vas_m3')).toBeFocused();
    });
  });
}
