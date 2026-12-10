/**
 * A chart that cannot be drawn lists every problem that stops it, in the middle of its own area: one row
 * per bottom-bar sentence, in the bar's order and words, each with an action that goes where the bar goes.
 * A project file with an air pressure of 0 Pa, a humidity of 150 % and a sound velocity of 0 m/s has several.
 */
import {writeFileSync} from 'node:fs';
import type {Locator, Page, TestInfo} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {expectProblemBox, problemBar, problemBarText} from '../fixtures/problemBar.js';
import {fillAndBlur} from '../fixtures/numField.js';
import {forceMobileSkin, mobileFieldRow} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {readSampleProject} from '../fixtures/sampleProject.js';

type Shell = 'desktop' | 'phone';

/** The sample project with an air pressure of 0 Pa, a humidity of 150 % and a sound velocity of 0 m/s, as a file a person opens. */
function threeErrorProject(testInfo: TestInfo): string {
  const sample = readSampleProject().toString('utf8');
  const at = sample.indexOf('"environment": {');
  expect(at, 'the sample project has an environment block').toBeGreaterThan(0);
  const broken = sample.slice(0, at) + sample.slice(at)
    .replace(/("pressure_Pa": \{\s*"state": )"[EC]",(\s*"value": )[-\d.e]+/, '$1"E",$20')
    .replace(/("humidity_pct": \{\s*"state": )"[EC]",(\s*"value": )[-\d.e]+/, '$1"E",$2150')
    .replace(/("c_m_per_s": \{\s*"state": )"[EC]",(\s*"value": )[-\d.e]+/, '$1"E",$20');
  const path = testInfo.outputPath('three-errors.owpr');
  writeFileSync(path, broken);
  return path;
}

async function open(page: Page, shell: Shell, file: string): Promise<void> {
  if (shell === 'phone') {
    await page.setViewportSize(PIXEL_9);
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page, file);
    await showGraph(page, shell);
  } else {
    await page.goto('/');
    await openAProject(page, file);
  }
}

async function showGraph(page: Page, shell: Shell): Promise<void> {
  if (shell !== 'phone') return;
  // The Advanced tab is a dialog on the phone: close it to get back to the tabs.
  for (const close of await page.locator('.mob-dlg-ok:visible').all()) await close.click();
  await page.locator('.mob-tab', {hasText: 'Graph'}).click();
}

const refused = (page: Page): Locator => page.locator('.gblocked').first();

/** The box each sentence is about: its label on the Advanced tab, or the vent length box on the Box tab. */
const BOXES: ReadonlyArray<[RegExp, string]> = [
  [/^Relative humidity/, 'Relative humidity'], [/^Air pressure/, 'Air pressure'], [/^Sound velocity/, 'Sound velocity'],
  [/^Air density cannot be worked out from the typed sound velocity/, 'Sound velocity'],
];
const VENT = /^This port can't reach that tuning/;

function airBox(page: Page, shell: Shell, label: string): Locator {
  return (shell === 'phone' ? mobileFieldRow(page, label) : page.locator('.tab-section.active .field', {hasText: label})).locator('input').first();
}

/** Clicks the row `sentence` and checks it went where the bar goes: its box, outlined in red and focused . */
async function clickRowAndExpectBox(page: Page, shell: Shell, sentence: string): Promise<void> {
  await showGraph(page, shell);
  const area = refused(page);
  const summary = area.locator('summary').filter({has: page.getByText(sentence, {exact: true})});
  const row = area.locator('details').filter({has: page.locator('summary').filter({has: page.getByText(sentence, {exact: true})})});
  if (await row.getAttribute('open') === null) await summary.click();
  await row.getByRole('button', {name: 'Show field', exact: true}).click();
  const label = BOXES.find(([pattern]) => pattern.test(sentence))?.[1];
  if (label !== undefined) {
    const input = airBox(page, shell, label);
    await expect(input).toBeFocused();
    await expectProblemBox(input);
  } else {
    expect(sentence).toMatch(VENT);
    await expect(page.locator(shell === 'phone' ? '#mob-vent-vent-length_m' : '#og-vent-length')).toBeFocused();
  }
}

for (const shell of ['desktop', 'phone'] as const) {
  test(`${shell}: a refused chart lists every problem, in the bar's words, each going to its box; fixing them draws the chart`, async ({page}, testInfo) => {
    await open(page, shell, threeErrorProject(testInfo));
    const area = refused(page);
    await expect(area).toBeVisible();
    await expect(area).not.toBeEmpty();

    // One collapsed row per bar sentence, in the bar's order. Each row opens its own field action.
    const rows = area.locator('summary');
    await expect(area.getByRole('button', {name: 'Show field', exact: true})).toHaveCount(0);
    const count = Number(await problemBar(page).getAttribute('data-count'));
    expect(count).toBeGreaterThanOrEqual(3);
    await expect(rows).toHaveCount(count);
    await expect(problemBarText(page)).toHaveText(/^Can.t draw: Air pressure must be greater than 0$/);
    await expect(rows.first()).toHaveText(/^Air pressure must be greater than 0$/);
    await expect(problemBar(page).getByRole('button', {name: `All ${count} problems`, exact: true})).toBeVisible();
    await expect(area).toContainText('Can’t draw this chart');
    const size = Number.parseFloat(await rows.first().evaluate(el => getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(shell === 'phone' ? 16 : 14);

    // Centre the list when it fits. A taller list starts at the top so its heading and first row can be reached.
    const areaBox = (await area.boundingBox())!;
    const listBox = (await area.locator('.refused-box').boundingBox())!;
    expect(Math.abs(listBox.x + listBox.width / 2 - (areaBox.x + areaBox.width / 2))).toBeLessThan(areaBox.width * 0.1);
    const freeHeight = areaBox.height - listBox.height;
    const expectedTop = areaBox.y + Math.max(freeHeight / 2, 0);
    expect(Math.abs(listBox.y - expectedTop)).toBeLessThan(freeHeight < 0 ? 1 : areaBox.height * 0.15);

    // Each row goes where the bar goes for that sentence.
    for (const sentence of await rows.allInnerTexts()) await clickRowAndExpectBox(page, shell, sentence);

    // Putting every error right draws the chart and the list is gone.
    await fillAndBlur(airBox(page, shell, 'Air pressure'), '101325');
    await fillAndBlur(airBox(page, shell, 'Relative humidity'), '50');
    await fillAndBlur(airBox(page, shell, 'Sound velocity'), '343');
    await showGraph(page, shell);
    await expect(page.locator('.gblocked')).toHaveCount(0);
    await expect(page.locator('.refused-row')).toHaveCount(0);
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(page.locator('.problem-bar')).toHaveCount(0);
  });
}

test('desktop: a chart that cannot be drawn is an empty chart in the chart colours, its problems plain link-style lines with no card or grey fill', async ({page}, testInfo) => {
  await open(page, 'desktop', threeErrorProject(testInfo));
  const area = refused(page);
  await expect(area).toBeVisible();
  const background = (el: Locator): Promise<string> => el.evaluate(node => getComputedStyle(node).backgroundColor);
  const panelColour = await area.evaluate(node => getComputedStyle(node.closest('.gpanel')!).backgroundColor);
  // The area paints nothing of its own, so the chart panel's colour shows through.
  expect(await background(area)).toBe('rgba(0, 0, 0, 0)');
  const rows = area.locator('summary.refused-row');
  expect(await rows.count()).toBeGreaterThanOrEqual(3);
  for (const row of await rows.all()) {
    expect(await background(row)).toBe('rgba(0, 0, 0, 0)');
    expect(await row.evaluate(node => getComputedStyle(node).borderTopWidth)).toBe('0px');
  }
  await expect(area).toContainText('Can’t draw this chart');

  await rows.first().click();
  await area.getByRole('button', {name: 'Show field', exact: true}).click();
  await fillAndBlur(airBox(page, 'desktop', 'Air pressure'), '101325');
  await fillAndBlur(airBox(page, 'desktop', 'Relative humidity'), '50');
  await fillAndBlur(airBox(page, 'desktop', 'Sound velocity'), '343');
  await expect(page.locator('.gblocked')).toHaveCount(0);
  const drawn = page.locator('canvas').first();
  await expect(drawn).toBeVisible();
  expect(await drawn.evaluate(node => getComputedStyle(node.closest('.gpanel')!).backgroundColor), 'a drawn chart has the same panel colour').toBe(panelColour);
});
