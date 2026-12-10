/**
 * A chart that cannot be drawn is grey and empty, and the bottom bar says why and names the field to change, instead of
 * "Fix the listed inputs" with nothing listed (QO955.c3/c4, as redrawn by problem display v2: the reason is one sentence in
 * the bar, which is on every tab, because the phone cannot show the chart and fields at the same time).
 * Desktop says "Fix: Vent length"; the phone adds the tab, "(Box tab)", and a tap on the bar goes there.
 *
 * Set SHOT_DIR to save a screenshot of each screen.
 */
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin, mobileFieldRow} from '../fixtures/mobileSkin.js';
import {fillAndCommit, PageOps, setNumField} from '../fixtures/numField.js';
import type {Locator, Page} from '@playwright/test';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {SHARED_STEPS} from '../fixtures/viewOpenShared.js';
import {driverEditor} from '../fixtures/viewOpenNavigation.js';
import type {OpenStep} from '../fixtures/viewOpenTypes.js';
import {WalkSkin, WALK_VIEWPORT} from '../fixtures/viewOpenTypes.js';
import {goToBarProblem, PROBLEM_RED, problemBar, problemBarText} from '../fixtures/problemBar.js';
import {listItemText} from '../fixtures/problemListText.js';

const shotDir = process.env['SHOT_DIR'];

/** The chart that cannot be drawn: a grey area listing what stops it. */
function panel(page: Page): Locator {
  return page.locator('.gblocked').first();
}

async function capture(page: Page, name: string): Promise<void> {
  if (shotDir === undefined) return;
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({path: `${shotDir}/${name}.png`, animations: 'disabled'});
}

