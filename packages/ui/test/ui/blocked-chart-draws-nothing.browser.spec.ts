/**
 * A chart that cannot be drawn shows only what stops it: nothing is left on the chart from the curve drawn before the
 * driver lost its figures (no curve, grid or axis labels under the message), and on the phone each red mark sits on the
 * first line of its own sentence.
 */
import type {Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {SHARED_STEPS} from '../fixtures/viewOpenShared.js';
import {phoneTab} from '../fixtures/viewOpenNavigation.js';
import {WalkSkin, WALK_VIEWPORT} from '../fixtures/viewOpenTypes.js';

/** Painted (not fully transparent) pixels on every chart canvas on the page. */
async function paintedPixels(page: Page): Promise<number> {
  return page.evaluate(() => [...document.querySelectorAll('.gpanel canvas')].reduce((sum, node) => {
    if (!(node instanceof HTMLCanvasElement) || node.width === 0 || node.height === 0) return sum;
    const ctx = node.getContext('2d');
    if (ctx === null) return sum;
    const data = ctx.getImageData(0, 0, node.width, node.height).data;
    let painted = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] !== 0) painted++;
    return sum + painted;
  }, 0));
}

/** How each skin opens the sample project with its chart on screen. */
const hosts = {
  [WalkSkin.Phone]: {
    viewport: {width: 390, height: 844},
    prepare: forceMobileSkin,
    open: async (page: Page) => { await openAMobileProject(page); await phoneTab(page, 'Graph'); },
  },
  [WalkSkin.Desktop]: {viewport: WALK_VIEWPORT.desktop, prepare: async () => {}, open: openAProject},
};

for (const [skin, , step] of SHARED_STEPS.filter(([, id]) => id === 'shared/graph-blocked-message')) {
  test(`${skin}: a chart that cannot be drawn keeps nothing of the earlier curve`, async ({page}) => {
    const {viewport, prepare, open} = hosts[skin];
    await page.setViewportSize(viewport);
    await prepare(page);
    await page.goto('/');
    await open(page);
    await expect.poll(() => paintedPixels(page), 'the sample project draws its curve first').toBeGreaterThan(0);

    await step.open(page);
    const panel = page.locator('.gblocked').first();
    await expect(panel.getByRole('button', {name: /^Enter Fs or enter values it can be calculated from/})).toBeVisible();
    await expect.poll(() => paintedPixels(page), 'the blocked chart is empty under its message').toBe(0);

    // Each red mark is level with the first line of its sentence, not halfway down a long one.
    for (const row of await panel.locator('.refused-row').all()) {
      const [markTop, markHeight, textTop, lineHeight] = await row.evaluate(el => {
        const mark = el.querySelector('.refused-mark');
        const text = el.querySelector('.refused-text');
        if (mark === null || text === null) throw new Error('a row without its mark or text');
        const m = mark.getBoundingClientRect();
        return [m.top, m.height, text.getBoundingClientRect().top, parseFloat(getComputedStyle(text).lineHeight)];
      });
      expect(markTop, 'the mark starts within the first line').toBeGreaterThanOrEqual(textTop);
      expect(markTop + markHeight, 'and ends within it').toBeLessThanOrEqual(textTop + lineHeight);
    }
  });
}
