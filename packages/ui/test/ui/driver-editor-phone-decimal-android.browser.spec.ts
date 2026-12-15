import {devices} from '@playwright/test';
import {expect, openAMobileProject, driverEditorField, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {SAMPLE_PROJECT_OWPR, ensureSampleProject} from '../fixtures/sampleProject.js';
import type {Page} from '@playwright/test';

/** An Android Chrome phone: touch taps put the caret, and the soft keyboard sends composition or insertText input events. */
ensureSampleProject();
const {userAgent, viewport, deviceScaleFactor, isMobile, hasTouch} = devices['Pixel 7'];
test.use({userAgent, viewport, deviceScaleFactor, isMobile, hasTouch});

async function openPhoneEditor(page: Page): Promise<void> {
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, SAMPLE_PROJECT_OWPR);
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  await page.getByText('Edit', {exact: true}).click();
  await expect(page.locator('.de-modal')).toBeVisible();
  await page.getByRole('button', {name: 'Parameters', exact: true}).click();
}

for (const label of ['Fs', 'Qes', 'Vas', 'Re'] as const) {
  for (const mark of ['.', ','] as const) {
    const typed = `24${mark}8`;

    test(`Pixel 7: tap ${label}, empty it with backspace, type "${typed}" by insertText`, async ({page}) => {
      await openPhoneEditor(page);
      const box = driverEditorField(page, label).locator('input').first();
      await box.tap();
      for (let i = 0; i < 12; i++) await page.keyboard.press('Delete');
      for (let i = 0; i < 12; i++) await page.keyboard.press('Backspace');
      for (const ch of typed) await page.keyboard.insertText(ch);
      await expect(box).toHaveValue(typed);
    });

    test(`Pixel 7: tap ${label}, select all, type "${typed}" as an IME composition`, async ({page}) => {
      await openPhoneEditor(page);
      const box = driverEditorField(page, label).locator('input').first();
      await box.tap();
      await box.press('Control+a');
      const cdp = await page.context().newCDPSession(page);
      let text = '';
      for (const ch of typed) {
        text += ch;
        await cdp.send('Input.imeSetComposition', {text, selectionStart: text.length, selectionEnd: text.length});
      }
      await cdp.send('Input.insertText', {text});
      await expect(box).toHaveValue(typed);
    });

    test(`Pixel 7: tap ${label} and type "${typed}" after the digits already there, one key at a time`, async ({page}) => {
      await openPhoneEditor(page);
      const box = driverEditorField(page, label).locator('input').first();
      await box.tap();
      await box.press('Control+a');
      await box.press('Delete');
      await box.tap();
      for (const ch of typed) await page.keyboard.insertText(ch);
      await expect(box).toHaveValue(typed);
    });
  }
}