/** The bar's sentence for the tuning the port cannot reach, once the chart lists the reason and the bar carries no "listed"; saves a picture when asked. */
async function fixLine(page: Page, shot: string): Promise<Locator> {
  const p = panel(page);
  await expect(p).toBeVisible();
  await expect(p.getByText(/can't reach that tuning/)).toBeVisible();
  await expect(p.locator('details')).toHaveCount(0);
  await expect(p.getByRole('button', {name: 'Show field', exact: true})).toBeVisible();
  await goToBarProblem(page, /can't reach that tuning/);
  await expect(problemBar(page)).not.toContainText(/listed/);
  await capture(page, shot);
  return problemBarText(page);
}

/** The bar went to the problem: the phone is on the Box tab, at a vent length box. */
async function expectOnBoxTab(page: Page): Promise<void> {
  await expect(page.locator('.mob-tab.active')).toHaveText(/^Box/);
  await expect(page.locator('input[id^="mob-vent-"][id$="-length_m"]:focus')).toHaveCount(1);
}

test.describe('Original skin', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/');
    await openAProject(page);
    await expect(page.getByText(/Project imported/)).toBeHidden();
  });

  test('a vented tuning the port cannot reach names Vent length', async ({page}) => {
    await new PageOps(page).setNum('#og-fb-target', '200');
    await expect(await fixLine(page, 'desktop-vented')).toHaveText(/^Can’t draw: .*can't reach that tuning.* Fix: Vent length\.$/);
  });

  test('an ABC rear tuning the port cannot reach names Vent length', async ({page}) => {
    await page.locator('#og-box-type').selectOption('abc');
    await page.locator('.project-nav li', {hasText: 'Box'}).first().click();
    await setNumField(page, 'Tuning freq (Frc)', '2000', page.locator('.tab-section.active'));
    await expect(await fixLine(page, 'desktop-abc-rear')).toHaveText(/^Can’t draw: .*can't reach that tuning.* Fix: Vent length\.$/);
  });

  test('an ABC front tuning the port cannot reach names Vent length', async ({page}) => {
    await page.locator('#og-box-type').selectOption('abc');
    await page.locator('.project-nav li', {hasText: 'Box'}).first().click();
    await setNumField(page, 'Tuning freq (Ffc)', '900', page.locator('.tab-section.active'));
    await expect(await fixLine(page, 'desktop-abc-front')).toHaveText(/^Can’t draw: .*can't reach that tuning.* Fix: Vent length\.$/);
  });
});

test.describe('Mobile skin', () => {
  test.use({viewport: PIXEL_9});

  test.beforeEach(async ({page}) => {
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
    await expect(page.getByText(/Project imported/)).toBeHidden();
  });

  test('a vented tuning the port cannot reach names Vent length and the Box tab, and goes there', async ({page}) => {
    await page.locator('.mob-tab', {hasText: 'Box'}).click();
    await page.locator('#mob-box-type').selectOption('vented');
    await fillAndCommit(mobileFieldRow(page, 'Fb').locator('input'), '200');
    await page.locator('.mob-tab', {hasText: 'Graph'}).click();
    await expect(await fixLine(page, 'phone-vented')).toHaveText(/^Can’t draw: .*can't reach that tuning.* Fix: Vent length \(Box tab\)\.$/);
    await expectOnBoxTab(page);
  });

  test('an ABC rear tuning the port cannot reach names Vent length and the Box tab, and goes there', async ({page}) => {
    await page.locator('.mob-tab', {hasText: 'Box'}).click();
    await page.locator('#mob-box-type').selectOption('abc');
    await fillAndCommit(page.locator('.ui-field', {hasText: 'Frc'}).locator('input'), '2000');
    await page.locator('.mob-tab', {hasText: 'Graph'}).click();
    await expect(await fixLine(page, 'phone-abc-rear')).toHaveText(/^Can’t draw: .*can't reach that tuning.* Fix: Vent length \(Box tab\)\.$/);
    await expectOnBoxTab(page);
  });

  test('an ABC front tuning the port cannot reach names Vent length and the Box tab, and goes there', async ({page}) => {
    await page.locator('.mob-tab', {hasText: 'Box'}).click();
    await page.locator('#mob-box-type').selectOption('abc');
    await fillAndCommit(page.locator('.ui-field', {hasText: 'Ffc'}).locator('input'), '900');
    await page.locator('.mob-tab', {hasText: 'Graph'}).click();
    await expect(await fixLine(page, 'phone-abc-front')).toHaveText(/^Can’t draw: .*can't reach that tuning.* Fix: Vent length \(Box tab\)\.$/);
    await expectOnBoxTab(page);
  });
});

const hosts = {
  [WalkSkin.Phone]: {viewport: {width: 390, height: 844}, prepare: forceMobileSkin, open: openAMobileProject},
  [WalkSkin.Desktop]: {viewport: WALK_VIEWPORT.desktop, prepare: async () => {}, open: openAProject},
};

const blockedSteps = SHARED_STEPS.filter(([, id]) => id === 'shared/graph-blocked-message');

async function importBlankDriver(page: Page, skin: WalkSkin, step: OpenStep): Promise<void> {
  const {viewport, prepare, open} = hosts[skin];
  await page.setViewportSize(viewport);
  await prepare(page);
  await page.goto('/');
  await open(page);
  await step.open(page);
}

for (const [skin, , step] of blockedSteps) {
  test(`importing a driver with no figures shows how to restore SPL on ${skin}`, async ({page}) => {
    await importBlankDriver(page, skin, step);
    await expect(panel(page)).toBeVisible();
    const rows = panel(page).locator('summary');
    await expect(rows).toHaveCount(6);
    const resonance = rows.filter({hasText: 'Fs is missing'});
    await expect(resonance).toBeVisible();
    expect(await resonance.evaluate(row => getComputedStyle(row, '::after').marginInlineStart)).toBe('0px');
    await expect(panel(page).getByRole('button', {name: 'Enter Fs', exact: true})).toHaveCount(0);
    const bar = problemBar(page);
    const sentence = problemBarText(page);
    await expect(sentence).toHaveText('Fs is blank: enter Fs or one of 5 other sets');
    await expect(sentence).toHaveCSS('font-size', '14px');
    await expect(sentence).toHaveCSS('text-align', 'left');
    await expect(bar).toBeInViewport({ratio: 1});
    await expect.poll(() => bar.evaluate(el => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])).toEqual([0, 0]);
    await expect(bar).not.toContainText(/needs|directly entered or derived|cannot be calculated yet/);
    await capture(page, `blocktext-${skin}.after`);

    await resonance.click();
    await panel(page).getByRole('button', {name: 'Enter Fs', exact: true}).click();
    const editor = page.locator('.de-modal');
    await expect(editor).toBeVisible();
    await expect(editor.locator('[data-de-tab="Parameters"]')).toBeVisible();
    await expect(editor.locator('#de-in-Fs_hz')).toBeFocused();
    const dialogBar = editor.locator('.problem-bar');
    await expect(dialogBar.getByRole('status', {name: '1 of 6', exact: true})).toBeVisible();
    await expect(dialogBar.getByRole('button', {name: /^resonance \(Fs\) is not set/})).toHaveText(
      listItemText(page, 'resonance (Fs) is not set. Enter one of:\nFs\nMms and Cms\nEBP and Qes\nη0, Qes and Vas\nRme, Qes and Mms\nQes, BL, Mms and Re'), {useInnerText: true});
    for (const key of ['Fs_hz', 'Qes', 'Qms', 'Vas_m3', 'Re_ohm', 'Sd_m2', 'BL_Tm', 'Cms_m_per_N', 'Mms_kg', 'Rms_kg_per_s']) {
      await expect(editor.locator(`#de-in-${key}`)).not.toHaveCSS('outline-color', PROBLEM_RED);
    }
    for (const key of ['Fs_hz', 'Qes', 'Qms', 'Vas_m3', 'Re_ohm', 'Sd_m2', 'BL_Tm', 'Cms_m_per_N', 'Mms_kg', 'Rms_kg_per_s']) {
      await expect(editor.locator(`[data-field-key="${key}"] .ui-field-dq-btn`)).toHaveCount(0);
    }
    const next = dialogBar.getByRole('button', {name: 'Next ›', exact: true});
    for (let index = 0; index < 5; index++) await next.click();
    await expect(editor.locator('#de-in-Sd_m2')).not.toBeFocused();
    await dialogBar.getByRole('button', {name: 'Go to', exact: true}).click();
    await expect(editor.locator('#de-in-Sd_m2')).toBeFocused();
    await expect(dialogBar.getByRole('status', {name: '6 of 6', exact: true})).toBeVisible();
    await expect(dialogBar.getByRole('button', {name: /^cone area \(Sd\) is not set/})).toHaveText(
      listItemText(page, 'cone area (Sd) is not set. Enter one of:\nSd\nDd\nVas and Cms\nVd and Xmax'), {useInnerText: true});
  });
}

const desktopStep = blockedSteps.find(([skin]) => skin === WalkSkin.Desktop)?.[2];
if (desktopStep === undefined) throw new Error('Missing desktop driver import step');

test('entering the suggested datasheet figures with Dd instead of Sd restores SPL', async ({page}) => {
  const skin = WalkSkin.Desktop;
  await importBlankDriver(page, skin, desktopStep);
  await problemBar(page).getByRole('button', {name: 'All 6 problems', exact: true}).click();
  const problems = page.getByRole('dialog', {name: 'Project problems'});
  await expect(problems.locator('.problem-list-message').filter({hasText: /^Sd is blank/}))
    .toHaveText('Sd is blank. Enter one of:\nSd\nDd\nVas and Cms\nVd and Xmax', {useInnerText: true});
  await problems.getByRole('button', {name: 'Close', exact: true}).click();
  await driverEditor(page, skin);
  const editor = page.locator('.de-modal');
  await editor.getByText('Parameters', {exact: true}).click();
  await setNumField(page, 'Fs', '37', editor);
  await setNumField(page, 'Qes', '0.4', editor);
  await setNumField(page, 'Qms', '7', editor);
  await setNumField(page, 'Vas', '30', editor);
  await setNumField(page, 'Re', '5.6', editor);
  await setNumField(page, 'Dd', '130', editor);
  await editor.getByRole('button', {name: 'OK', exact: true}).click();
  await expect(panel(page)).toBeHidden();
  await expect(page.locator('.problem-bar')).toHaveCount(0);
  await expect(page.locator('.graph-wrap canvas').first()).toBeVisible();
});
