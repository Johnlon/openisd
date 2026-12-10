import {writeFileSync} from 'node:fs';
import type {Page, TestInfo} from '@playwright/test';
import {openISDProjectSessionJsonSchema} from '../../../design/domain/openisdSchema.js';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {readCompleteDriverProject, readSampleProject, writeEditedProject} from '../fixtures/sampleProject.js';
import {expectNoProblemBar, expectProblemBox, noteDot, problemBar, problemBarText, PROBLEM_BAR_PAINT, PROBLEM_RED} from '../fixtures/problemBar.js';

/** The complete driver project saved with a vent length of -1 cm and no tuning goal, as typing a length
 *  leaves it. A negative can't be typed or pasted into that box, so it arrives the one way a user still
 *  has: a file saved elsewhere. */
function negativeVentProject(testInfo: TestInfo): string {
  return writeEditedProject(testInfo.outputPath('negative-vent-length.owpr'), readCompleteDriverProject(), session => {
    session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
    delete session.saved.box.vented.chamber.tuning_goal_hz;
  });
}

async function screenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await expect(page.locator('.flash, .mob-flash-banner')).toHaveCount(0);
  const path = testInfo.outputPath(`bigwarn-${name}.png`);
  await page.screenshot({path});
  await testInfo.attach(`bigwarn-${name}`, {path, contentType: 'image/png'});
}

for (const layout of ['desktop', 'phone', 'phone-desktop'] as const) {
  const phoneLayout = layout === 'phone';
  const touch = layout !== 'desktop';
  const paint = PROBLEM_BAR_PAINT[phoneLayout ? 'phone' : 'desktop'];

  const showChart = phoneLayout
    ? (page: Page) => page.locator('.mob-tab', {hasText: /^Graph$/}).click()
    : async () => {};
  const openProject = phoneLayout ? openAMobileProject : openAProject;
  const openVented = phoneLayout
    ? async () => {}
    : (page: Page) => page.locator('.project-nav li', {hasText: /^Vented$/}).click();
  const lengthField = (page: Page) => page.locator(phoneLayout ? '#mob-vent-vent-length_m' : '#og-vent-length');

  test.describe(layout, () => {
    test.use({hasTouch: touch, isMobile: touch, viewport: touch ? {width: 390, height: 710} : {width: 1280, height: 800}});

    test.beforeEach(async ({page}) => {
      if (phoneLayout) await forceMobileSkin(page);
      else if (touch) await page.addInitScript(() => {
        localStorage.setItem('openisd_view', JSON.stringify({ui: {splashSeen: true, skinOverride: 'original'}}));
      });
      await page.goto('/');
    });

    const driverTab = (page: Page) => page.locator(phoneLayout ? '.mob-tab' : '.project-nav li', {hasText: /^Driver$/});

    test('one problem is one prominent sentence in the viewport and the bar takes you to its field', async ({page}, testInfo) => {
      await openProject(page, negativeVentProject(testInfo));
      await openVented(page);
      const field = lengthField(page);
      const bar = problemBar(page);
      await expect(bar).toHaveCount(1);
      await expect(bar).toHaveAttribute('data-count', '1');
      await expect(problemBarText(page)).toHaveText(/^Can’t draw: Vent length -1\.00 cm is below zero\./);
      await expect(bar).toBeInViewport({ratio: 1});
      await expect(problemBarText(page)).toHaveCSS('font-weight', '400');
      await expect(bar).toHaveCSS('color', paint.text);
      await expect(bar).toHaveCSS('background-color', paint.background);
      expect(Number.parseFloat(await bar.evaluate(el => getComputedStyle(el).fontSize))).toBeGreaterThanOrEqual(14);
      expect((await bar.boundingBox())!.height).toBeGreaterThanOrEqual(phoneLayout ? 44 : 36);
      const fieldRect = (await field.boundingBox())!;
      const barRect = (await bar.boundingBox())!;
      expect(barRect.y + barRect.height <= fieldRect.y || fieldRect.y + fieldRect.height <= barRect.y).toBe(true);
      await showChart(page);
      // The chart that cannot be drawn lists the one sentence in its own area; the bar says it too, still in view on the chart's page.
      const refused = page.locator('.gblocked').first();
      await expect(refused).toBeVisible();
      await expect(refused.getByRole('button')).toHaveCount(1);
      await expect(refused.getByRole('button', {name: 'Show field', exact: true})).toBeVisible();
      await expect(refused.locator('.refused-row')).toHaveText(/^Vent length -1\.00 cm is below zero\./);
      await expect(refused.locator('details')).toHaveCount(0);
      await expect(page.locator('.gwarn, .gmsg')).toHaveCount(0);
      await expect(bar).toBeInViewport({ratio: 1});
      await expect(problemBarText(page)).toContainText(/Vent length -1\.00 cm is below zero\./);
      await screenshot(page, testInfo, `${layout}-single`);
      await bar.getByRole('button', {name: 'Go to', exact: true}).click();
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(/^-1(?:\.0+)?$/);
      await expectProblemBox(field);
      await expect(page.getByRole('dialog', {name: 'Project problems'})).toHaveCount(0);
    });

    test('an error among notes is the only thing the bar says, and the notes are a dot on their tab', async ({page}, testInfo) => {
      const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
      session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
      const path = testInfo.outputPath('several-problems.owpr');
      writeFileSync(path, JSON.stringify(session));
      await openProject(page, path);
      await showChart(page);

      const bar = problemBar(page);
      await expect(bar).toBeInViewport({ratio: 1});
      await expect(problemBarText(page)).toContainText(/Vent length -1\.00 cm is below zero\./);
      // Five notes ride with the error: none is counted, in the bar or anywhere else.
      await expect(bar).toHaveAttribute('data-count', '1');
      await expect(bar.getByRole('button', {name: 'All 1 problem', exact: true})).toBeVisible();
      await expect(page.getByText(/\b\d+ (problems?|errors?|notes?|cautions?)\b/)).toHaveText('All 1 problem');
      await expect(page.locator('.gwarn, .problems-button')).toHaveCount(0);
      await expect(noteDot(driverTab(page))).toHaveCount(1);
      await screenshot(page, testInfo, `${layout}-chart`);
      await expect(page.getByTitle("Show this chart's data as a table, to copy or download as CSV")).toBeVisible();
      await bar.getByRole('button', {name: 'Go to', exact: true}).click();
      await expect(page.getByRole('dialog', {name: 'Project problems'})).toHaveCount(0);
      await expect(lengthField(page)).toBeFocused();
    });

    test('small disagreements and a large mismatch stay on their fields: a dot on the tab, nothing on the chart or in the bar', async ({page}, testInfo) => {
      await openProject(page);
      await showChart(page);
      await expectNoProblemBar(page);
      await expect(page.locator('.gwarn, .gmsg, .gblocked')).toHaveCount(0);
      await expect(noteDot(driverTab(page))).toHaveCount(1);
      await expect(noteDot(driverTab(page))).toHaveText('');
      await screenshot(page, testInfo, `${layout}-notes`);
      await driverTab(page).click();
      // Counted once, under the driver's panel; the line opens the editor where each box carries its mark.
      const line = page.getByRole('button', {name: /5 values disagree/});
      await expect(line).toHaveCount(1);
      await line.click();
      const mark = page.locator('.de-modal .ui-field-dq-btn[data-severity="note"]').first();
      await expect(mark).toHaveCSS('color', 'rgb(102, 102, 102)');

      const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
      session.saved.driverEmbedding.device.specs.woofer.Fs_hz = {state: 'E', value: 90};
      const path = testInfo.outputPath('large-mismatch.owpr');
      writeFileSync(path, JSON.stringify(session));
      await page.reload();
      await openProject(page, path);
      await showChart(page);
      // A large mismatch is a caution, not an error: the bar stays quiet and the chart carries no banner.
      await expectNoProblemBar(page);
      await expect(page.locator('.gwarn, .gmsg')).toHaveCount(0);
      await expect(noteDot(driverTab(page))).toHaveCount(1);
      await driverTab(page).click();
      await page.getByRole('button', {name: /values disagree/}).click();
      await expect(page.locator('.de-modal .ui-field-dq-btn[data-severity="caution"]').first()).toBeVisible();
      await screenshot(page, testInfo, `${layout}-caution`);
    });
  });
}

