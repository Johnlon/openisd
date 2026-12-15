import type {Locator, Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {blankDriverProject, driverWithoutVasProject} from '../fixtures/driverProblemProjects.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {PROBLEM_RED} from '../fixtures/problemBar.js';
import {fillAndCommit} from '../fixtures/numField.js';
import {listItemText} from '../fixtures/problemListText.js';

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

async function showList(page: Page, viewport: Viewport): Promise<void> {
  if (viewport === 'phone') await dialogBar(page).getByRole('button', {name: 'Show', exact: true}).click();
  await expect(dialogBar(page).locator('.driver-problem-list')).toBeVisible();
}

const field = (page: Page, key: string): Locator => page.locator(`.de-modal .ui-field[data-field-key="${key}"]`);
const box = (page: Page, key: string): Locator => field(page, key).locator('input').first();
const dialogBar = (page: Page): Locator => page.locator('.de-modal .problem-bar');
const rows = (page: Page): Locator => dialogBar(page).locator('.driver-problem-list li');
/** The entry's accessible name: the whole sentence on one line. */
const vasLine = 'equivalent volume (Vas) is not set. Enter Vas, or Cms and Sd, or η0, Qes and Fs.';
/** The entry as the expanded list shows it: what is wrong, then each way to put it right on its own line. */
const vasList = 'equivalent volume (Vas) is not set. Enter one of:\nVas\nCms and Sd\nη0, Qes and Fs';
/** The same problem in a one-line place. */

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
  test.describe(`${viewport} Driver Editor problem list`, () => {
    test('blank Vas has one pale pink list entry and a plain box, with its field name in bold', async ({page}) => {
      await openEditor(page, viewport, driverWithoutVasProject('driver-without-vas'));
      await expect(dialogBar(page)).toHaveCount(1);
      await expect(dialogBar(page)).not.toHaveCSS('background-color', PROBLEM_RED);
      await expect(dialogBar(page)).not.toContainText(/and \d+ more/);
      await expect(dialogBar(page)).toContainText('equivalent volume (Vas) is not set');
      await expect(page.locator('.de-modal .de-incomplete')).toHaveCount(0);
      await showList(page, viewport);
      await expect(rows(page)).toHaveCount(1);
      await expect(rows(page).first()).toHaveText(listItemText(page, vasList), {useInnerText: true});
      await expect(dialogBar(page).getByRole('status', {name: '1 of 1'})).toBeVisible();

      for (const key of ['Vas_m3', 'Mms_kg', 'Cms_m_per_N', 'Rms_kg_per_s', 'BL_Tm', 'Fs_hz', 'Qes', 'Qms', 'Re_ohm', 'Sd_m2']) {
        await expectPlainBox(page, key);
      }
      await expect(rows(page).first().locator('strong')).toHaveText('equivalent volume (Vas)');
      for (const key of ['Vas_m3', 'Mms_kg', 'Cms_m_per_N', 'Rms_kg_per_s', 'BL_Tm', 'no', 'USPL_dB', 'SPL_dB']) {
        await expect(field(page, key)).not.toHaveAttribute('style', /background-color/);
      }
      await expect(page.locator('.de-modal [data-problem="error"]')).toHaveCount(0);
    });

    test('the list entry focuses Vas, and a legal value clears the list and fills in the calculated figures', async ({page}) => {
      await openEditor(page, viewport, driverWithoutVasProject('driver-without-vas'));
      await showList(page, viewport);
      await dialogBar(page).getByRole('button', {name: vasLine}).click();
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

    test('a blank figure the charts need comes before an entered zero in a figure they do not use, and Go to opens the problem selected with Previous and Next', async ({page}) => {
      await openEditor(page, viewport, driverWithoutVasProject('driver-without-vas-mms-zero', {mmsZero: true}));
      await showList(page, viewport);
      await expect(rows(page)).toHaveCount(2);
      await expect(rows(page).first()).toHaveText(listItemText(page, vasList), {useInnerText: true});
      await expect(rows(page).last()).toHaveText(/^Mms must be greater than 0$/);
      await expect(dialogBar(page).getByRole('status', {name: '1 of 2'})).toBeVisible();
      await expectRedBox(page, 'Mms_kg');
      await expectPlainBox(page, 'Vas_m3');
      await expectPlainBox(page, 'Cms_m_per_N');

      await dialogBar(page).getByRole('button', {name: 'Go to', exact: true}).click();
      await expect(box(page, 'Vas_m3')).toBeFocused();
      await dialogBar(page).getByRole('button', {name: 'Next ›'}).click();
      await expect(dialogBar(page).getByRole('status', {name: '2 of 2'})).toBeVisible();
      await expect(box(page, 'Mms_kg')).not.toBeFocused();
      await dialogBar(page).getByRole('button', {name: 'Go to', exact: true}).click();
      await expect(box(page, 'Mms_kg')).toBeFocused();
      await dialogBar(page).getByRole('button', {name: '‹ Previous'}).click();
      await dialogBar(page).getByRole('button', {name: 'Go to', exact: true}).click();
      await expect(box(page, 'Vas_m3')).toBeFocused();
      await dialogBar(page).getByRole('button', {name: '‹ Previous'}).click();
      await dialogBar(page).getByRole('button', {name: 'Go to', exact: true}).click();
      await expect(box(page, 'Mms_kg')).toBeFocused();
    });
  });
}

const chartBlankShortFs = 'Fs is blank: enter Fs or one of 5 other sets';
const chartBlankPrompts = {
  Fs: 'Fs is blank. Enter one of:\nFs\nMms and Cms\nEBP and Qes\nη0, Qes and Vas\nRme, Qes and Mms\nQes, BL, Mms and Re',
  Qes: 'Qes is blank. Enter one of:\nQes\nQts and Qms\nη0, Fs and Vas\nFs, Mms, Re and BL',
  Qms: 'Qms is blank. Enter one of:\nQms\nQts and Qes\nFs, Mms and Rms',
  Vas: 'Vas is blank. Enter one of:\nVas\nCms and Sd\nη0, Qes and Fs',
  Re: 'Re is blank. Enter one of:\nRe\nUSPL and SPL\nUSPL and calculated reference SPL\nQes, BL, Fs and Mms',
  Sd: 'Sd is blank. Enter one of:\nSd\nDd\nVas and Cms\nVd and Xmax',
};

async function openRouteProject(page: Page, viewport: Viewport, path: string): Promise<void> {
  if (viewport === 'phone') {
    await page.setViewportSize({width: 390, height: 844});
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page, path);
  } else {
    await page.setViewportSize({width: 1280, height: 720});
    await page.goto('/');
    await openAProject(page, path);
  }
}

async function openFoldedList(page: Page): Promise<void> {
  const show = dialogBar(page).getByRole('button', {name: 'Show', exact: true});
  if (await show.isVisible()) await show.click();
}

for (const viewport of ['desktop', 'phone'] as const) {
  test(`${viewport}: missing driver figures list each route and Go to Vas outlines its inputs`, async ({page}) => {
    await openRouteProject(page, viewport, blankDriverProject(`blank-route-guidance-${viewport}`));

    const main = page.locator(viewport === 'phone' ? '.mobile-root' : '.original-root');
    await expect.soft(main.locator('.problem-bar-text')).toHaveText(chartBlankShortFs);
    await main.getByRole('button', {name: 'All 6 problems', exact: true}).click();
    const list = page.getByRole('dialog', {name: 'Project problems'});
    const messages = list.locator('.problem-list-message');
    await expect.soft(messages).toHaveText(Object.values(chartBlankPrompts), {useInnerText: true});
    const vasMessage = messages.filter({hasText: /^Vas is blank/});
    const blue = 'rgb(26, 115, 232)';
    const green = 'rgb(24, 128, 56)';
    const purple = 'rgb(161, 66, 244)';
    await expect.soft(vasMessage.getByText('Cms and Sd', {exact: true})).toHaveCSS('color', blue);
    await expect.soft(vasMessage.getByText('η0, Qes and Fs', {exact: true})).toHaveCSS('color', green);
    await expect.soft(messages.first().getByText('Qes, BL, Mms and Re', {exact: true})).toHaveCSS('color', purple);

    await list.getByRole('button', {name: 'Go to Vas', exact: true}).click();
    await expect(list).toHaveCount(0);
    await expect(box(page, 'Vas_m3')).toBeFocused();
    const pink = dialogBar(page).locator('.driver-problem-list');
    await expect.soft(pink).toBeVisible();
    const vasItem = pink.getByRole('button', {name: /^equivalent volume/, includeHidden: true});
    await expect.soft(vasItem).toHaveText(listItemText(page, vasList), {useInnerText: true});
    for (const [key, color] of [['Cms_m_per_N', blue], ['Sd_m2', blue], ['no', green], ['Qes', green], ['Fs_hz', green]]) {
      await expect.soft(box(page, key), key).toHaveCSS('outline', `${color} solid 2px`);
      await expect(box(page, key)).toHaveCSS('background-color', 'rgb(255, 255, 255)');
    }

    // Selecting Sd clears the Vas outlines and applies all three colours to Sd's inputs.
    await openFoldedList(page);
    await pink.getByRole('button', {name: /^cone area/}).click();
    await expect(box(page, 'Sd_m2')).toBeFocused();
    await expect.soft(box(page, 'Dd_m')).toHaveCSS('outline', `${blue} solid 2px`);
    await expect.soft(box(page, 'Cms_m_per_N')).toHaveCSS('outline', `${green} solid 2px`);
    await expect.soft(box(page, 'Vd_m3')).toHaveCSS('outline', `${purple} solid 2px`);
    await expect(box(page, 'Qes')).not.toHaveCSS('outline-color', green);
  });
}
