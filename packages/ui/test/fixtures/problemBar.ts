import {expect} from '@playwright/test';
import type {Locator, Page} from '@playwright/test';

/**
 * The bottom bar while the project holds an error (problem display v2): the whole bar is red and is the first
 * error's sentence. A click goes to that problem's box; with several errors a second click steps to the next.
 */
export const problemBar = (page: Page): Locator => page.locator('.problem-bar:visible:not(.de-modal .problem-bar)');
/** The red bar inside the Driver Editor dialog: the project's bar is behind the dialog, so the dialog says its own errors. */
export const dialogProblemBar = (page: Page): Locator => page.locator('.de-modal .problem-bar:visible');
/** The sentence the bar is showing. */
export const problemBarText = (page: Page): Locator => problemBar(page).locator('.problem-bar-text');
/** The red of the bar and of a problem box's outline. */
export const PROBLEM_RED = 'rgb(179, 38, 30)';
/** The amber dot by the name of a tab that holds notes. */
export const noteDot = (tab: Locator): Locator => tab.locator('.nav-note-dot, .mob-tab-note-dot, .mob-menu-note-dot');

/** The project has no error: no red bar anywhere, and nothing counts problems. */
export async function expectNoProblemBar(page: Page): Promise<void> {
  await expect(page.locator('.problem-bar')).toHaveCount(0);
  await expect(page.getByText(/\b\d+ (problems?|errors?|notes?|cautions?)\b/)).toHaveCount(0);
}

/** Clicks the bar until it has gone to the error whose sentence matches `sentence` (the bar shows the sentence it went to). */
export async function goToBarProblem(page: Page, sentence: RegExp): Promise<void> {
  const bar = problemBar(page);
  await expect(bar).toBeVisible();
  const count = Number(await bar.getAttribute('data-count'));
  for (let step = 0; step < count; step++) {
    await bar.click();
    if (sentence.test(await problemBarText(page).innerText())) return;
  }
  throw new Error(`the bar has no error matching ${String(sentence)}`);
}

/** The box is outlined in the bar's red and carries no warning triangle of its own. */
export async function expectProblemBox(box: Locator): Promise<void> {
  await expect(box).toHaveCSS('outline-color', PROBLEM_RED);
  await expect(box).toHaveCSS('outline-style', 'solid');
  await expect(box.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " ui-field ")][1]').locator('.ui-field-dq-btn')).toHaveCount(0);
}
