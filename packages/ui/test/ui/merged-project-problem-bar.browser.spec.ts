import {fileURLToPath} from 'node:url';
import {expect, test} from '../fixtures.js';
import {DELIBERATELY_OUT_OF_RANGE_XMAX_PROJECT, passiveRadiatorWithInvalidMcost} from '../fixtures/driverProblemProjects.js';
import {problemBar, problemBarText} from '../fixtures/problemBar.js';

const sealedSample = fileURLToPath(new URL('../../../../docs/samples/sample_project_sealed.wpr', import.meta.url));
const skins = [
  {name: 'desktop', width: 1280, height: 720, shell: '.original-root'},
  {name: 'phone', width: 390, height: 844, shell: '.mobile-root'},
];

test('360 × 732 phone fits the whole problem above one row of controls', async ({page}) => {
  await page.setViewportSize({width: 360, height: 732});
  await page.goto('/');
  await page.locator('.mobile-root input[type=file]').setInputFiles(DELIBERATELY_OUT_OF_RANGE_XMAX_PROJECT);

  const bar = problemBar(page);
  const sentence = bar.locator('.problem-bar-text');
  await expect(sentence).toHaveText('Xmax must be greater than 0 and at most 500 mm');
  await expect(bar.getByRole('button', {name: 'All 1 problem'})).toBeVisible();
  const {scrollWidth, clientWidth} = await sentence.evaluate(el => ({
    scrollWidth: el.scrollWidth,
    clientWidth: el.clientWidth,
  }));
  expect(scrollWidth, 'the whole problem sentence fits the bar').toBeLessThanOrEqual(clientWidth);
  const sentenceBox = await sentence.boundingBox();
  const controlsBox = await bar.locator('.problem-navigation').boundingBox();
  expect((sentenceBox?.y ?? Infinity) + (sentenceBox?.height ?? 0)).toBeLessThanOrEqual(controlsBox?.y ?? 0);
  const go = await bar.getByRole('button', {name: 'Go to', exact: true}).boundingBox();
  const all = await bar.getByRole('button', {name: 'All 1 problem', exact: true}).boundingBox();
  expect(go?.y).toBe(controlsBox?.y);
  expect(all?.y).toBe(controlsBox?.y);
});

for (const skin of skins) {
  test(`${skin.name}: the sealed sample has no problem line`, async ({page}) => {
    await page.setViewportSize({width: skin.width, height: skin.height});
    await page.goto('/');
    await page.locator(`${skin.shell} input[type=file]`).setInputFiles(sealedSample);
    await expect(page.getByText('sample_project_sealed.wpr', {exact: true}).first()).toBeVisible();
    await expect(problemBar(page)).toHaveCount(0);
  });

  test(`${skin.name}: the pale problem line offers both step navigation and the full list`, async ({page}) => {
    await page.setViewportSize({width: skin.width, height: skin.height});
    await page.goto('/');
    await page.locator(skin.shell).locator('input[type=file]').setInputFiles(passiveRadiatorWithInvalidMcost());
    const bar = problemBar(page);
    await expect(bar.getByRole('button', {name: 'All 2 problems'})).toBeVisible();
    await expect(bar.getByText(skin.name === 'phone' ? '1/2' : '1 of 2', {exact: true})).toBeVisible();
    await expect(problemBarText(page)).toContainText('Mcost must be greater than 0');
    await bar.getByRole('button', {name: 'Next ›', exact: true}).click();
    await expect(problemBarText(page)).toContainText('Xmax must be greater than 0 and at most 500 mm');
    await expect(page.locator('.prd-panel')).toHaveCount(0);
    await bar.getByRole('button', {name: 'Go to', exact: true}).click();
    await expect(page.locator('#pr-editor-xmax')).toBeFocused();
    await expect(page.locator('#pr-editor-xmax')).toHaveCSS('animation-name', 'problem-box-lit');
    await page.locator('.prd-panel').getByRole('button', {name: 'Close', exact: true}).click();
    await expect(bar.getByText(skin.name === 'phone' ? '2/2' : '2 of 2', {exact: true})).toBeVisible();
    await expect(problemBarText(page)).toContainText('Xmax must be greater than 0 and at most 500 mm');
    await bar.getByRole('button', {name: '‹ Previous', exact: true}).click();
    await expect(problemBarText(page)).toContainText('Mcost must be greater than 0');
    await expect(page.locator('.de-modal')).toHaveCount(0);
    await bar.getByRole('button', {name: 'Go to', exact: true}).click();
    await expect(page.locator('#de-in-Mcost_kg_per_s')).toBeFocused();
    await expect(page.locator('#de-in-Mcost_kg_per_s')).toHaveCSS('animation-name', 'problem-box-lit');
    await page.locator('.de-modal').getByRole('button', {name: 'Cancel', exact: true}).click();
    await bar.getByRole('button', {name: 'All 2 problems'}).click();
    const list = page.getByRole('dialog', {name: 'Project problems'});
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await expect(list.getByRole('button', {name: 'Go to Mcost'})).toBeVisible();
    await expect(list.getByRole('button', {name: 'Go to Xmax'})).toBeVisible();
  });
}
