import {expect} from '@playwright/test';
import type {Locator, Page} from '@playwright/test';

/** The main problem line and its controls, outside the driver editor. */
export const problemBar = (page: Page): Locator => page.locator('.problem-bar:visible:not(.de-modal .problem-bar)');
/** The driver editor reports its draft problems. */
export const dialogProblemBar = (page: Page): Locator => page.locator('.de-modal .problem-bar:visible');
/** The sentence the bar is showing. */
export const problemBarText = (page: Page): Locator => problemBar(page).locator('.problem-bar-text');
/** The outline on a box containing an invalid value. */
export const PROBLEM_BAR_PAINT = {
  desktop: {background: 'color(srgb 0.941176 0.890667 0.88251)', text: 'rgb(26, 26, 26)'},
  phone: {background: 'color(srgb 0.926745 0.887059 0.875294)', text: 'rgb(27, 33, 32)'},
};
export const PROBLEM_RED = 'rgb(179, 38, 30)';
/** The amber dot by the name of a tab that holds notes. */
export const noteDot = (tab: Locator): Locator => tab.locator('.nav-note-dot, .mob-tab-note-dot, .mob-menu-note-dot');

/** The project has no error: no red bar anywhere, and nothing counts problems. */
export async function expectNoProblemBar(page: Page): Promise<void> {
  await expect(page.locator('.problem-bar')).toHaveCount(0);
  await expect(page.getByText(/\b\d+ (problems?|errors?|notes?|cautions?)\b/)).toHaveCount(0);
}

/** Goes to the box for the matching problem using the displayed sentence or Next. */
export async function goToBarProblem(page: Page, sentence: RegExp): Promise<void> {
  const bar = problemBar(page);
  await expect(bar).toBeVisible();
  const count = Number(await bar.getAttribute('data-count'));
  for (let step = 0; step < count; step++) {
    if (sentence.test(await problemBarText(page).innerText())) {
      if (step === 0) await bar.locator('.problem-bar-primary').click();
      return;
    }
    if (step + 1 < count) await bar.getByRole('button', {name: 'Next ›', exact: true}).click();
  }
  throw new Error(`the bar has no error matching ${String(sentence)}`);
}

/** The invalid box is outlined and has an explanation on its marker. */
export async function expectProblemBox(box: Locator): Promise<void> {
  await expect(box).toHaveCSS('outline-color', PROBLEM_RED);
  await expect(box).toHaveCSS('outline-style', 'solid');
  const marker = box.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " ui-field ")][1]')
    .getByRole('button', {name: 'Why this value is flagged'});
  await expect(marker).toHaveCount(1);
  await expect(marker).toHaveAttribute('title', /\S/);
}
