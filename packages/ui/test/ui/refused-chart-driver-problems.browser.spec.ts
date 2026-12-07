/**
 * A chart that cannot be drawn because the driver has no figures lists each problem on its own line in the grey area:
 * the figure's name in bold, then each way to put it right on its own aligned line. Each line goes to its box. A long
 * list shows the first lines and "and N more". The bottom bar's one line is the short form.
 */
import {expect, openAMobileProject, openAProject, openDriverEditor, test} from '../fixtures.js';
import {owdrText} from '../fixtures/seedMyDrivers.js';
import type {Page} from '@playwright/test';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {COMPLETE_DRIVER_PROJECT_OWPR, ensureSampleProject} from '../fixtures/sampleProject.js';

ensureSampleProject();

async function swapInBlankDriver(page: Page, phone: boolean): Promise<void> {
  await page.setViewportSize(phone ? PIXEL_9 : {width: 800, height: 600});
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

for (const phone of [false, true]) {
  test(`${phone ? 'Phone' : 'Desktop'} chart area lists each driver problem as an aligned list and goes to its box`, async ({page}) => {
    await swapInBlankDriver(page, phone);
    const area = page.locator('.gblocked').first();
    await expect(area).toBeVisible();
    const lines = area.locator('button.refused-row:not(.refused-more)');
    await expect(lines).toHaveCount(1);
    await expect(lines.first().locator('strong')).toHaveText('Fs');
    await expect(lines.first().locator('.problem-choice')).toHaveText(
      ['Fs', 'Mms and Cms', 'EBP and Qes', 'η0, Qes and Vas', 'Rme, Qes and Mms', 'Qes, BL, Mms and Re'], {useInnerText: true});
    await expect(area.getByRole('button', {name: /and \d+ more/})).toBeVisible();
    // One column: every line starts at the same left edge, and the choices line up under each other.
    const lefts = await lines.evaluateAll(buttons => buttons.map(button => Math.round(button.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
    // The choices line up under each other: one column on the phone, two aligned columns on the desktop.
    const choiceLefts = await lines.first().locator('.problem-choice').evaluateAll(items => items.map(item => Math.round(item.getBoundingClientRect().left)));
    expect(new Set(choiceLefts).size).toBe(phone ? 1 : 2);
    // At 800 x 600 nothing is cut or scrolled; the phone's chart area is short, so it scrolls.
    const room = await area.evaluate(el => ({content: el.scrollHeight, shown: el.clientHeight}));
    expect(phone ? 0 : room.content - room.shown).toBeLessThanOrEqual(0);
    // The bottom bar names the current problem in one short line.
    await expect(page.locator('.problem-bar .problem-bar-text')).toHaveText('Fs is blank: enter Fs or one of 5 other sets');
    await lines.first().click();
    await expect(page.locator('.de-modal #de-in-Fs_hz')).toBeFocused();
  });
}
