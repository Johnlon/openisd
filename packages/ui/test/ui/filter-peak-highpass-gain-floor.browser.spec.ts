/** A negative Peak HP gain is kept and explained in both skins. */
import type {Locator, Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {fillAndCommit} from '../fixtures/numField.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

const NOTE = /^Gpk is below its minimum — enter a value between 0\.00 and 60\.00 dB\. A 2nd-order high-pass cannot peak below its flat level\.$/;

function gpkField(scope: Locator): Locator {
  return scope.locator('.ui-field').filter({has: scope.page().locator('label').filter({hasText: /^Gpk$/})});
}

async function expectNotClipped(page: Page, note: Locator): Promise<void> {
  await expect(note).toBeVisible();
  const box = (await note.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  expect(await note.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1)).toBe(true);
  // Not cut off by a scrolling box around it: the note itself is what shows at each of its corners.
  expect(await note.evaluate(el => {
    const r = el.getBoundingClientRect();
    return [[r.left + 2, r.top + 2], [r.right - 2, r.top + 2], [r.left + 2, r.bottom - 2], [r.right - 2, r.bottom - 2]]
      .every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
  }), 'the note shows whole, not cut off by the list around it').toBe(true);
}

/** Enters -6 with its note and then enters 0; returns the Gpk field for the caller's checks on 0. */
async function typeMinusSixThenZero(page: Page, scope: Locator): Promise<Locator> {
  const field = gpkField(scope);
  const box = field.locator('input');
  await fillAndCommit(box, '-6');
  await expect(box).toHaveValue('-6');
  await expect(box).toHaveClass(/inp-bad/);
  const note = field.locator('.ui-field-note');
  await expect(note).toHaveText(NOTE);
  await expectNotClipped(page, note);
  await expect(scope.locator('.filter-issue')).toContainText(/no curve.*-6 dB/i);
  await box.focus();
  expect(Number(await box.inputValue())).toBe(-6);
  await fillAndCommit(box, '0');
  return field;
}

test('desktop: typing -6 into a Peak HP Gpk box is stored with a note saying why; 0 is accepted', async ({page}) => {
  await page.goto('/');
  await openAProject(page);
  await page.locator('.project-nav li', {hasText: 'Filters'}).click();
  const panel = page.locator('.content-panel');
  await panel.locator('.action-btn', {hasText: '+ Peak HP'}).click();
  const gpk = await typeMinusSixThenZero(page, panel);
  await expect(gpk.locator('input')).not.toHaveClass(/inp-bad/);
  await expect(gpk.locator('.ui-field-note')).toHaveCount(0);
  await expect(panel.locator('.filter-issue')).toHaveCount(0);
});

test('phone: typing -6 into a Peak HP Gpk box is stored with a note saying why; 0 is accepted', async ({appPage: page}) => {
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
  await page.locator('.mob-tab', {hasText: 'Filters'}).click();
  await page.getByText('+ Peak HP', {exact: true}).click();
  const card = page.locator('.mob-fcard');
  const gpk = await typeMinusSixThenZero(page, card);
  await expect(gpk.locator('input')).not.toHaveClass(/inp-bad/);
  await expect(gpk.locator('.ui-field-note')).toHaveCount(0);
  await expect(card.locator('.filter-issue')).toHaveCount(0);
});
