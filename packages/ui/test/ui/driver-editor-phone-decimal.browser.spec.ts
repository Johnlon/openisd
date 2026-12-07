import {expect, openAMobileProject, driverEditorField, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {COMPLETE_DRIVER_PROJECT_OWPR, SAMPLE_PROJECT_OWPR, ensureSampleProject} from '../fixtures/sampleProject.js';
import type {Locator, Page} from '@playwright/test';

/**
 * A decimal point typed one key at a time into a Parameters box of the phone driver editor is kept.
 * A soft keyboard sends insertText input events, not key presses, so both routes are driven.
 */
ensureSampleProject();

const PROJECTS = [
  {name: 'disagreeing values', path: SAMPLE_PROJECT_OWPR},
  {name: 'complete driver', path: COMPLETE_DRIVER_PROJECT_OWPR},
] as const;
const LABELS = ['Fs', 'Qes', 'Vas', 'Re'] as const;
const TYPED = [{mark: '.', text: '24.8'}, {mark: ',', text: '24,8'}] as const;
const ROUTES = ['pressSequentially', 'insertText'] as const;

async function openPhoneEditor(page: Page, path: string): Promise<void> {
  await page.setViewportSize({width: 390, height: 844});
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, path);
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  await page.getByText('Edit', {exact: true}).click();
  await expect(page.locator('.de-modal')).toBeVisible();
  await page.getByRole('button', {name: 'Parameters', exact: true}).click();
}

/** Select all (and empty the box when asked), then type the text one key at a time by the chosen route. */
async function replaceWith(page: Page, box: Locator, start: 'empty' | 'holding a value', route: typeof ROUTES[number], text: string): Promise<void> {
  await box.press('Control+a');
  if (start === 'empty') await box.press('Delete');
  if (route === 'pressSequentially') await box.pressSequentially(text);
  else for (const ch of text) await page.keyboard.insertText(ch);
}

for (const project of PROJECTS) {
  for (const label of LABELS) {
    for (const start of ['empty', 'holding a value'] as const) {
      for (const typed of TYPED) {
        for (const route of ROUTES) {
          test(`${project.name}: ${label} ${start} keeps the point typed as "${typed.text}" by ${route}`, async ({page}) => {
            await openPhoneEditor(page, project.path);
            const box = driverEditorField(page, label).locator('input').first();
            await box.click();
            await replaceWith(page, box, start, route, typed.text);
            // Still focused: the box shows exactly what was typed, point included.
            await expect(box).toHaveValue(typed.text);
            await box.blur();
            const shown = await box.inputValue();
            expect(Number(shown.replace(',', '.'))).toBeCloseTo(24.8, 12);
            await page.locator('.de-footer button.pri', {hasText: 'OK'}).click();
            await page.locator('.de-body').waitFor({state: 'hidden'});
            // Reopened, the stored value is shown as 24.8.
            await page.getByText('Edit', {exact: true}).click();
            await page.getByRole('button', {name: 'Parameters', exact: true}).click();
            const reopened = await driverEditorField(page, label).locator('input').first().inputValue();
            expect(Number(reopened.replace(',', '.'))).toBeCloseTo(24.8, 12);
          });
        }
      }
    }
  }
}
