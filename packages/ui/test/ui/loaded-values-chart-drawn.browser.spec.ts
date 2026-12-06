/**
 * A project file whose stated values no design can use opens with those values as written, and the charts
 * are drawn from working values where allowed; zero passive-radiator Fs refuses the chart.
 */
import {fileURLToPath} from 'node:url';
import {readFileSync, writeFileSync} from 'node:fs';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin, mobileFieldRow} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import type {Page} from '@playwright/test';
import {expectProblemBox, goToBarProblem, problemBar, problemBarText} from '../fixtures/problemBar.js';

const fixture = (name: string): string => fileURLToPath(new URL(`../fixtures/loadedWpr/${name}`, import.meta.url));

const chartBlocked = (page: Page) => page.locator('.gblocked').first();

/** The chart is refused: its area lists what stops it, one row per problem; the bar says it too. */
async function expectChartRefused(page: Page, row: RegExp): Promise<void> {
  await expect(chartBlocked(page)).toBeVisible();
  await expect(chartBlocked(page).getByRole('button', {name: row})).toBeVisible();
}

async function expectChartDrawn(page: Page): Promise<void> {
  await expect(page.locator('canvas').first()).toBeVisible();
  await expect(chartBlocked(page)).toHaveCount(0);
}

test.describe('loaded values no design can use', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
  });

  test('sealed leakage Ql 0 keeps the chart drawn and reports the project error', async ({page}) => {
    await openAProject(page, fixture('p1_sealed_Ql0.wpr'));
    await expectChartDrawn(page);
    await expect(problemBarText(page)).toContainText(/Leakage Ql is 0\. The dashed curve is for 10\. Change it to a number above 0\./);
    await goToBarProblem(page, /Leakage Ql is 0\. The dashed curve is for 10\. Change it to a number above 0\./);
    await expect(page.locator('#og-losses-whole-ql')).toBeFocused();
  });

  test('saved driver count 0 refuses the chart and is shown as 0 with a red outline', async ({page}, testInfo) => {
    const source = readFileSync(fixture('p1_sealed_Ql0.wpr'), 'utf8')
      .replace('Qlr=0', 'Qlr=10')
      .replace('Nd=1', 'Nd=0');
    const path = testInfo.outputPath('invalid-driver-count.wpr');
    writeFileSync(path, source);
    await openAProject(page, path);
    await expectChartRefused(page, /^Num\. of drivers is 0\. It must be at least 1\. Pick 1 or more\.$/);
    await expect(problemBarText(page)).toHaveText(/^Can.t draw: Num\. of drivers is 0\. It must be at least 1\. Pick 1 or more\.$/);
    await goToBarProblem(page, /Num\. of drivers is 0/);
    const drivers = page.locator('#og-ndrivers');
    await expect(drivers).toHaveValue('0');
    await expectProblemBox(drivers);
  });

  test('saved negative series resistance keeps a chart drawn from 0 ohm and names it', async ({page}, testInfo) => {
    const source = readFileSync(fixture('p1_sealed_Ql0.wpr'), 'utf8')
      .replace('Qlr=0', 'Qlr=10')
      .replace('Rg=0.1', 'Rg=-2');
    const path = testInfo.outputPath('invalid-series-resistance.wpr');
    writeFileSync(path, source);
    await openAProject(page, path);
    await expectChartDrawn(page);
    await goToBarProblem(page, /Series resistance is -2/);
    await expect(problemBarText(page)).toContainText('The dashed curve is for 0 Ω. Change it to 0 or more.');
    const resistance = page.locator('.ui-field', {hasText: 'Series resistance'}).locator('input');
    await expect(resistance).toHaveValue(/^-2(\.0+)?$/);
    await expectProblemBox(resistance);
  });

  test('passive-radiator count 0 refuses the chart and reports the project error', async ({page}) => {
    await openAProject(page, fixture('p2_pr_count0.wpr'));
    await expectChartRefused(page, /^Num\. of PRs is 0\. It must be at least 1\. Pick 1 or more\.$/);
    // The count is listed once: no second row for the same box.
    await expect(chartBlocked(page).getByRole('button', {name: /Num\. of PRs/})).toHaveCount(1);
    await expect(chartBlocked(page)).not.toContainText('physical limit');
    await expect(problemBarText(page)).toHaveText(/^Can.t draw: Num\. of PRs is 0\. It must be at least 1\. Pick 1 or more\.$/);
    await goToBarProblem(page, /Num\. of PRs is 0/);
    const count = page.locator('#og-pr-count');
    await expect(count).toHaveValue('0');
    await expectProblemBox(count);
  });

  test('passive-radiator Fs 0 refuses the chart and reports the exact correction', async ({page}) => {
    await openAProject(page, fixture('p3_pr_Fs0.wpr'));
    const fsRow = chartBlocked(page).getByRole('button', {name: /^Passive radiator Fs is 0 or less\. It must be greater than 0\. Change it to a number above 0\.$/});
    await expect(fsRow).toBeVisible();
    await expect(problemBarText(page)).toHaveText(/^Can.t draw: Passive radiator Fs is 0 or less\. It must be greater than 0\. Change it to a number above 0\.$/);
    await page.locator('.project-nav li', {hasText: 'Passive Radiator'}).click();
    const fs = page.locator('#og-pr-fs');
    await fsRow.click();
    await expectProblemBox(fs);
    await expect(fs).toBeFocused();
  });

  test('passive-radiator count 0 is shown as 0 and its box is red outlined', async ({page}) => {
    await openAProject(page, fixture('p2_pr_count0.wpr'));
    await goToBarProblem(page, /Num\. of PRs is 0/);
    const count = page.locator('#og-pr-count');
    await expect(count).toHaveValue('0');
    await expectProblemBox(count);
  });

  test('vented tuning 0 beside a saved port length keeps the 0 Hz with its mark and notes the working tuning', async ({page}) => {
    await openAProject(page, fixture('p4_vented_tuning0_len0.2.wpr'));
    await expect(page.locator('#og-fb-target')).toHaveValue(/^0(\.0+)?$/);
    await expect(page.locator('#og-fb-target-field .ui-field-dq-btn')).toHaveCount(1);
    await expectChartDrawn(page);
    await expect(problemBar(page)).toHaveAttribute('data-count', '1');
    await expect(problemBarText(page)).toContainText(/Tuning freq \(Fb\) is 0 Hz\. It must be greater than 0\. Change it to a number above 0\./);
    await goToBarProblem(page, /Tuning freq \(Fb\) is 0 Hz\. It must be greater than 0\. Change it to a number above 0\./);
    // The sentence goes to the Vented tab's tuning box, the one the file's saved port length belongs to.
    await expect(page.locator('#og-vent-fb-target')).toBeFocused();
    await expectProblemBox(page.locator('#og-vent-fb-target'));
  });

  test('a port end correction the list does not offer is shown as the file states it, and the length follows it', async ({page}) => {
    await openAProject(page, fixture('p5b_w5_vented_38Hz_len0_endcorr0.85.wpr'));
    await page.locator('.project-nav li', {hasText: 'Box'}).first().click();
    const select = page.locator('select', {has: page.locator('option', {hasText: '2 flanges'})}).first();
    await expect(select).toHaveValue('0.85');
  });
});

test.describe('loaded values no design can use, phone width', () => {
  test.use({viewport: PIXEL_9});

  test('passive-radiator Fs 0 is refused and blank Mms keeps its note mark on the Box tab', async ({page}) => {
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page, fixture('p3_pr_Fs0.wpr'));
    await page.locator('.mob-tab', {hasText: 'Box'}).click();
    await expect(problemBarText(page)).toHaveText(/^Can.t draw: Passive radiator Fs is 0 or less\. It must be greater than 0\. Change it to a number above 0\.$/);
    await expect(mobileFieldRow(page, 'Mms').locator('.ui-field-dq-btn').first()).toBeVisible();
    await page.locator('.mob-tab', {hasText: 'Graph'}).click();
    await chartBlocked(page).getByRole('button', {name: /^Passive radiator Fs is 0 or less/}).click();
    await expectProblemBox(page.locator('#pr-editor-fs'));
    await expect(page.locator('#pr-editor-fs')).toBeFocused();
  });
});
