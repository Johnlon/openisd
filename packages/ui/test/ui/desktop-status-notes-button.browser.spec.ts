import {expect, openAProject, test} from '../fixtures.js';

for (const height of [1000, 520, 400]) {
  test(`desktop notes button stays inside the status bar and window at height ${height}`, async ({page}) => {
    await page.addInitScript(() => {
      localStorage.setItem('openisd_view', JSON.stringify({ui: {splashSeen: true, skinOverride: 'original'}}));
    });
    await page.setViewportSize({width: 1880, height});
    await page.goto('/');
    await openAProject(page);

    const button = page.locator('.project-problems-button .problems-button');
    await expect(button).toBeVisible();
    await expect(button).toContainText('notes');
    const bounds = await page.evaluate(() => {
      const statusBar = document.querySelector('.prov-legend');
      const notesButton = document.querySelector('.project-problems-button .problems-button');
      if (!(statusBar instanceof HTMLElement) || !(notesButton instanceof HTMLElement)) throw new Error('status bar or notes button is missing');
      const bar = statusBar.getBoundingClientRect();
      const buttonBox = notesButton.getBoundingClientRect();
      return {
        bar: {top: bar.top, right: bar.right, bottom: bar.bottom, left: bar.left},
        button: {top: buttonBox.top, right: buttonBox.right, bottom: buttonBox.bottom, left: buttonBox.left},
        window: {width: window.innerWidth, height: window.innerHeight},
      };
    });
    expect(bounds.button.top, JSON.stringify(bounds)).toBeGreaterThanOrEqual(bounds.bar.top);
    expect(bounds.button.left, JSON.stringify(bounds)).toBeGreaterThanOrEqual(bounds.bar.left);
    expect(bounds.button.bottom, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.bar.bottom);
    expect(bounds.button.bottom, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.bar.bottom - 3);
    expect(bounds.button.right, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.bar.right);
    expect(bounds.button.top, JSON.stringify(bounds)).toBeGreaterThanOrEqual(0);
    expect(bounds.button.left, JSON.stringify(bounds)).toBeGreaterThanOrEqual(0);
    expect(bounds.button.bottom, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.window.height);
    expect(bounds.button.right, JSON.stringify(bounds)).toBeLessThanOrEqual(bounds.window.width);

    const colors = await page.evaluate(() => {
      const barText = document.querySelector('.chart-key');
      const buttonText = document.querySelector('.project-problems-button .problems-button');
      if (!(barText instanceof HTMLElement) || !(buttonText instanceof HTMLElement)) throw new Error('status labels are missing');
      return {
        text: [getComputedStyle(barText).color, getComputedStyle(buttonText).color],
        border: getComputedStyle(buttonText).borderTopColor,
      };
    });
    expect(colors.text[1]).toBe(colors.text[0]);
    expect(colors.border).toBe(colors.text[0]);
  });
}
