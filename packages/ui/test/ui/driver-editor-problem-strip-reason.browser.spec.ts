import type {Locator, Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {blankDriverProject, driverWithoutVasProject} from '../fixtures/driverProblemProjects.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {fillAndCommit} from '../fixtures/numField.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';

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

const strip = (page: Page): Locator => page.locator('.de-modal .problem-bar');
const heading = (page: Page): Locator => strip(page).locator('.problem-bar-heading');
const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

async function expectWholeAndClear(page: Page): Promise<void> {
  const text = oneLine(await heading(page).innerText());
  expect(text).not.toMatch(/:$/);
  const box = await heading(page).boundingBox();
  const scroll = await heading(page).evaluate(el => ({wide: el.scrollWidth, shown: el.clientWidth}));
  expect(scroll.wide).toBeLessThanOrEqual(scroll.shown);
  for (const name of ['‹ Previous', 'Next ›']) {
    const button = await strip(page).getByRole('button', {name, exact: true}).boundingBox();
    const apart = (box?.y ?? 0) + (box?.height ?? 0) <= (button?.y ?? 0) + 1 || (button?.y ?? 0) + (button?.height ?? 0) <= (box?.y ?? 0) + 1
      || (box?.x ?? 0) + (box?.width ?? 0) <= (button?.x ?? 0) + 1 || (button?.x ?? 0) + (button?.width ?? 0) <= (box?.x ?? 0) + 1;
    expect(apart).toBe(true);
  }
}

const fsBlank = 'Fs is not set';
const qesBlank = 'Qes is not set';
const blOutOfRange = 'BL 0.05 Tm is below the usual range (0.1–50 Tm)';
const sdOutOfRange = 'Sd 30000 cm² is above the usual range (0.1–3000 cm²)';
const fsZero = 'Fs must be greater than 0';

// The strip's one-line message is the phone's; with the list always open, the desktop heading is the count (tested below).
for (const viewport of ['phone'] as const) {
  test.describe(`${viewport} Driver Editor strip names its reason`, () => {
    test('a brand-new driver: the strip states the current reason and Next changes it', async ({page}) => {
      await openEditor(page, viewport, blankDriverProject('strip-reason-new'));
      await expect(heading(page)).toHaveText(fsBlank, {useInnerText: true});
      await expectWholeAndClear(page);
      await strip(page).getByRole('button', {name: 'Next ›', exact: true}).click();
      await expect(heading(page)).toHaveText(qesBlank, {useInnerText: true});
      await expectWholeAndClear(page);
      await strip(page).getByRole('button', {name: '‹ Previous', exact: true}).click();
      await expect(heading(page)).toHaveText(fsBlank, {useInnerText: true});
    });

    test('Fs typed 0: the strip says only Fs must be greater than 0 and Next shows the following reason', async ({page}) => {
      await openEditor(page, viewport, blankDriverProject('strip-reason-fs-zero'));
      await fillAndCommit(page.locator('#de-in-Fs_hz'), '0');
      await expect(heading(page)).toHaveText(fsZero, {useInnerText: true});
      await expectWholeAndClear(page);
      await strip(page).getByRole('button', {name: 'Next ›', exact: true}).click();
      await expect(heading(page)).toHaveText(qesBlank, {useInnerText: true});
      await expectWholeAndClear(page);
    });

    test('with nothing missing, an entered zero in a figure the charts use keeps the blank-charts heading', async ({page}) => {
      await openEditor(page, viewport, driverWithoutVasProject('strip-reason-check'));
      await fillAndCommit(page.locator('#de-in-Vas_m3'), '30');
      await fillAndCommit(page.locator('#de-in-Fs_hz'), '0');
      await expect(heading(page)).toHaveText(fsZero, {useInnerText: true});
      await expectWholeAndClear(page);
    });

    test('a figure the charts do not use, out of range, gets its own heading', async ({page}) => {
      await openEditor(page, viewport, driverWithoutVasProject('strip-reason-bl'));
      await fillAndCommit(page.locator('#de-in-Vas_m3'), '30');
      await fillAndCommit(page.locator('#de-in-BL_Tm'), '0.05');
      await expect(heading(page)).toHaveText(blOutOfRange, {useInnerText: true});
      await expectWholeAndClear(page);
    });

    test('items that stop the charts come before one that does not, and each has a true heading', async ({page}) => {
      await openEditor(page, viewport, blankDriverProject('strip-reason-bl-first'));
      await fillAndCommit(page.locator('#de-in-BL_Tm'), '0.05');
      await expect(strip(page).getByRole('status', {name: '1 of 7', exact: true})).toBeVisible();
      await expect(heading(page)).toHaveText(fsBlank, {useInnerText: true});
      await strip(page).getByRole('button', {name: '‹ Previous', exact: true}).click();
      await expect(strip(page).getByRole('status', {name: '7 of 7', exact: true})).toBeVisible();
      await expect(heading(page)).toHaveText(blOutOfRange, {useInnerText: true});
      await expectWholeAndClear(page);
    });

    test('a figure the charts use, typed outside its usual range, does not stop the charts and comes after the blank figures', async ({page}) => {
      await openEditor(page, viewport, blankDriverProject('strip-reason-sd-usual'));
      await fillAndCommit(page.locator('#de-in-Sd_m2'), '30000');
      await expect(heading(page)).toHaveText(fsBlank, {useInnerText: true});
      await strip(page).getByRole('button', {name: '‹ Previous', exact: true}).click();
      await expect(heading(page)).toHaveText(sdOutOfRange, {useInnerText: true});
      await expectWholeAndClear(page);
    });
  });
}

/** The height of the one-line-message strip this one replaces, measured on the previous build at 390 × 844 with Fs typed 0. */
const PREVIOUS_STRIP_HEIGHT_PX = 51;

test('390 × 844 phone: the strip is one row, no taller than the one it replaced, with Show and Next beside the message', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, blankDriverProject('strip-phone-one-row'));
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  await page.getByText('Edit', {exact: true}).click();
  await expect(page.locator('.de-modal')).toBeVisible();
  await fillAndCommit(page.locator('#de-in-Fs_hz'), '0');
  await expect(heading(page)).toContainText('Fs must be greater than 0');

  const stripBox = (await strip(page).boundingBox())!;
  expect(stripBox.height).toBeLessThanOrEqual(PREVIOUS_STRIP_HEIGHT_PX);
  const message = (await heading(page).boundingBox())!;
  const lineHeight = await heading(page).evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
  expect(message.height).toBeLessThanOrEqual(2 * lineHeight + 1);
  const middle = (box: {y: number; height: number}): number => box.y + box.height / 2;
  const sharesRow = (a: {y: number; height: number}, b: {y: number; height: number}): boolean => Math.abs(middle(a) - middle(b)) < Math.min(a.height, b.height);
  for (const name of ['Show', '‹ Previous', 'Next ›']) {
    const button = (await strip(page).getByRole('button', {name, exact: true}).boundingBox())!;
    expect(sharesRow(message, button), `${name} is on the message's row`).toBe(true);
    expect(button.x, `${name} is to the right of the message`).toBeGreaterThanOrEqual(message.x + message.width - 1);
  }
  // Touch targets: each control is at least 44 × 44 px, with text as large as the phone's other buttons.
  const controls = [strip(page).getByRole('button', {name: 'Show', exact: true}), strip(page).getByRole('button', {name: '‹ Previous', exact: true}), strip(page).getByRole('button', {name: 'Next ›', exact: true})];
  for (const control of controls) {
    const box = (await control.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(parseFloat(await control.evaluate(el => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
  }
  await strip(page).getByRole('button', {name: 'Show', exact: true}).click();
  await expect(strip(page).locator('.driver-problem-list')).toBeVisible();
});

test('phone: in the expanded list every option sits under its field, lined up, and each item is one block so its bullet is on its first line', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, blankDriverProject('strip-list-options'));
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  await page.getByText('Edit', {exact: true}).click();
  await fillAndCommit(page.locator('#de-in-Fs_hz'), '0');
  await strip(page).getByRole('button', {name: 'Show', exact: true}).click();
  const items = strip(page).locator('.driver-problem-list li');
  expect(await items.count()).toBeGreaterThanOrEqual(3);
  const rows = await items.evaluateAll(els => els.map(li => {
    const button = li.querySelector('button')!;
    const choices = [...li.querySelectorAll('.problem-choice')];
    const lefts = choices.map(choice => choice.getBoundingClientRect().left);
    const notIndented = choices.filter(choice => parseFloat(getComputedStyle(choice).paddingLeft) <= 0).length;
    return {display: getComputedStyle(button).display, misaligned: lefts.filter(left => Math.abs(left - lefts[0]!) >= 1).length + notIndented};
  }));
  expect(rows.map(row => row.display), 'each item is a block, so its bullet sits on its first line').toEqual(rows.map(() => 'block'));
  expect(rows.map(row => row.misaligned), 'every option starts at one left edge, indented under its field').toEqual(rows.map(() => 0));
});

test('desktop 1280 × 914: every problem of the Fs-0 case shows on its own single line, with its ways side by side and no scrolling', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 914});
  await openEditor(page, 'desktop', blankDriverProject('strip-list-horizontal'));
  await fillAndCommit(page.locator('#de-in-Fs_hz'), '0');
  const list = strip(page).locator('.driver-problem-list');
  await expect(list).toBeVisible();
  const items = list.locator('li');
  await expect(items).toHaveCount(6);
  const listBox = (await list.boundingBox())!;
  const lineHeight = await list.evaluate(el => parseFloat(getComputedStyle(el).lineHeight));
  const shape = await items.evaluateAll(els => els.map(li => {
    const rect = li.getBoundingClientRect();
    const choices = [...li.querySelectorAll('.problem-choice')].map(choice => Math.round(choice.getBoundingClientRect().top));
    return {height: rect.height, rows: new Set(choices).size, top: rect.top, bottom: rect.bottom};
  }));
  for (const item of shape) {
    expect(item.height, 'one line tall').toBeLessThanOrEqual(lineHeight * 1.5);
    expect(item.rows, 'its ways share one row').toBeLessThanOrEqual(1);
    expect(item.top, 'visible inside the list').toBeGreaterThanOrEqual(listBox.y - 1);
    expect(item.bottom, 'visible inside the list').toBeLessThanOrEqual(listBox.y + listBox.height + 1);
  }
  expect(await list.evaluate(el => el.scrollHeight - el.clientHeight), 'no scrolling').toBeLessThanOrEqual(0);
});

