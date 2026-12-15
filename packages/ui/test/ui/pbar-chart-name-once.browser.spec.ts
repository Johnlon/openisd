/**
 * A box volume of -1 L stops the SPL chart. The red problem line names the chart once:
 * "Can't draw SPL response: Box volume is -1 L...", never "Can't draw SPL response, SPL response: ...".
 */
import {fileURLToPath} from 'node:url';
import type {Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, setFocusedBoxVolume, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {problemBar, problemBarText} from '../fixtures/problemBar.js';

const sealedSample = fileURLToPath(new URL('../../../../docs/samples/sample_project_sealed.wpr', import.meta.url));
const occurrences = (text: string, part: string): number => text.split(part).length - 1;

const skins = {
  desktop: async (page: Page): Promise<void> => {
    await page.setViewportSize({width: 1880, height: 900});
    await page.goto('/');
    await openAProject(page, sealedSample);
  },
  phone: async (page: Page): Promise<void> => {
    await page.setViewportSize(PIXEL_9);
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page, sealedSample);
  },
};

for (const [shell, open] of Object.entries(skins)) {
  test(`${shell}: a box volume of 0 L names the SPL response chart once in the problem line`, async ({page}) => {
    await open(page);
    // 0 is typed: a box that never holds a negative refuses one by key and by paste alike.
    await setFocusedBoxVolume(page, 0);
    const bar = problemBar(page);
    await expect(bar).toBeVisible();
    await expect(problemBarText(page)).toContainText('Box volume');
    const text = (await problemBarText(page).innerText()).replace(/\s+/g, ' ');
    expect(text, 'the chart name appears once').toBe('Can’t draw SPL response: Box volume must be greater than 0');
    expect(occurrences(text, 'SPL response')).toBe(1);
  });
}
