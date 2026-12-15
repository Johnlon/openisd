import assert from 'node:assert/strict';
import {expect, openAProject, test} from '../fixtures.js';

async function rightClickChart(page: import('@playwright/test').Page, chart: import('@playwright/test').Locator, nearEdge: boolean): Promise<void> {
  await chart.scrollIntoViewIfNeeded();
  const box = await chart.boundingBox();
  if (!box) throw new Error('Chart is not visible');
  const viewport = page.viewportSize();
  if (!viewport) throw new Error('Viewport size is unavailable');
  const x = nearEdge ? Math.min(box.x + box.width - 3, viewport.width - 3) : box.x + box.width / 2;
  const y = nearEdge ? Math.min(box.y + box.height - 3, viewport.height - 3) : box.y + box.height / 2;
  await page.mouse.click(x, y, {button: 'right'});
}

test('chart context menus stay inside the viewport and only one stays open', async ({page}) => {
  await page.setViewportSize({width: 900, height: 480});
  await page.goto('/');
  await openAProject(page);
  const picker = page.locator('.chart-select');
  await picker.click();
  const chartOptions = page.locator('.chart-item');
  const options = await chartOptions.allTextContents();
  const secondChartName = options.find(name => name.trim() !== 'SPL response')?.trim();
  assert.ok(secondChartName, 'A second chart option is not available');
  await chartOptions.filter({hasText: secondChartName}).first().locator('input[type=checkbox]').check();
  await page.keyboard.press('Escape');

  const charts = page.locator('.chart-cell');
  await expect(charts).toHaveCount(2);
  await rightClickChart(page, charts.nth(0).locator('canvas'), true);
  const menus = page.locator('.ctx-menu');
  await expect(menus).toHaveCount(1);
  const firstMenu = await menus.boundingBox();
  const viewport = page.viewportSize();
  assert.ok(firstMenu && viewport, 'The first context menu is not visible');
  expect(firstMenu.x).toBeGreaterThanOrEqual(0);
  expect(firstMenu.y).toBeGreaterThanOrEqual(0);
  expect.soft(firstMenu.x + firstMenu.width).toBeLessThanOrEqual(viewport.width);
  expect.soft(firstMenu.y + firstMenu.height).toBeLessThanOrEqual(viewport.height);

  await rightClickChart(page, charts.nth(1).locator('canvas'), false);
  await expect.soft(menus).toHaveCount(1);
});
