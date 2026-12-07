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

const lead = 'Saves fine, but the charts stay blank: ';
const fsBlank = 'resonance (Fs) is not set: enter Fs or one of 5 other sets';
const qesBlank = 'Qes is not set: enter Qes or one of 3 other sets';
const fsZero = 'Fs is 0 Hz. It must be greater than 0. Change it to a number above 0.';

for (const viewport of ['desktop', 'phone'] as const) {
  test.describe(`${viewport} Driver Editor strip names its reason`, () => {
    test('a brand-new driver: the strip states the current reason and Next changes it', async ({page}) => {
      await openEditor(page, viewport, blankDriverProject('strip-reason-new'));
      await expect(heading(page)).toHaveText(lead + fsBlank, {useInnerText: true});
      await expectWholeAndClear(page);
      await strip(page).getByRole('button', {name: 'Next ›', exact: true}).click();
      await expect(heading(page)).toHaveText(lead + qesBlank, {useInnerText: true});
      await expectWholeAndClear(page);
      await strip(page).getByRole('button', {name: '‹ Previous', exact: true}).click();
      await expect(heading(page)).toHaveText(lead + fsBlank, {useInnerText: true});
    });

    test('Fs typed 0: the strip says Fs is 0 Hz and Next shows the following reason', async ({page}) => {
      await openEditor(page, viewport, blankDriverProject('strip-reason-fs-zero'));
      await fillAndCommit(page.locator('#de-in-Fs_hz'), '0');
      await expect(heading(page)).toHaveText(lead + fsZero, {useInnerText: true});
      await expectWholeAndClear(page);
      await strip(page).getByRole('button', {name: 'Next ›', exact: true}).click();
      await expect(heading(page)).toHaveText(lead + qesBlank, {useInnerText: true});
      await expectWholeAndClear(page);
    });

    test('with nothing missing, an entered zero in a figure the charts use keeps the blank-charts heading', async ({page}) => {
      await openEditor(page, viewport, driverWithoutVasProject('strip-reason-check'));
      await fillAndCommit(page.locator('#de-in-Vas_m3'), '30');
      await fillAndCommit(page.locator('#de-in-Fs_hz'), '0');
      await expect(heading(page)).toHaveText(lead + fsZero, {useInnerText: true});
      await expectWholeAndClear(page);
    });

    test('a figure the charts do not use, out of range, gets its own heading', async ({page}) => {
      await openEditor(page, viewport, driverWithoutVasProject('strip-reason-bl'));
      await fillAndCommit(page.locator('#de-in-Vas_m3'), '30');
      await fillAndCommit(page.locator('#de-in-BL_Tm'), '0.05');
      const text = oneLine(await heading(page).innerText());
      expect(text).toMatch(/^Check this value: .*BL/);
      expect(text).not.toContain('charts stay blank');
      await expectWholeAndClear(page);
    });

    test('items that stop the charts come before one that does not, and each has a true heading', async ({page}) => {
      await openEditor(page, viewport, blankDriverProject('strip-reason-bl-first'));
      await fillAndCommit(page.locator('#de-in-BL_Tm'), '0.05');
      await expect(strip(page).getByRole('button', {name: '1 of 7', exact: true})).toBeVisible();
      await expect(heading(page)).toHaveText(lead + fsBlank, {useInnerText: true});
      await strip(page).getByRole('button', {name: '‹ Previous', exact: true}).click();
      await expect(strip(page).getByRole('button', {name: '7 of 7', exact: true})).toBeVisible();
      const text = oneLine(await heading(page).innerText());
      expect(text).toMatch(/^Check this value: .*BL/);
      expect(text).not.toContain('charts stay blank');
      await expectWholeAndClear(page);
    });
  });
}
