/**
 * The phone Driver Editor's "N values disagree" bar must not cover the box being typed in.
 *
 * Bug: with the bar open and the keypad up, the list of disagreements took the room the focused
 * Fs box needed, so the box sat under the keypad (or the bar). While any number box is focused the bar
 * shows only its heading; when focus leaves the boxes it returns to how it was.
 */
import {expect, openAMobileProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

const PHONE = {width: 390, height: 844};
/** The visible height left above a numeric keypad. */
const KEYPAD_UP = {width: 390, height: 450};

async function enterDisagreeingValues(page: import('@playwright/test').Page): Promise<void> {
  for (const [key, v] of [['Qts', '0.1'], ['Qes', '0.5'], ['Qms', '3'], ['Fs_hz', '24.8'], ['Vas_l', '500'], ['Sd_cm2', '5'], ['Re_ohm', '40'], ['Xmax_mm', '30']]) {
    const input = page.locator(`.de-fld[data-field-key="${key}"] input`);
    if (await input.count() === 0) continue;
    await input.fill(v);
    await input.press('Tab');
  }
}

test.beforeEach(async ({page}) => {
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  await page.setViewportSize(PHONE);
  await page.getByText('Edit', {exact: true}).click();
  await page.locator('.de-tab', {hasText: 'Parameters'}).click();
});

test('while a number box is focused the disagree bar shows only its heading and the box is fully in view; on blur the list returns', async ({page}) => {
  await enterDisagreeingValues(page);
  const bar = page.locator('.de-dq-bar');
  await expect(bar.locator('.de-dq-head')).toHaveText(/[6-9]|\d\d values disagree/);
  await bar.locator('.de-dq-head').click();
  await expect(bar.locator('.de-dq-list li').first()).toBeVisible();
  const listCount = await bar.locator('.de-dq-list li').count();
  expect(listCount).toBeGreaterThanOrEqual(6);

  await page.setViewportSize(KEYPAD_UP);
  const fs = page.locator('.de-fld[data-field-key="Fs_hz"] input');
  await fs.focus();
  await page.keyboard.press('8');

  await expect(bar.locator('.de-dq-head')).toBeVisible();
  await expect(bar.locator('.de-dq-list')).toHaveCount(0);
  // The browser scrolls a focused box into view once the layout has settled, so poll for the settled position.
  await expect.poll(async () => {
    const box = (await fs.boundingBox())!;
    const barBox = (await bar.boundingBox())!;
    return {inViewport: box.y >= 0 && box.y + box.height <= KEYPAD_UP.height, aboveBar: box.y + box.height <= barBox.y + 1};
  }, {message: 'the Fs box is fully in view and not under the bar'}).toEqual({inViewport: true, aboveBar: true});

  await fs.blur();
  await expect(bar.locator('.de-dq-list li')).toHaveCount(listCount);
});

test('a bar that was closed stays closed after the box is left', async ({page}) => {
  await enterDisagreeingValues(page);
  const bar = page.locator('.de-dq-bar');
  await expect(bar).toBeVisible();
  const fs = page.locator('.de-fld[data-field-key="Fs_hz"] input');
  await fs.focus();
  await expect(bar.locator('.de-dq-list')).toHaveCount(0);
  await fs.blur();
  await expect(bar.locator('.de-dq-list')).toHaveCount(0);
});
