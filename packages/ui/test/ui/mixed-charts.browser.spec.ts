/**
 * Each chart panel decides for itself: with several charts stacked, the ones that can be drawn draw, and one
 * that has no curve says why in its own area. A driver with neither Xmax nor Pe has no limit for Maximum SPL,
 * so that chart lists one plain row (a caution, amber, not in the red bottom bar) while SPL and Impedance draw.
 */
import {writeFileSync} from 'node:fs';
import type {Locator, Page, TestInfo} from '@playwright/test';
import {expect, openAProject, test} from '../fixtures.js';
import {readSampleProject} from '../fixtures/sampleProject.js';

/** The sample project with its driver's Xmax and Pe not entered. */
function noLimitsProject(testInfo: TestInfo): string {
  const text = readSampleProject().toString('utf8')
    .replace(/"Xmax_m": \{[^}]*\}/, '"Xmax_m": {"state": "N"}')
    .replace(/"Pe_W": \{[^}]*\}/, '"Pe_W": {"state": "N"}');
  const path = testInfo.outputPath('no-limits.owpr');
  writeFileSync(path, text);
  return path;
}

async function tick(page: Page, name: string): Promise<void> {
  await page.locator('.chart-item').filter({hasText: name}).first().locator('input[type=checkbox]').check();
}

const panel = (page: Page, title: string): Locator => page.locator('.chart-cell').filter({hasText: title});

test('a chart with no limit says so in its own area while the others draw', async ({page}, testInfo) => {
  await page.goto('/');
  await openAProject(page, noLimitsProject(testInfo));
  await page.locator('.chart-select').click();
  await tick(page, 'Maximum SPL');
  await tick(page, 'Impedance');
  await page.locator('.chart-select').click();
  await expect(page.locator('.chart-item').first()).toBeHidden();
  await expect(page.locator('.chart-cell')).toHaveCount(3);

  const max = panel(page, 'Maximum SPL');
  const sentence = 'Maximum SPL has no limit yet. Enter a power rating (Pe) or an excursion limit (Xmax) in Driver > Edit.';
  const blocked = max.locator('.gblocked');
  const row = blocked.locator('.refused-row');
  await expect(row).toHaveText(sentence);
  await expect(blocked.locator('details')).toHaveCount(0);
  await expect(max.locator('.gblocked')).toContainText('Can’t draw this chart');
  await expect(max.locator('.gblocked button')).toHaveCount(1);
  await expect(row.locator('.refused-mark')).toHaveCSS('background-color', 'rgb(184, 121, 15)');
  // Plain words only, and not an error: nothing in the red bar.
  await expect(max).not.toContainText(/maxspl|Pe_W|Xmax_m/);
  await expect(page.locator('.problem-bar')).toHaveCount(0);

  // The other two charts draw and have no list.
  for (const title of ['SPL response', 'Impedance']) {
    await expect(panel(page, title).locator('.gblocked')).toHaveCount(0);
    await expect(panel(page, title).locator('canvas')).toBeVisible();
  }

  // The row opens the driver editor.
  await blocked.getByRole('button', {name: 'Open driver editor', exact: true}).click();
  await expect(page.locator('.de-modal')).toBeVisible();
});
