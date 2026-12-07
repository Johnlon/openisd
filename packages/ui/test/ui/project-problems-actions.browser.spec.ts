import {fileURLToPath} from 'node:url';
import type {Page} from '@playwright/test';
import {expect, test} from '../fixtures.js';
import {problemBar} from '../fixtures/problemBar.js';

const sample = fileURLToPath(new URL('../fixtures/problems/passive-radiator-two-problems.wpr', import.meta.url));
const skins = [
  {name: 'desktop', width: 1280, height: 720, shell: '.original-root'},
  {name: 'phone', width: 390, height: 844, shell: '.mobile-root'},
];

async function openSample(page: Page, skin: typeof skins[number]): Promise<void> {
  await page.setViewportSize({width: skin.width, height: skin.height});
  await page.goto('/');
  await page.locator(skin.shell).locator('input[type=file]').setInputFiles(sample);
  await expect(page.locator('.flash, .mob-flash-banner')).toBeHidden();
}

test('phone: Project problems is a bottom overlay with the project visible above it', async ({page}) => {
  await openSample(page, skins[1]!);
  await problemBar(page).getByRole('button', {name: /^(?:All 2 problems|and 1 more)$/}).click();

  const sheet = page.getByRole('dialog', {name: 'Project problems'});
  await expect(sheet).toBeVisible();
  const bounds = (await sheet.boundingBox())!;
  expect(bounds.y + bounds.height).toBe(844);
  expect(bounds.y).toBeGreaterThan(0);
  expect(bounds.height).toBeLessThan(844 * 0.6);
  await expect(page.locator('.mob-content')).toBeVisible();
  expect((await page.locator('.mob-content').boundingBox())!.y).toBeLessThan(bounds.y);
});

for (const skin of skins) {
  test(`${skin.name}: All 2 problems is a visible button that opens the list`, async ({page}) => {
    await openSample(page, skin);
    const all = problemBar(page).getByRole('button', {name: 'All 2 problems', exact: true});
    await expect(all).toBeVisible();
    const buttonPaint = await all.evaluate(el => {
      const style = getComputedStyle(el);
      return {background: style.backgroundColor, decoration: style.textDecorationLine};
    });
    expect(buttonPaint.background).not.toBe('rgba(0, 0, 0, 0)');
    expect(buttonPaint.decoration).toBe('none');
    await all.click();
    await expect(page.getByRole('dialog', {name: 'Project problems'})).toBeVisible();
  });

  test(`${skin.name}: each Go to button closes the list and focuses its field`, async ({page}) => {
    await openSample(page, skin);
    const all = problemBar(page).getByRole('button', {name: /^(?:All 2 problems|and 1 more)$/});
    await all.click();
    const dialog = page.getByRole('dialog', {name: 'Project problems'});
    const rows = dialog.getByRole('listitem');
    const goToMcost = rows.filter({hasText: 'Mcost 1000000 is above'}).getByRole('button', {name: /^Go to (?:Mcost|box)$/});
    const goToXmax = rows.filter({hasText: 'Xmax is 19000 mm.'}).getByRole('button', {name: /^Go to (?:Xmax|box)$/});
    await expect(goToMcost).toBeVisible();
    await expect(goToXmax).toBeVisible();
    await goToMcost.click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#de-in-Mcost_kg_per_s')).toBeFocused();
    await page.locator('.de-modal').getByRole('button', {name: 'Cancel', exact: true}).click();
    await all.click();
    await goToXmax.click();
    await expect(dialog).toBeHidden();
    await expect(page.locator('#pr-editor-xmax')).toBeFocused();
  });
}
