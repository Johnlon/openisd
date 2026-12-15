/**
 * A vent whose tuning the geometry cannot reach: the length is blank and the charts cannot be drawn
 * (bugs/BUG_20261016_abc-rear-vent-cleared-tuning-blanks-length.md).
 * The reason is said once, in the bottom bar, which shows on every tab: on the phone the chart and the fields are
 * on different tabs, and the bar is on both (QO955.c3, as redrawn by problem display v2: one problem is one
 * sentence in the bar and a red outline on its box; the chart that cannot be drawn is grey and empty).
 * Covered: the ABC rear port, the ABC front port and the vented box, desktop and phone.
 *
 * Set SHOT_DIR and SHOT_NAME to save a screenshot of the bar.
 */
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin, mobileFieldRow} from '../fixtures/mobileSkin.js';
import {fillAndCommit, PageOps, setNumField} from '../fixtures/numField.js';
import type {Locator, Page} from '@playwright/test';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {goToBarProblem, problemBar, problemBarText, PROBLEM_RED} from '../fixtures/problemBar.js';

const UNREACHABLE = /can't reach that tuning/;
const shotDir = process.env['SHOT_DIR'];
const shotName = process.env['SHOT_NAME'] ?? 'shot';

/** Saves a screenshot when SHOT_DIR is set. */
async function saveShot(page: Page, skin: string): Promise<void> {
  if (shotDir !== undefined) await page.screenshot({path: `${shotDir}/${skin}-${shotName}.png`});
}

/** The chart that cannot be drawn lists the reason in its own area, and the bar on the chart's page gives it too. */
async function checkChartShowsReason(page: Page, skin: string): Promise<void> {
  const refused = page.locator('.gblocked').first();
  await expect(refused).toBeVisible();
  await expect(refused.getByText(UNREACHABLE)).toBeVisible();
  await expect(refused.locator('details')).toHaveCount(0);
  await expect(refused.getByRole('button', {name: 'Show field', exact: true})).toBeVisible();
  await expect(problemBar(page)).toBeInViewport({ratio: 1});
  await goToBarSentence(page);
  if (shotDir !== undefined) await page.screenshot({path: `${shotDir}/${skin}-${shotName}-chart.png`});
}

/** Steps the bar to the unreachable-tuning sentence, which says the chart can't be drawn. */
async function goToBarSentence(page: Page): Promise<void> {
  await goToBarProblem(page, UNREACHABLE);
  await expect(problemBarText(page)).toHaveText(/^Can’t draw: /);
}

/** The row's size and its distance below the field, which scrolling the page does not change. */
async function boxOf(row: Locator, field: Locator) {
  const box = await row.boundingBox();
  const anchor = await field.boundingBox();
  expect(box).not.toBeNull();
  expect(anchor).not.toBeNull();
  return {width: box?.width, height: box?.height, below: (box?.y ?? 0) - (anchor?.y ?? 0)};
}

/** The bar says the reason once, the field's box is outlined red with its marker (closed, explaining on hover or tap), and no row moved. */
async function checkBarAndBox(page: Page, field: Locator, resonance: Locator, skin: string): Promise<void> {
  const before = await boxOf(resonance, field);
  await goToBarSentence(page);
  await saveShot(page, skin);
  await expect(problemBar(page).getByText(UNREACHABLE)).toHaveCount(1);
  await expect(field.locator('input').first()).toHaveCSS('outline-color', PROBLEM_RED);
  const marker = field.getByRole('button', {name: 'Why this value is flagged'});
  await expect(marker).toHaveCount(1);
  await expect(marker).toHaveAttribute('title', /\S/);
  await expect(field.locator('.ui-field-note')).toHaveCount(0);
  expect(await boxOf(resonance, field)).toEqual(before);
}

/** The phone's graph tab. */
async function showPhoneChart(page: Page): Promise<void> {
  await page.locator('.mob-tab', {hasText: 'Graph'}).click();
}