async function openPhoneEditor(page: Page, path: string): Promise<void> {
  await page.setViewportSize({width: 390, height: 844});
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, path);
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  await page.getByText('Edit', {exact: true}).click();
  await expect(page.locator('.de-modal')).toBeVisible();
}
async function expectWholeAndShort(page: Page, text: string): Promise<void> {
  await expect(heading(page)).toHaveText(text, {useInnerText: true});
  const fit = await heading(page).evaluate(el => ({wide: el.scrollWidth - el.clientWidth, tall: el.scrollHeight - el.clientHeight}));
  expect(fit.wide, 'no sideways overflow').toBeLessThanOrEqual(0);
  expect(fit.tall, 'no line cut off').toBeLessThanOrEqual(1);
  const lines = await heading(page).evaluate(el => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight));
  expect(lines).toBeLessThanOrEqual(2.05);
}

test.describe('390 × 844 phone: the strip says its whole message, short, beside the buttons', () => {
  test('a blank figure: "Fs is not set"', async ({page}) => {
    await openPhoneEditor(page, blankDriverProject('strip-phone-blank'));
    await expect(strip(page)).toBeVisible();
    await expectWholeAndShort(page, 'Fs is not set');
  });

  test('a refused value: "Fs must be greater than 0"', async ({page}) => {
    await openPhoneEditor(page, blankDriverProject('strip-phone-refused'));
    await fillAndCommit(page.locator('#de-in-Fs_hz'), '0');
    await expect(strip(page)).toBeVisible();
    await expectWholeAndShort(page, 'Fs must be greater than 0');
  });

  test('an unusual value: "BL 0.05 Tm is below the usual range (0.1–50 Tm)"', async ({page}) => {
    await openPhoneEditor(page, driverWithoutVasProject('strip-phone-unusual'));
    await fillAndCommit(page.locator('#de-in-Vas_m3'), '30');
    await fillAndCommit(page.locator('#de-in-BL_Tm'), '0.05');
    await expect(strip(page)).toBeVisible();
    await expectWholeAndShort(page, 'BL 0.05 Tm is below the usual range (0.1–50 Tm)');
  });
});

