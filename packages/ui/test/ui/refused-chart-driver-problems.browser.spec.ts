/**
 * A chart blocked by a blank driver explains why it is empty, lists every missing figure with readable repair
 * instructions and opens the field from its row. The bottom bar keeps its own short message.
 */
import {expect, openAMobileProject, openAProject, openDriverEditor, test} from '../fixtures.js';
import {owdrText} from '../fixtures/seedMyDrivers.js';
import type {Locator, Page} from '@playwright/test';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {clearWithKeyboard} from '../fixtures/numField.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {COMPLETE_DRIVER_PROJECT_OWPR, ensureSampleProject} from '../fixtures/sampleProject.js';

ensureSampleProject();

async function openDriverForEditing(page: Page, phone: boolean, viewport: {width: number; height: number}): Promise<void> {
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
}

async function swapInBlankDriver(page: Page, phone: boolean, viewport: {width: number; height: number}): Promise<void> {
  await openDriverForEditing(page, phone, viewport);
  await page.locator('.de-modal input[type=file]').setInputFiles({
    name: 'blank.owdr', mimeType: 'application/x-openisd-driver',
    buffer: Buffer.from(owdrText({brand: 'Blank', model: 'Driver', specs: {}}, '00000000-0000-4000-8000-0000000000b1')),
  });
  await showBlockedChart(page, phone);
}

async function showBlockedChart(page: Page, phone: boolean): Promise<void> {
  await page.locator('.de-footer button.pri', {hasText: 'OK'}).click();
  await page.locator('.de-body').waitFor({state: 'hidden'});
  if (phone) await page.locator('.mob-tab', {hasText: 'Graph'}).click();
}

const viewports = [
  {name: 'Desktop', phone: false, viewport: {width: 1880, height: 1000}},
  {name: 'Compact desktop', phone: false, viewport: {width: 800, height: 600}},
  {name: 'Phone', phone: true, viewport: PIXEL_9},
];

const routesByField = {
  Fs: ['Mms & Cms', 'EBP & Qes', 'η0, Qes & Vas', 'Rme, Qes & Mms', 'Qes, BL, Mms & Re'],
  Qes: ['Qts & Qms', 'η0, Fs & Vas', 'Fs, Mms, Re & BL'],
  Qms: ['Qts & Qes', 'Fs, Mms & Rms'],
  Vas: ['Cms & Sd', 'η0, Qes & Fs'],
  Re: ['USPL & SPL', 'USPL & calculated reference SPL', 'Qes, BL, Fs & Mms'],
  Sd: ['Dd', 'Vas & Cms', 'Vd & Xmax'],
};

async function expectActionBesideProblem(problem: Locator, action: Locator) {
  const title = (await problem.boundingBox())!;
  const button = (await action.boundingBox())!;
  expect(button.x).toBeGreaterThanOrEqual(title.x + title.width);
  expect(button.y).toBeLessThan(title.y + title.height);
  expect(button.y + button.height).toBeGreaterThan(title.y);
}

