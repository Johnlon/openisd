import type {Locator, Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {blankDriverProject, driverWithoutVasProject} from '../fixtures/driverProblemProjects.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {fillAndCommit} from '../fixtures/numField.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {PROBLEM_RED} from '../fixtures/problemBar.js';
import {listItemText} from '../fixtures/problemListText.js';

async function openDesktop(page: Page, project: string): Promise<void> {
  await page.goto('/');
  await openAProject(page, project);
  await page.locator('.project-nav li', {hasText: 'Driver'}).click();
}

async function openPhone(page: Page, project: string): Promise<void> {
  await page.setViewportSize(PIXEL_9);
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, project);
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
}

async function showPhoneList(editor: Locator): Promise<void> {
  await expect(editor.getByRole('button', {name: /equivalent volume/})).toBeHidden();
  await editor.getByRole('button', {name: 'Show', exact: true}).click();
}

async function checkDesktopDisagreements(editor: Locator): Promise<void> {
  const strip = editor.locator('.de-inconsistent');
  await expect(strip).toContainText('Saves fine and the charts use the values shown, but some values disagree:');
  await expect(strip).toContainText('Qts');
}

async function checkPhoneDisagreements(editor: Locator): Promise<void> {
  const heading = editor.getByRole('button', {name: /\d+ values? disagrees?/});
  await expect(heading).toHaveAttribute('aria-expanded', 'false');
  await heading.click();
  await expect(editor.locator('.de-dq-list')).toContainText('Qts');
}

const cases = [
  {
    name: 'Desktop', openProject: openDesktop, checkDisagreements: checkDesktopDisagreements,
    borderColor: PROBLEM_RED,
    showList: (editor: Locator) => expect(editor.locator('.driver-problem-list')).toBeVisible(),
  },
  {name: 'Phone', openProject: openPhone, checkDisagreements: checkPhoneDisagreements, showList: showPhoneList, borderColor: 'rgb(176, 42, 42)'},
];

