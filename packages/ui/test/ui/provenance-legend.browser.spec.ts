import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import type {Locator} from '@playwright/test';
import {ChartInputs} from '@openisd/design/fields';

/**
 * Every screen that shows entered (green), calculated (blue) and not-entered (black) values has
 * the legend for them as one thin row at its bottom, ending with the red dot's "Used by charts".
 */

/** The What-if panel has no box with the red dot, so its legend leaves the "Used by charts" entry out. */
async function expectOneThinRow(legend: Locator, withChartKey = true): Promise<void> {
  await expect(legend).toBeVisible();
  await expect(legend.getByText('Entered', {exact: true})).toBeVisible();
  await expect(legend.getByText('Calculated', {exact: true})).toBeVisible();
  await expect(legend.getByText('Not entered', {exact: true})).toBeVisible();
  if (withChartKey) {
    await expect(legend.getByText(ChartInputs.KEY_TEXT, {exact: true})).toBeVisible();
    await expect(legend.locator('.prov-legend-item .chart-key-dot')).toHaveCSS('background-color', ChartInputs.DOT_COLOUR_RGB);
  } else {
    await expect(legend.getByText(ChartInputs.KEY_TEXT, {exact: true})).toBeHidden();
  }
  await expect(legend.locator('.prov-legend-item:visible')).toHaveCount(withChartKey ? 4 : 3);
  const items = await Promise.all((await legend.locator('.prov-legend-item:visible').all()).map(i => i.boundingBox()));
  for (const b of items) expect(b!.y).toBeCloseTo(items[0]!.y, 0);
  expect((await legend.boundingBox())!.height).toBeLessThan(30);
}

test('the desktop project screen has the legend as one thin row at its bottom', async ({page}) => {
  await page.goto('/');
  await openAProject(page);
  const legend = page.locator('.original-root > .prov-legend');
  await expectOneThinRow(legend);
  const bottom = (await legend.boundingBox())!;
  const main = (await page.locator('.original-root > .main').boundingBox())!;
  expect(bottom.y).toBeGreaterThanOrEqual(main.y + main.height - 1);
});

test('the What-if panel has the legend as one thin row at its bottom', async ({page}) => {
  await page.goto('/');
  await openAProject(page);
  await page.locator('.project-nav li', {hasText: 'Driver'}).click();
  await page.locator('.edit-btn', {hasText: 'What-if'}).click();
  await expect(page.locator('.what-if-panel')).toBeVisible();
  await expectOneThinRow(page.locator('.what-if-panel .prov-legend'), false);
});

test('the phone Box and Signal pages have the key strip directly under the header, in Entered, Calculated, Not Available', async ({page}) => {
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
  for (const tab of ['Box', 'Signal']) {
    await page.locator('.mob-tab', {hasText: tab}).click();
    const strip = page.locator('.mob-key-strip');
    await expect(strip).toHaveText(/Entered\W*Calculated\W*Not Available/);
    const s = (await strip.boundingBox())!;
    const header = (await page.locator('.mob-topbar').boundingBox())!;
    expect(Math.abs(s.y - (header.y + header.height))).toBeLessThanOrEqual(1);
    expect(s.height).toBeCloseTo(24, 0);
  }
});
