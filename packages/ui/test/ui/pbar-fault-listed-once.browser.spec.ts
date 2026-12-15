/**
 * A passive-radiator project whose radiator has Fs 0 has one Fs fault. The chart that cannot be drawn
 * and the project problems list each name it on one line, and the count in the bar matches the lines.
 */
import {fileURLToPath} from 'node:url';
import {expect, test} from '../fixtures.js';
import {problemBar} from '../fixtures/problemBar.js';

const fsZeroProject = fileURLToPath(new URL('../fixtures/loadedWpr/p3_pr_Fs0.wpr', import.meta.url));
const FS_LINE = /Passive radiator Fs/;

test('desktop 1880 wide: a passive radiator with Fs 0 is one line in the chart area and one in the list, and the count matches', async ({page}) => {
  await page.setViewportSize({width: 1880, height: 1000});
  await page.goto('/');
  await page.locator('.original-root input[type=file]').setInputFiles(fsZeroProject);
  const bar = problemBar(page);
  await expect(bar).toBeVisible();

  const countButton = bar.getByRole('button', {name: /^All \d+ problems?$/});
  const count = Number((await countButton.innerText()).match(/\d+/)![0]);

  // The chart area lists each problem once.
  const area = page.locator('.gblocked').first();
  await expect(area).toBeVisible();
  const areaLines = await area.locator('.refused-row').allInnerTexts();
  expect(areaLines.filter(line => FS_LINE.test(line)), `the radiator's Fs fault is one line of: ${areaLines.join(' | ')}`).toHaveLength(1);
  expect(areaLines, 'the chart area has one line for each counted problem').toHaveLength(count);

  // The project problems list lists each problem once.
  await countButton.click();
  const list = page.getByRole('dialog', {name: 'Project problems'});
  const items = await list.getByRole('listitem').allInnerTexts();
  expect(items.filter(line => FS_LINE.test(line)), `the radiator's Fs fault is one item of: ${items.join(' | ')}`).toHaveLength(1);
  expect(items, 'the list has one item for each counted problem').toHaveLength(count);
  expect(new Set(items).size, 'no item is repeated').toBe(items.length);
  expect(items.find(line => FS_LINE.test(line))).toContain('Passive radiator Fs must be greater than 0');
});
