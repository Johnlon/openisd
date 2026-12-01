import {writeFileSync} from 'node:fs';
import type {Page, TestInfo} from '@playwright/test';
import {openISDProjectSessionJsonSchema} from '../../../design/domain/openisdSchema.js';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {pasteNumber} from '../fixtures/numField.js';
import {COMPLETE_DRIVER_PROJECT_OWPR, readSampleProject} from '../fixtures/sampleProject.js';

async function screenshot(page: Page, testInfo: TestInfo, name: string): Promise<void> {
  await expect(page.locator('.flash, .mob-flash-banner')).toHaveCount(0);
  const path = testInfo.outputPath(`bigwarn-${name}.png`);
  await page.screenshot({path});
  await testInfo.attach(`bigwarn-${name}`, {path, contentType: 'image/png'});
}

for (const layout of ['desktop', 'phone', 'phone-desktop'] as const) {
  const phoneLayout = layout === 'phone';
  const touch = layout !== 'desktop';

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

    test('one problem is prominent in the viewport and the chart takes you to its field', async ({page}, testInfo) => {
      await openProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
      await openVented(page);
      const field = lengthField(page);
      const indicator = page.locator('button.problems-button:visible');
      await expect(indicator).toHaveText('0 problems');
      await pasteNumber(field, '-1');
      await field.blur();
      await expect(indicator).toHaveAccessibleName('1 error');
      await expect(indicator).toHaveAttribute('data-severity', 'error');
      await expect(indicator).toBeInViewport({ratio: 1});
      await expect(indicator).toHaveCSS('font-size', '15px');
      await expect(indicator).toHaveCSS('font-weight', '700');
      await expect(indicator).toHaveCSS('color', 'rgb(255, 255, 255)');
      await expect(indicator).toHaveCSS('background-color', 'rgb(198, 40, 40)');
      expect((await indicator.boundingBox())!.height).toBeGreaterThanOrEqual(phoneLayout ? 44 : 36);
      const fieldRect = (await field.boundingBox())!;
      const buttonRect = (await indicator.boundingBox())!;
      expect(buttonRect.y + buttonRect.height <= fieldRect.y || fieldRect.y + fieldRect.height <= buttonRect.y).toBe(true);
      await showChart(page);
      const warning = page.locator('.gmsg').filter({hasText: /negative port length/i});
      const go = warning.getByRole('button', {name: 'Go to problem', exact: true});
      await expect(go).toBeInViewport({ratio: 1});
      await expect(warning).toHaveAttribute('data-severity', 'error');
      await screenshot(page, testInfo, `${layout}-single`);
      await go.click();
      await expect(field).toBeFocused();
      await expect(field).toHaveValue(/^-1(?:\.0+)?$/);
      await expect(page.getByRole('dialog', {name: 'Project problems'})).toHaveCount(0);
    });

    test('a warning on a drawn chart opens the list when there are several problems', async ({page}, testInfo) => {
      const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
      session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
      const path = testInfo.outputPath('several-problems.owpr');
      writeFileSync(path, JSON.stringify(session));
      await openProject(page, path);
      await showChart(page);

      const indicator = page.getByRole('button', {name: '1 error - 5 notes', exact: true});
      await expect(indicator).toBeInViewport({ratio: 1});
      const warning = page.locator('.gwarn').filter({hasText: /negative port length/i});
      await expect(warning.getByRole('button', {name: /view problems/i})).toBeInViewport({ratio: 1});
      await expect(warning.locator('.gwarn-text')).toHaveCSS('font-size', '14px');
      await screenshot(page, testInfo, `${layout}-chart`);
      await expect(page.getByTitle("Show this chart's data as a table, to copy or download as CSV")).toBeVisible();
      await warning.locator('.gwarn-text').click();
      const list = page.getByRole('dialog', {name: 'Project problems'});
      await expect(list).toBeVisible();
      await expect(list.locator('li').first()).toHaveAttribute('data-severity', 'error');
      await expect(list.locator('li[data-severity="note"]')).toHaveCount(5);
      await screenshot(page, testInfo, `${layout}-list`);
      await list.locator('li', {hasText: /negative port length/i}).getByRole('button', {name: 'Go to'}).click();
      await expect(lengthField(page)).toBeFocused();
    });

    test('small disagreements stay on the fields and a large mismatch warns on the chart', async ({page}, testInfo) => {
      await openProject(page);
      await showChart(page);
      const indicator = page.getByRole('button', {name: '5 notes', exact: true});
      await expect(indicator).toBeInViewport({ratio: 1});
      await expect(indicator).toHaveAttribute('data-severity', 'note');
      await expect(indicator).toHaveCSS('background-color', 'rgb(240, 240, 240)');
      await expect(indicator).not.toHaveAttribute('data-pulse', 'on');
      await expect(page.locator('.gwarn, .gmsg')).toHaveCount(0);
      await screenshot(page, testInfo, `${layout}-notes`);
      await indicator.click();
      const list = page.getByRole('dialog', {name: 'Project problems'});
      await list.locator('li', {hasText: /Fs differs/}).getByRole('button', {name: 'Go to'}).click();
      const field = page.locator('.de-modal input:focus');
      await expect(field).toHaveAttribute('data-dq-severity', 'note');
      const mark = page.locator('.de-modal .ui-field-dq-btn[data-severity="note"]').first();
      await expect(mark).toHaveCSS('color', 'rgb(102, 102, 102)');

      const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
      session.saved.driverEmbedding.device.specs.woofer.Fs_hz = {state: 'E', value: 90};
      const path = testInfo.outputPath('large-mismatch.owpr');
      writeFileSync(path, JSON.stringify(session));
      await page.reload();
      await openProject(page, path);
      await showChart(page);
      const warning = page.locator('.gwarn[data-severity="caution"]');
      await expect(warning).toContainText(/differs/);
      await expect(warning).toHaveCSS('background-color', 'rgb(255, 244, 216)');
      const cautionIndicator = page.locator('button.problems-button:visible');
      await expect(cautionIndicator).toHaveAttribute('data-severity', 'caution');
      await expect(cautionIndicator).toHaveCSS('background-color', 'rgb(226, 165, 26)');
      await expect(cautionIndicator).toHaveCSS('font-weight', '700');
      await expect(cautionIndicator).toHaveCSS('color', 'rgb(103, 68, 0)');
      await expect(cautionIndicator).not.toHaveAttribute('data-pulse', 'on');
      await screenshot(page, testInfo, `${layout}-caution`);
    });
  });
}

