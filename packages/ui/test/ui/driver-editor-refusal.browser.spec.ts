/** Entered numeric problems survive Driver Editor tab changes and saving. */
import type {Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {COMPLETE_DRIVER_PROJECT_OWPR, ensureSampleProject} from '../fixtures/sampleProject.js';
import {dialogProblemBar, goToBarProblem, PROBLEM_RED, problemBarText} from '../fixtures/problemBar.js';

ensureSampleProject();

type Viewport = 'desktop' | 'phone';

async function openEditor(page: Page, viewport: Viewport): Promise<void> {
  if (viewport === 'phone') {
    await page.setViewportSize(PIXEL_9);
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
    await page.locator('.mob-tab', {hasText: 'Driver'}).click();
    await page.getByText('Edit', {exact: true}).click();
  } else {
    await page.goto('/');
    await openAProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
    await page.locator('.project-nav li', {hasText: 'Driver'}).click();
    await page.locator('.driver-id-row').getByRole('button', {name: 'Edit'}).click();
  }
  await expect(page.locator('.de-modal')).toBeVisible();
}

const box = (page: Page, key: string) => page.locator(`.de-modal .ui-field[data-field-key="${key}"]`).locator('input').first();
const tabButton = (page: Page, name: string) => page.locator('.de-tab', {hasText: name});

async function typeInto(page: Page, key: string, text: string): Promise<void> {
  const input = box(page, key);
  await input.click();
  await input.press('Control+a');
  await input.pressSequentially(text);
}

async function showProblemList(page: Page, viewport: Viewport): Promise<void> {
  if (viewport === 'phone') await dialogProblemBar(page).getByRole('button', {name: 'Show', exact: true}).click();
}

for (const viewport of ['desktop', 'phone'] as const) {
  test.describe(`${viewport} Driver Editor numeric problems`, () => {
    test.beforeEach(async ({page}) => { await openEditor(page, viewport); });

    test('a numeric problem keeps its text and red mark when another tab is opened and the Parameters tab is shown again', async ({page}) => {
      await typeInto(page, 'Qts', '0');
      await expect(box(page, 'Qts')).toHaveClass(/inp-bad/);
      await showProblemList(page, viewport);
      await expect(dialogProblemBar(page).locator('.driver-problem-list li').first()).toHaveText('Qts is 0. It must be greater than 0. Change it to a number above 0.');

      await tabButton(page, 'Advanced').click();
      await expect(box(page, 'Qts'), 'the other tab is really hidden, not drawn over this one').toBeHidden();
      await expect(box(page, 'Gloss')).toBeVisible();
      await expect(page.getByRole('button', {name: 'Parameters', exact: true}), 'the sentence is the bar\'s alone: the tab name carries no warning sign').toBeVisible();
      await expect(tabButton(page, 'Parameters')).not.toHaveClass(/de-tab-refused/);
      await expect(dialogProblemBar(page).locator('.driver-problem-list li').first(), 'the bar still says it on another tab').toHaveText(/^Qts is 0\./);
      await tabButton(page, 'Parameters').click();

      await expect(box(page, 'Qts')).toHaveValue(/^0(?:\.0+)?$/);
      await expect(box(page, 'Qts')).toHaveClass(/inp-bad/);
      await expect(box(page, 'Qts'), 'one red outline on the box').toHaveCSS('outline-color', PROBLEM_RED);
      await expect(page.locator('.de-modal .ui-field[data-field-key="Qts"] .ui-field-dq-btn'), 'no triangle on an error box').toHaveCount(0);
    });

    test('OK applies zero Qts and shows the resulting project problem', async ({page}) => {
      await typeInto(page, 'Qts', '0');
      await tabButton(page, 'Advanced').click();
      await page.locator('.de-footer, .de-btns').getByRole('button', {name: 'OK', exact: true}).click();
      await expect(page.locator('.de-modal')).toBeHidden();
      await goToBarProblem(page, /Qts is 0\. It must be greater than 0\./);
      await expect(box(page, 'Qts')).toHaveValue(/^0(?:\.0+)?$/);
      await expect(box(page, 'Qts')).toHaveClass(/inp-bad/);
      await expect(problemBarText(page)).toContainText(/Qts is 0\. It must be greater than 0\. Change it to a number above 0\./);
    });
  });
}
