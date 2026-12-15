import {expect, openAProject, test} from '../fixtures.js';

test('Escape closes Chart Data before the underlying What-if panel', async ({page}) => {
  await page.setViewportSize({width: 1366, height: 900});
  await page.goto('/');
  await openAProject(page);
  await page.locator('.project-nav li', {hasText: 'Driver'}).click();
  await page.locator('.edit-btn', {hasText: 'What-if'}).click();
  const whatIf = page.locator('.what-if-panel');
  await expect(whatIf).toBeVisible();
  const fs = whatIf.locator('.what-if-fld').filter({has: page.locator('label', {hasText: /^Fs$/})}).locator('input').first();
  await fs.fill('37');
  const chart = page.locator('.chart-cell .gpanel').first();
  await chart.getByRole('button', {name: 'Data'}).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(whatIf).toBeVisible();
  await expect(fs).toHaveValue('37.00');
});
