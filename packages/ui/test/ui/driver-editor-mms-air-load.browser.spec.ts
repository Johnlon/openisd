/**
 * A driver whose Mms is not above the air load on its cone has no cone mass left: Mmd stays blank and the driver says why,
 * on the Mms box, in the dialog's problem bar and, once the dialog is closed, in the project's problem bar and list. The
 * chart keeps drawing from the values shown.
 */
import type {Locator, Page} from '@playwright/test';
import {editorTab, expect, openAMobileProject, openAProject, openDriverEditor, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {fillAndCommit} from '../fixtures/numField.js';
import {PROBLEM_RED, problemBar, problemBarText} from '../fixtures/problemBar.js';

type Viewport = 'desktop' | 'phone';

// The project air gives 12.8 g at its density (12.9 g at 1.2041 kg/m³); the unit test pins the exact figure.
const NOTE = /^Mms is 10\.0 g, not more than the air load on a cone of Sd 500 cm² \(12\.\d g\), so there is no cone mass left: check Mms and Sd\.$/;
const STRIP = /^Mms 10\.0 g is not more than its air load \(12\.\d g\)$/;

const field = (page: Page, key: string): Locator => page.locator(`.de-modal .ui-field[data-field-key="${key}"]`);
const box = (page: Page, key: string): Locator => field(page, key).locator('input').first();
const dialogBar = (page: Page): Locator => page.locator('.de-modal .problem-bar');

/** The dialog's strip says the short form; its list, when open, says the whole sentence. */
async function expectDialogNote(page: Page): Promise<void> {
  const list = dialogBar(page).locator('.driver-problem-list');
  if (!await list.isVisible()) {
    await expect(dialogBar(page).locator('.problem-bar-heading')).toHaveText(STRIP);
    await dialogBar(page).getByRole('button', {name: 'Show'}).click();
  }
  await expect(list.locator('li')).toHaveText([NOTE]);
}

async function openEditor(page: Page, viewport: Viewport): Promise<void> {
  if (viewport === 'phone') {
    await page.setViewportSize(PIXEL_9);
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
    await page.locator('.mob-tab', {hasText: 'Driver'}).click();
    await page.getByText('Edit', {exact: true}).click();
  } else {
    await page.setViewportSize({width: 1440, height: 1000});
    await page.goto('/');
    await openAProject(page);
    await openDriverEditor(page);
  }
  await expect(page.locator('.de-modal')).toBeVisible();
  await editorTab(page, 'Parameters');
}

async function showChart(page: Page, viewport: Viewport): Promise<void> {
  if (viewport === 'phone') await page.locator('.mob-tab', {hasText: /^Graph$/}).click();
}

for (const viewport of ['desktop', 'phone'] as const) {
  test.describe(`${viewport} Mms not above the air load`, () => {
    test('typing a small Mms and a large Sd marks the Mms box, names the three figures and leaves Mmd blank', async ({page}) => {
      await openEditor(page, viewport);
      // The sample driver's Mmd is worked out from its Mms, so it is not stated.
      await fillAndCommit(box(page, 'Sd_m2'), '500');
      await fillAndCommit(box(page, 'Mms_kg'), '10');

      await expect(box(page, 'Mmd_kg')).toHaveValue('');
      await expect(box(page, 'Mms_kg')).toHaveValue(/^10(\.0+)?$/);
      await expect(dialogBar(page)).toHaveCount(1);
      await expectDialogNote(page);
      // The strip's own pale problem tint (8% of the problem red over the page), the same for every item since the one-row strip.
      await expect(dialogBar(page)).toHaveCSS('background-color', 'color(srgb 0.941176 0.890667 0.88251)');
      await expect(box(page, 'Mms_kg')).toHaveCSS('outline-color', PROBLEM_RED);

      // A legal Mms clears it again.
      await fillAndCommit(box(page, 'Mms_kg'), '30');
      await expect(dialogBar(page)).toHaveCount(0);
      await expect(box(page, 'Mmd_kg')).not.toHaveValue('');
    });

    test('the note reaches the project problem bar and its list, and the chart still draws', async ({page}) => {
      await openEditor(page, viewport);
      await fillAndCommit(box(page, 'Sd_m2'), '500');
      await fillAndCommit(box(page, 'Mms_kg'), '10');
      await expectDialogNote(page);
      await page.locator('.de-modal .de-footer').getByRole('button', {name: 'OK', exact: true}).click();
      await expect(page.locator('.de-modal')).toBeHidden();

      await showChart(page, viewport);
      await expect(problemBarText(page)).toHaveText(NOTE);
      await expect(page.locator('canvas').first()).toBeVisible();
      await expect(page.locator('.gblocked')).toHaveCount(0);
      await expect(problemBar(page)).toBeVisible();
    });
  });
}
