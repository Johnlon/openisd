import type {Locator, Page} from '@playwright/test';
import {expect, expectChartDrawn, openAMobileProject, openAProject, setFocusedBoxType, test} from '../fixtures.js';
import {expectProblemBox, goToBarProblem, problemBar, problemBarText} from '../fixtures/problemBar.js';
import {fillAndBlur} from '../fixtures/numField.js';
import {forceMobileSkin, mobileFieldRow} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';

type Shell = 'desktop' | 'phone';

async function open(page: Page, shell: Shell): Promise<void> {
  if (shell === 'phone') {
    await page.setViewportSize(PIXEL_9);
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
  } else {
    await page.goto('/');
    await openAProject(page);
  }
}

async function openAdvanced(page: Page, shell: Shell): Promise<void> {
  if (shell === 'phone') {
    await page.locator('.mob-hamburger').click();
    await page.locator('.mob-menu-item', {hasText: 'Advanced'}).click();
  } else {
    await page.locator('.project-nav li', {hasText: /^Advanced$/}).click();
  }
}

/** The box labelled `label`: its field row on either shell. */
function row(page: Page, shell: Shell, label: string): Locator {
  return shell === 'phone' ? mobileFieldRow(page, label) : page.locator('.field', {hasText: label});
}

async function expectInside(page: Page, el: Locator): Promise<void> {
  await expect(el).toBeVisible();
  const box = (await el.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
}

/** Types `text`, then checks the box keeps it, outlined red with no mark of its own, and the bar has the sentence `note` for it. */
async function expectFlagged(page: Page, field: Locator, text: string, note: RegExp | null, goThere = true): Promise<void> {
  const input = field.locator('input').first();
  await fillAndBlur(input, text);
  await expect(input).toHaveValue(text);
  await expect(input).toHaveClass(/inp-bad/);
  await expectProblemBox(input);
  await expect(field.locator('.ui-field-note')).toHaveCount(0);
  if (note !== null) await expectBarSentence(page, note, goThere);
}

/** The bar says `note` for the problem, and fits the screen. */
async function expectBarSentence(page: Page, note: RegExp, goThere = true): Promise<void> {
  // A click on a refusal that is put right in the Options dialog opens that dialog, so the air boxes read the bar without it.
  if (goThere) await goToBarProblem(page, note);
  await expect(problemBarText(page)).toHaveText(note);
  await expectInside(page, problemBar(page));
}

/** Types `text`, then checks it is stored: no red, no refusal. */
async function expectAccepted(field: Locator, text: string): Promise<void> {
  const input = field.locator('input').first();
  await fillAndBlur(input, text);
  await expect(input).not.toHaveClass(/inp-bad/);
  expect(Number(await input.inputValue())).toBeCloseTo(Number(text), 6);
}

const AIR: readonly {readonly label: string; readonly note: RegExp; readonly odd: string}[] = [
  {label: 'Air pressure', note: /^Can.t draw: Air pressure must be greater than 0/, odd: '1000'},
  {label: 'Sound velocity', note: /^Can.t draw: Sound velocity must be greater than 0/, odd: '5'},
  {label: 'Air density', note: /^Can.t draw: Air density must be greater than 0/, odd: '0.5'},
];

/** The Box tab's Tuning freq (Frc) box: the desktop Box tab's first one (the Vents pane has another), the phone's row. */
function frcField(page: Page, shell: Shell): Locator {
  return shell === 'phone'
    ? mobileFieldRow(page, 'Frc')
    : page.locator('.field', {has: page.getByRole('textbox', {name: 'Tuning freq (Frc)'}).first()}).first();
}

const FRC_NOTE = /^Tuning freq \(Frc\) must be greater than 0$/;

for (const shell of ['desktop', 'phone'] as const) {
  test(`${shell}: air pressure, sound velocity and air density store and flag 0 with a note, refuse -1 and keep the 0, and take a value above 0`, async ({page}) => {
    await open(page, shell);
    await openAdvanced(page, shell);
    for (const {label, note, odd} of AIR) {
      const field = row(page, shell, label);
      await expect(field).toBeVisible();
      await expectFlagged(page, field, '0', note, false);
      // A negative is refused by key and by paste alike: the box keeps its 0, still flagged.
      const input = field.locator('input').first();
      await fillAndBlur(input, '-1');
      await expect(input).toHaveValue(/^0(?:\.0+)?$/);
      await expect(input).toHaveClass(/inp-bad/);
      await expectAccepted(field, odd);
    }
  });

  test(`${shell}: Frc 0 Hz on a 6th-order bandpass is stored and flagged, and 30 Hz is taken`, async ({page}) => {
    await open(page, shell);
    await setFocusedBoxType(page, 'bandpass6');
    const field = frcField(page, shell);
    await expect(field).toBeVisible();
    await expectFlagged(page, field, '0', FRC_NOTE);
    await expect(problemBar(page)).toHaveAttribute('data-count', '1');
    await expect(field.locator('input').first()).toBeFocused();
    await expectAccepted(field, '30');
  });
}

test('desktop: the chart keeps drawing using a working tuning when Frc is entered as 0 Hz', async ({page}) => {
  await open(page, 'desktop');
  await setFocusedBoxType(page, 'bandpass6');
  const field = frcField(page, 'desktop');
  await expect(field).toBeVisible();
  await expectFlagged(page, field, '0', null);
  await expectChartDrawn(page);
  await expect(field.locator('input').first()).toHaveValue('0');
  await expectBarSentence(page, FRC_NOTE);
});

test('desktop: Frc entered on the Vents tab is flagged there after an edit on Box', async ({page}) => {
  await open(page, 'desktop');
  await setFocusedBoxType(page, 'bandpass6');
  await expectFlagged(page, frcField(page, 'desktop'), '0', FRC_NOTE);
  await page.locator('.project-nav li', {hasText: /^6th Order Bandpass$/}).click();
  const field = page.locator('.field', {has: page.locator('#og-vent-tuning-rear')});
  await expectAccepted(field, '30');
  await expectFlagged(page, field, '0', FRC_NOTE);
  await expect(problemBar(page)).toHaveAttribute('data-count', '1');
  await expect(page.locator('#og-vent-tuning-rear')).toBeFocused();
});
