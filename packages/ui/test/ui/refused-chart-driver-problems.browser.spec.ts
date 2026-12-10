/**
 * A chart blocked by a blank driver explains why it is empty, lists every missing figure with readable repair
 * instructions and opens the field from its row. The bottom bar keeps its own short message.
 */
import {expect, openAMobileProject, openAProject, openDriverEditor, test} from '../fixtures.js';
import {owdrText} from '../fixtures/seedMyDrivers.js';
import type {Page} from '@playwright/test';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {COMPLETE_DRIVER_PROJECT_OWPR, ensureSampleProject} from '../fixtures/sampleProject.js';

ensureSampleProject();

async function swapInBlankDriver(page: Page, phone: boolean, viewport: {width: number; height: number}): Promise<void> {
  await page.setViewportSize(viewport);
  if (phone) await forceMobileSkin(page);
  await page.goto('/');
  if (phone) {
    await openAMobileProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
    await page.locator('.mob-tab', {hasText: 'Driver'}).click();
    await page.getByText('Edit', {exact: true}).click();
  } else {
    await openAProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
    await openDriverEditor(page);
  }
  await page.locator('.de-modal input[type=file]').setInputFiles({
    name: 'blank.owdr', mimeType: 'application/x-openisd-driver',
    buffer: Buffer.from(owdrText({brand: 'Blank', model: 'Driver', specs: {}}, '00000000-0000-4000-8000-0000000000b1')),
  });
  await page.locator('.de-footer button.pri', {hasText: 'OK'}).click();
  await page.locator('.de-body').waitFor({state: 'hidden'});
  if (phone) await page.locator('.mob-tab', {hasText: 'Graph'}).click();
}

const viewports = [
  {name: 'Desktop', phone: false, viewport: {width: 1880, height: 1000}},
  {name: 'Compact desktop', phone: false, viewport: {width: 800, height: 600}},
  {name: 'Phone', phone: true, viewport: PIXEL_9},
];

for (const {name, phone, viewport} of viewports) {
  test(`${name} chart explains every missing driver figure and opens the selected field`, async ({page}) => {
    await swapInBlankDriver(page, phone, viewport);
    const area = page.locator('.gblocked').first();
    await expect(area).toBeVisible();
    await expect(area.locator('.refused-head')).toHaveText('6 missing driver values');
    await expect(area.locator('.refused-intro')).toHaveText('Select a field to enter a value.');
    const lines = area.locator('button.refused-row');
    await expect(lines).toHaveCount(6);
    await expect(area.getByRole('button', {name: /and \d+ more/})).toHaveCount(0);
    const routesByField = {
      Fs: ['Mms & Cms', 'EBP & Qes', 'η0, Qes & Vas', 'Rme, Qes & Mms', 'Qes, BL, Mms & Re'],
      Qes: ['Qts & Qms', 'η0, Fs & Vas', 'Fs, Mms, Re & BL'],
      Qms: ['Qts & Qes', 'Fs, Mms & Rms'],
      Vas: ['Cms & Sd', 'η0, Qes & Fs'],
      Re: ['USPL & SPL', 'USPL & calculated reference SPL', 'Qes, BL, Fs & Mms'],
      Sd: ['Dd', 'Vas & Cms', 'Vd & Xmax'],
    };
    for (const [field, routes] of Object.entries(routesByField)) {
      const line = lines.filter({has: page.getByText('Enter ' + field + ' or enter values it can be calculated from', {exact: true})});
      await expect(line).toHaveCount(1);
      await expect(line.locator('[role=listitem]')).toHaveText(routes);
    }
    const lefts = await lines.evaluateAll(buttons => buttons.map(button => Math.round(button.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
    // Phone charts may scroll vertically to reach every reason. Neither skin needs horizontal scrolling.
    const overflow = await area.evaluate(el => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.locator('.problem-bar .problem-bar-text')).toHaveText('Fs is blank: enter Fs or one of 5 other sets');
    const coneArea = lines.filter({hasText: 'Enter Sd or enter values it can be calculated from'});
    await coneArea.scrollIntoViewIfNeeded();
    await expect(coneArea).toBeInViewport({ratio: 1});
    await coneArea.click();
    await expect(page.locator('.de-modal #de-in-Sd_m2')).toBeFocused();
  });
}