test('desktop: the error bar cannot be dismissed, says a new error is waiting, and is back after a reload', async ({page}, testInfo) => {
  const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
  session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
  const errorProject = testInfo.outputPath('persistent-error.owpr');
  writeFileSync(errorProject, JSON.stringify(session));
  await page.setViewportSize({width: 1280, height: 800});
  await page.goto('/');
  await openAProject(page, errorProject);
  await page.locator('.project-nav li', {hasText: /^Vented$/}).click();
  const bar = problemBar(page);
  await expect(bar).toHaveAttribute('data-count', '1');
  // The list button opens details, and no control shrinks or closes the bar.
  await expect(bar.getByRole('button', {name: 'All 1 problem', exact: true})).toBeVisible();
  await expect(page.getByRole('button', {name: /shrink|dismiss|close/i}).and(page.locator('.problem-bar *'))).toHaveCount(0);
  await bar.getByRole('button', {name: 'Go to', exact: true}).click();
  await expect(bar).toBeVisible();
  await expect(page.locator('#og-vent-length')).toBeFocused();

  const diameter = page.locator('[id^="og-vent-diameter"]');
  // A second error, typed: 0 is a diameter no port can have (a negative is refused at the key).
  await diameter.fill('0');
  await diameter.press('Tab');
  await expect(diameter).toHaveValue(/^0(?:\.0+)?$/);
  await expect(bar).toHaveAttribute('data-count', /[2-9]/);
  await expect(bar.getByRole('button', {name: /^All [2-9] problems$/})).toBeVisible();
  // Next steps to the next error.
  const first = await problemBarText(page).innerText();
  await bar.getByRole('button', {name: 'Next ›', exact: true}).click();
  await expect(problemBarText(page)).not.toHaveText(first);

  await page.reload();
  await openAProject(page, errorProject);
  await page.locator('.project-nav li', {hasText: /^Vented$/}).click();
  await expect(problemBar(page)).toHaveAttribute('data-count', '1');
});

test('reduced motion lights the box the bar goes to without animating it', async ({page}, testInfo) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/');
  await openAProject(page, negativeVentProject(testInfo));
  await page.locator('.project-nav li', {hasText: /^Vented$/}).click();
  const field = page.locator('#og-vent-length');
  await expect(field).toHaveValue('-1.00');
  await page.locator('.project-nav li', {hasText: /^Box$/}).click();
  await problemBar(page).getByRole('button', {name: 'Go to', exact: true}).click();
  await expect(field).toBeFocused();
  await expect(field).toHaveCSS('animation-name', 'none');
  await expect(field).toHaveCSS('outline-color', PROBLEM_RED);
});