for (const {name, phone, viewport} of viewports) {
  test(name + ' chart shows all problem names and lets the user independently open details', async ({page}) => {
    await swapInBlankDriver(page, phone, viewport);
    const area = page.locator('.gblocked').first();
    await expect(area).toBeVisible();
    await expect(area.locator('.refused-head')).toHaveText('6 missing driver values');
    const summaries = area.locator('details > summary');
    await expect(summaries).toHaveCount(6);
    for (const field of Object.keys(routesByField)) {
      await expect(summaries.filter({hasText: field + ' is missing'})).toBeVisible();
    }
    await expect(area.locator('details[open]')).toHaveCount(0);
    await expect(area.getByRole('button', {name: /^Enter /})).toHaveCount(0);

    const resonance = summaries.filter({hasText: 'Fs is missing'});
    await resonance.focus();
    await expect(resonance).toBeFocused();
    await resonance.press('Enter');
    const enterFs = area.getByRole('button', {name: 'Enter Fs', exact: true});
    await resonance.press('Tab');
    await expect(enterFs).toBeFocused();
    await expectActionBesideProblem(resonance, enterFs);

    const electrical = summaries.filter({hasText: 'Qes is missing'});
    await electrical.press('Space');
    await expect(enterFs).toBeVisible();
    await expect(area.getByRole('button', {name: 'Enter Qes', exact: true})).toBeVisible();
    await expect(area.locator('details[open]')).toHaveCount(2);

    for (const [field, routes] of Object.entries(routesByField).slice(0, 2)) {
      const row = area.locator('details[open]').filter({has: page.locator('summary').filter({hasText: field + ' is missing'})});
      await expect(row.getByRole('listitem')).toHaveText(routes);
    }
    await resonance.press('Enter');
    await expect(enterFs).toHaveCount(0);
    await expect(area.getByRole('button', {name: 'Enter Qes', exact: true})).toBeVisible();
    await electrical.press('Space');

    for (const [field, routes] of Object.entries(routesByField).slice(2)) {
      const summary = summaries.filter({hasText: field + ' is missing'});
      await summary.click();
      const row = area.locator('details[open]').filter({has: page.locator('summary').filter({hasText: field + ' is missing'})});
      await expect(row.getByRole('listitem')).toHaveText(routes);
      await summary.click();
    }
    await expect(area.locator('details[open]')).toHaveCount(0);
    const lefts = await summaries.evaluateAll(rows => rows.map(row => Math.round(row.getBoundingClientRect().left)));
    expect(new Set(lefts).size).toBe(1);
    const overflow = await area.evaluate(el => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await expect(page.locator('.problem-bar .problem-bar-text')).toHaveText('Fs is blank: enter Fs or one of 5 other sets');

    await summaries.filter({hasText: 'Sd is missing'}).click();
    const coneArea = area.getByRole('button', {name: 'Enter Sd', exact: true});
    await coneArea.evaluate(button => button.scrollIntoView({block: 'center', inline: 'nearest'}));
    const geometry = await coneArea.evaluate(button => {
      const chart = button.closest('.gblocked');
      const bounds = button.getBoundingClientRect();
      const chartBounds = chart?.getBoundingClientRect();
      return {buttonTop: bounds.top, buttonBottom: bounds.bottom,
        chartTop: chartBounds?.top, chartBottom: chartBounds?.bottom, scrollTop: chart?.scrollTop};
    });
    await expect(coneArea, JSON.stringify(geometry)).toBeInViewport({ratio: 1, timeout: 3000});
    await coneArea.click();
    await expect(page.locator('.de-modal #de-in-Sd_m2')).toBeFocused();
  });

  test(name + ' chart keeps the only problem action and calculation options visible', async ({page}) => {
    await openDriverForEditing(page, phone, viewport);
    const fs = page.locator('.de-modal #de-in-Fs_hz');
    await page.getByLabel('Auto calculate unknowns').uncheck();
    await clearWithKeyboard(fs);
    await fs.blur();
    // With calculation off, the driver retains its existing calculated mechanical figures.
    // Recalculate the fixture to remove those figures and leave only Fs missing from the chart.
    await page.getByLabel('Auto calculate unknowns').check();
    await expect(fs).toHaveValue('');
    await showBlockedChart(page, phone);

    const area = page.locator('.gblocked').first();
    await expect(area.locator('details')).toHaveCount(0);
    await expect(area.getByText('Fs is missing', {exact: true})).toBeVisible();
    for (const route of routesByField.Fs) await expect(area.getByText(route, {exact: true})).toBeVisible();
    const enterFs = area.getByRole('button', {name: 'Enter Fs', exact: true});
    await expectActionBesideProblem(area.locator('.refused-row'), enterFs);
    await enterFs.click();
    await expect(fs).toBeFocused();
  });
}