for (const {name, openProject, checkDisagreements, showList, borderColor} of cases) {
  test(`${name} shows disagreeing Q figures beside the existing disagreement heading while Vas stays in the problem list`, async ({page}) => {
    await openProject(page, driverWithoutVasProject('problem-list-disagreeing-figures'));
    await page.getByRole('button', {name: /^(?:✎ )?Edit$/}).click();
    const editor = page.locator('.de-modal');
    await editor.getByRole('button', {name: 'Parameters', exact: true}).click();
    for (const [field, figure] of [['Qts', '0.1'], ['Qes', '0.5'], ['Qms', '3']]) {
      await fillAndCommit(editor.locator(`#de-in-${field}`), figure);
    }

    await checkDisagreements(editor);
    await showList(editor);
    await expect(editor.locator('.driver-problem-list li')).toHaveText([
      listItemText(page, 'equivalent volume (Vas) is not set. Enter one of:\nVas\nCms and Sd\nη0, Qes and Fs'),
    ], {useInnerText: true});
  });

  test(`${name} project problem line reports the entered zero while editing and after OK`, async ({page}) => {
    await openProject(page, blankDriverProject('problem-list-zero-chart-message'));
    await page.getByRole('button', {name: /^(?:✎ )?Edit$/}).click();

    const editor = page.locator('.de-modal');
    await fillAndCommit(editor.locator('#de-in-Fs_hz'), '0');
    await showList(editor);
    const message = 'Fs must be greater than 0';
    const mainLine = page.locator('.problem-bar-text');
    await expect(mainLine).toHaveText(message);
    const rows = editor.locator('.driver-problem-list li');
    await expect(rows).toHaveText([
      message,
      listItemText(page, 'Qes is not set. Enter one of:\nQes\nQts and Qms\nη0, Fs and Vas\nFs, Mms, Re and BL'),
      listItemText(page, 'Qms is not set. Enter one of:\nQms\nQts and Qes\nFs, Mms and Rms'),
      listItemText(page, 'equivalent volume (Vas) is not set. Enter one of:\nVas\nCms and Sd\nη0, Qes and Fs'),
      listItemText(page, 'coil resistance (Re) is not set. Enter one of:\nRe\nUSPL and SPL\nUSPL and calculated reference SPL\nQes, BL, Fs and Mms'),
      listItemText(page, 'cone area (Sd) is not set. Enter one of:\nSd\nDd\nVas and Cms\nVd and Xmax'),
    ], {useInnerText: true});
    const previous = editor.getByRole('button', {name: '‹ Previous'});
    const next = editor.getByRole('button', {name: 'Next ›'});
    await expect(editor.getByRole('status', {name: '1 of 6'})).toBeVisible();
    await expect(rows.first()).toHaveCSS('list-style-type', 'disc');
    const previousBox = await previous.boundingBox();
    const nextBox = await next.boundingBox();
    const firstRow = await rows.first().boundingBox();
    expect(previousBox?.y).toBe(nextBox?.y);
    expect(firstRow?.y).toBeGreaterThanOrEqual((previousBox?.y ?? Infinity) + (previousBox?.height ?? 0));
    await editor.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(mainLine).toContainText('Fs is blank: enter Fs');
    await page.getByRole('button', {name: /^(?:✎ )?Edit$/}).click();
    await fillAndCommit(editor.locator('#de-in-Fs_hz'), '0');
    await editor.getByRole('button', {name: 'OK', exact: true}).click();
    await expect(mainLine).toHaveText(message);
  });

  test(`${name} gives the entered zero a red box border`, async ({page}) => {
    await openProject(page, blankDriverProject('problem-list-zero-border'));
    await page.getByRole('button', {name: /^(?:✎ )?Edit$/}).click();

    const fs = page.locator('#de-in-Fs_hz');
    await fillAndCommit(fs, '0');
    await expect(fs).toHaveValue('0');
    await expect(fs).toHaveCSS('border-top-color', borderColor);
    await expect(fs).toHaveCSS('outline-style', 'solid');
  });

  test(`${name} driver editor lists missing figures and marks the entered zero`, async ({page}) => {
    await openProject(page, driverWithoutVasProject('problem-list-missing-vas'));
    const mainBar = page.locator('.problem-bar');
    await expect(mainBar.getByRole('status', {name: '1 of 1'})).toBeVisible();
    await expect(mainBar.getByRole('button', {name: '‹ Previous'})).toBeVisible();
    await mainBar.getByRole('button', {name: 'Go to', exact: true}).click();

    const editor = page.locator('.de-modal');
    const vas = editor.locator('#de-in-Vas_m3');
    const fs = editor.locator('#de-in-Fs_hz');
    await expect(vas).toBeFocused();
    await expect(vas).toHaveCSS('animation-name', 'problem-box-lit');
    await expect(vas).toHaveValue('');
    await expect(vas).not.toHaveCSS('outline-color', PROBLEM_RED);
    await expect(editor.locator('.problem-bar-heading')).toHaveText('1 problem');
    await expect(editor.locator('.driver-problem-list')).toBeVisible();
    await editor.getByRole('button', {name: 'equivalent volume (Vas) is not set. Enter Vas, or Cms and Sd, or η0, Qes and Fs.', exact: true}).click();
    await expect(vas).toBeFocused();
    await fillAndCommit(fs, '0');
    await expect(fs).toHaveValue('0');
    await expect(fs).toHaveCSS('outline-color', PROBLEM_RED);
    const marker = editor.locator('[data-field-key="Fs_hz"]').getByRole('button', {name: 'Why this value is flagged'});
    await expect(marker).toHaveCount(0);
    await expect(editor.locator('.driver-problem-list li').first()).toContainText(/^Fs must be greater than 0$/);
    await expect(editor.getByRole('status', {name: '1 of 2', exact: true})).toBeVisible();
    await editor.getByRole('button', {name: 'Next ›', exact: true}).click();
    await expect(vas).not.toBeFocused();
    await editor.getByRole('button', {name: 'Go to', exact: true}).click();
    await expect(vas).toBeFocused();
    await editor.getByRole('button', {name: '‹ Previous', exact: true}).click();
    await expect(fs).not.toBeFocused();
    await editor.getByRole('button', {name: 'Go to', exact: true}).click();
    await expect(fs).toBeFocused();
    await editor.getByRole('button', {name: 'OK', exact: true}).click();
    await page.getByRole('button', {name: /^(?:✎ )?Edit$/}).click();
    await expect(fs).toHaveValue('0.00');
    await expect(vas).toHaveValue('');
  });
}
