import {expect, openAProject, test} from '../fixtures.js';
import {noteDot, problemBar} from '../fixtures/problemBar.js';

for (const height of [1000, 520, 400]) {
  test(`desktop notes stay on their tab without taking space from the chart key at height ${height}`, async ({page}) => {
    await page.addInitScript(() => {
      localStorage.setItem('openisd_view', JSON.stringify({ui: {splashSeen: true, skinOverride: 'original'}}));
    });
    await page.setViewportSize({width: 1880, height});
    await page.goto('/');
    await openAProject(page);

    await expect(problemBar(page)).toHaveCount(0);
    await expect(noteDot(page.locator('.project-nav li', {hasText: /^Driver$/}))).toHaveCount(1);
    const bounds = await page.evaluate(() => {
      const statusBar = document.querySelector('.prov-legend');
      if (!(statusBar instanceof HTMLElement)) throw new Error('status bar is missing');
      const bar = statusBar.getBoundingClientRect();
      return {
        bar: {top: bar.top, right: bar.right, bottom: bar.bottom, left: bar.left},
        window: {width: window.innerWidth, height: window.innerHeight},
      };
    });
    expect(bounds.bar.top, JSON.stringify(bounds)).toBeGreaterThanOrEqual(0);
    expect(bounds.bar.left, JSON.stringify(bounds)).toBeGreaterThanOrEqual(0);
    expect(bounds.bar.bottom, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.window.height);
    expect(bounds.bar.right, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.window.width);

    const colors = await page.evaluate(() => {
      const barText = document.querySelector('.chart-key');
      if (!(barText instanceof HTMLElement)) throw new Error('chart key is missing');
      return {
        text: getComputedStyle(barText).color,
      };
    });
    expect(colors.text).not.toBe('rgb(179, 38, 30)');
  });
}