test('desktop: the list is open, its heading is the count and repeats no bullet', async ({page}) => {
  await page.setViewportSize({width: 1280, height: 914});
  await openEditor(page, 'desktop', blankDriverProject('strip-heading-count'));
  await fillAndCommit(page.locator('#de-in-Fs_hz'), '0');
  await expect(heading(page)).toHaveText('6 problems');
  const bullets = await strip(page).locator('.driver-problem-list li').allInnerTexts();
  expect(bullets.map(oneLine)).not.toContain(oneLine(await heading(page).innerText()));
  expect(bullets.map(oneLine).some(text => text.startsWith('Fs must be greater than 0'))).toBe(true);
});

test('phone: opened with Show, the heading is the count; closed, the strip shows the current item', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, blankDriverProject('strip-heading-count-phone'));
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  await page.getByText('Edit', {exact: true}).click();
  await fillAndCommit(page.locator('#de-in-Fs_hz'), '0');
  await expect(heading(page)).toHaveText('Fs must be greater than 0');
  await strip(page).getByRole('button', {name: 'Show', exact: true}).click();
  await expect(heading(page)).toHaveText('6 problems');
  await strip(page).getByRole('button', {name: 'Hide', exact: true}).click();
  await expect(heading(page)).toHaveText('Fs must be greater than 0');
});