test('desktop: error alert shrinks, regrows after five minutes, returns for a new error, and resets on reload', async ({page}, testInfo) => {
  const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
  session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
  const errorProject = testInfo.outputPath('persistent-error.owpr');
  writeFileSync(errorProject, JSON.stringify(session));
  await page.clock.install();
  await page.setViewportSize({width: 1280, height: 800});
  await page.goto('/');
  await openAProject(page, errorProject);
  await page.locator('.project-nav li', {hasText: /^Vented$/}).click();
  const indicator = page.locator('button.problems-button:visible');
  await expect(indicator).toHaveAttribute('data-severity', 'error');
  await expect(indicator).toHaveAttribute('data-pulse', 'on');
  await expect(page.locator('.problems-control:visible')).toHaveCSS('animation-name', /^problems-pulse\b/);
  await page.getByRole('button', {name: 'Shrink problems indicator'}).click();
  await expect(indicator).toHaveCSS('background-color', 'rgb(240, 240, 240)');
  const collapsed = page.getByRole('button', {name: '1 error'});
  await expect(collapsed).toBeVisible();
  await collapsed.click();
  await expect(page.getByRole('dialog', {name: 'Project problems'})).toBeVisible();
  await page.getByRole('button', {name: 'Close project problems'}).click();
  await page.clock.runFor(5 * 60 * 1000 - 1);
  await expect(page.getByRole('button', {name: '1 error'})).toBeVisible();
  await page.clock.runFor(1);
  await expect(page.locator('button.problems-button:visible')).toHaveAttribute('data-severity', 'error');
  await expect(page.locator('button.problems-button:visible')).not.toHaveAttribute('data-pulse', 'on');

  await page.getByRole('button', {name: 'Shrink problems indicator'}).click();
  const diameter = page.locator('[id^="og-vent-diameter"]');
  await diameter.fill('-1');
  await diameter.press('Tab');
  await expect(diameter).toHaveValue('-1');
  await expect(page.locator('button.problems-button:visible')).toHaveAttribute('data-severity', 'error');
  await expect(page.locator('button.problems-button:visible')).toHaveAttribute('data-count', /[2-9]/);
  await expect(page.locator('.problems-control')).not.toHaveClass(/is-collapsed/);
  await expect(page.locator('button.problems-button:visible')).toHaveAttribute('data-pulse', 'on');
  await expect(page.getByRole('button', {name: 'Shrink problems indicator'})).toBeVisible();

  await page.reload();
  await openAProject(page, errorProject);
  await page.locator('.project-nav li', {hasText: /^Vented$/}).click();
  await expect(page.locator('button.problems-button:visible')).toHaveAttribute('data-pulse', 'on');
});

test('reduced motion keeps the error alert steady', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/');
  await openAProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
  await page.locator('.project-nav li', {hasText: /^Vented$/}).click();
  await pasteNumber(page.locator('#og-vent-length'), '-1');
  await page.locator('#og-vent-length').blur();
  const indicator = page.locator('button.problems-button:visible');
  await expect(indicator).toHaveAttribute('data-pulse', 'on');
  await expect(indicator).toHaveCSS('animation-name', 'none');
  await expect(page.locator('.problems-control:visible')).toHaveCSS('animation-name', 'none');
});
