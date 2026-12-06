/** The Driver Editor flags and keeps a zero in a positive field. */
import {expect, openAProject, test} from '../fixtures.js';
import {dialogProblemBar, PROBLEM_RED} from '../fixtures/problemBar.js';
import {COMPLETE_DRIVER_PROJECT_OWPR, ensureSampleProject} from '../fixtures/sampleProject.js';

ensureSampleProject();

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await openAProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
  await page.locator('.project-nav li', { hasText: 'Driver' }).click();
  await page.locator('.driver-id-row').getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('.de-modal')).toBeVisible();
});

test('typing 0 into a positive field is explained and kept on leaving', async ({ page }) => {
  const qts = page.locator('.ui-field[data-field-key="Qts"]');
  const box = qts.locator('input');
  const stored = await box.inputValue();
  expect(Number(stored)).toBeGreaterThan(0);

  await box.fill('0');
  await expect(box).toHaveClass(/inp-bad/);
  // The dialog's bar says it once, and the box carries the red outline: no note or triangle beside the box.
  await expect(dialogProblemBar(page).locator('.driver-problem-list li').first()).toHaveText('Qts is 0. It must be greater than 0. Change it to a number above 0.');
  await expect(box).toHaveCSS('outline-color', PROBLEM_RED);
  await expect(qts.locator('.ui-field-note')).toHaveCount(0);

  await box.press('Tab');
  await expect(box).toHaveValue('0');
  await expect(box).toHaveCSS('outline-color', PROBLEM_RED);
  await expect(qts.getByRole('button', {name: 'Why this value is flagged'})).toHaveCount(0);
  await box.focus();
  await expect(box).toHaveValue(/^0(?:\.0+)?$/);
  await box.fill(stored);
  await box.blur();
  await expect(box).toHaveValue(stored);
  await expect(box).not.toHaveClass(/inp-bad/);
  await expect(qts.locator('.ui-field-note')).toHaveCount(0);
  await expect(dialogProblemBar(page)).toHaveCount(0);
  await expect(page.locator('.de-modal')).toBeVisible();
});