test.describe('Original skin', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    await openAProject(page);
    await expect(page.getByText(/Project imported/)).toBeHidden();
  });

  test('an unreachable rear tuning is said once in the bar, outlines its box, moves no row, and the grey chart leaves the reason to the bar (QO955.c3)', async ({page}) => {
    await page.locator('#og-box-type').selectOption('abc');
    await page.locator('.project-nav li', {hasText: 'Box'}).first().click();
    await setNumField(page, 'Tuning freq (Frc)', '2000', page.locator('.tab-section.active'));
    await page.locator('.project-nav li', {hasText: 'ABC'}).click();
    const length = page.locator('.ui-field', {has: page.locator('#og-vent-length-rear')});
    const resonance = page.locator('.vent-col').first().locator('.field', {hasText: '1st port resonance'});
    await expect(resonance).toBeVisible();
    await checkBarAndBox(page, length, resonance, 'desktop');
    await checkChartShowsReason(page, 'desktop');
  });

  test('an unreachable front tuning is said once in the bar, outlines its box, and the grey chart leaves the reason to the bar (QO955.c3)', async ({page}) => {
    await page.locator('#og-box-type').selectOption('abc');
    await page.locator('.project-nav li', {hasText: 'Box'}).first().click();
    await setNumField(page, 'Tuning freq (Ffc)', '900', page.locator('.tab-section.active'));
    await page.locator('.project-nav li', {hasText: 'ABC'}).click();
    const length = page.locator('.ui-field', {has: page.locator('#og-vent-length-front')});
    const resonance = page.locator('.vent-col').nth(1).locator('.field', {hasText: '1st port resonance'});
    await expect(resonance).toBeVisible();
    await checkBarAndBox(page, length, resonance, 'desktop-front');
    await checkChartShowsReason(page, 'desktop-front');
  });

  test('an unreachable vented tuning is said once in the bar, outlines its box, and the grey chart leaves the reason to the bar (QO955.c3)', async ({page}) => {
    await new PageOps(page).setNum('#og-fb-target', '200');
    await page.locator('.project-nav li', {hasText: 'Vented'}).click();
    const length = page.locator('.ui-field', {has: page.locator('#og-vent-length')});
    const resonance = page.locator('.vent-col').first().locator('.field', {hasText: '1st port resonance'});
    await expect(resonance).toBeVisible();
    await checkBarAndBox(page, length, resonance, 'desktop-vented');
    await checkChartShowsReason(page, 'desktop-vented');
  });
});

test.describe('Mobile skin', () => {
  test.use({viewport: PIXEL_9});

  test.beforeEach(async ({page}) => {
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
    await expect(page.getByText(/Project imported/)).toBeHidden();
  });

  test('an unreachable rear tuning is said once in the bar, outlines its box, moves no row, and the grey chart leaves the reason to the bar (QO955.c3)', async ({page}) => {
    await page.locator('.mob-tab', {hasText: 'Box'}).click();
    await page.locator('#mob-box-type').selectOption('abc');
    const tuning = page.locator('.ui-field', {hasText: 'Frc'}).locator('input');
    await fillAndCommit(tuning, '2000');
    const rear = page.locator('.mob-csection', {has: page.locator('.mob-band-title', {hasText: 'Rear vent'})});
    const length = rear.locator('.ui-field', {hasText: 'Vent length'});
    const resonance = rear.locator('.ui-field', {hasText: '1st port resonance'});
    await expect(resonance).toBeVisible();
    await checkBarAndBox(page, length, resonance, 'phone');
    await showPhoneChart(page);
    await checkChartShowsReason(page, 'phone');
  });

  test('an unreachable front tuning is said once in the bar, outlines its box, and the grey chart leaves the reason to the bar (QO955.c3)', async ({page}) => {
    await page.locator('.mob-tab', {hasText: 'Box'}).click();
    await page.locator('#mob-box-type').selectOption('abc');
    await fillAndCommit(page.locator('.ui-field', {hasText: 'Ffc'}).locator('input'), '900');
    const front = page.locator('.mob-csection', {has: page.locator('.mob-band-title', {hasText: 'Front vent'})});
    const length = front.locator('.ui-field', {hasText: 'Vent length'});
    const resonance = front.locator('.ui-field', {hasText: '1st port resonance'});
    await expect(resonance).toBeVisible();
    await checkBarAndBox(page, length, resonance, 'phone-front');
    await showPhoneChart(page);
    await checkChartShowsReason(page, 'phone-front');
  });

  test('an unreachable vented tuning is said once in the bar, outlines its box, and the grey chart leaves the reason to the bar (QO955.c3)', async ({page}) => {
    await page.locator('.mob-tab', {hasText: 'Box'}).click();
    await page.locator('#mob-box-type').selectOption('vented');
    await fillAndCommit(mobileFieldRow(page, 'Fb').locator('input'), '200');
    const length = mobileFieldRow(page, 'Vent length');
    const resonance = mobileFieldRow(page, '1st port resonance');
    await expect(resonance).toBeVisible();
    await checkBarAndBox(page, length, resonance, 'phone-vented');
    await showPhoneChart(page);
    await checkChartShowsReason(page, 'phone-vented');
  });
});
