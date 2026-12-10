import {writeFileSync} from 'node:fs';
import {openISDProjectSessionJsonSchema} from '../../../design/domain/openisdSchema.js';
import {expect, openAMobileProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {problemBar} from '../fixtures/problemBar.js';
import {readSampleProject} from '../fixtures/sampleProject.js';

const aboveKeyboard = {width: PIXEL_9.width, height: 300};

test.use({hasTouch: true, viewport: PIXEL_9});

test('phone problem Go to gives the field pane the screen while the keyboard is open', async ({page}, testInfo) => {
  const source = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
  source.saved.box.vented.vent.diameter_m = {state: 'E', value: 0};
  const path = testInfo.outputPath('zero-vent-diameter.owpr');
  writeFileSync(path, JSON.stringify(source));
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, path);

  const bar = problemBar(page);
  const diameter = page.locator('#mob-vent-vent-diameter_m');
  const next = bar.getByRole('button', {name: 'Next ›', exact: true});
  await expect(bar).toHaveAttribute('data-count', '3');
  await next.tap();
  await next.tap();
  await expect(bar.locator('.problem-bar-text')).toHaveText('Vent diameter must be between 0.10 and 200 cm');
  await expect(diameter).not.toBeFocused();
  await bar.getByRole('button', {name: 'Go to', exact: true}).tap();
  await expect(diameter).toBeFocused({timeout: 3000});
  await page.setViewportSize(aboveKeyboard);
  await expect(page.locator('.mobile-root')).toHaveClass(/mob-keyboard-up/);

  await expect(bar).toBeHidden();
  await expect(page.locator('.mob-topbar')).toBeHidden();
  await expect(page.locator('.mob-key-strip')).toBeHidden();
  await expect(page.locator('.mob-tabbar')).toBeHidden();
  await expect(diameter).toBeInViewport({ratio: 1});
  const content = page.locator('.mob-content');
  const bounds = await content.boundingBox();
  expect(bounds?.height).toBeGreaterThan(aboveKeyboard.height - 60);

  // Dismissing the keyboard restores the same problem, even when the input retains focus.
  await page.setViewportSize(PIXEL_9);
  await expect(diameter).toBeFocused();
  await expect(bar).toBeVisible();
  await page.setViewportSize(aboveKeyboard);
  await expect(bar).toBeHidden();

  await diameter.fill('8');
  await page.getByRole('button', {name: 'Done', exact: true}).tap();

  await expect(diameter).not.toBeFocused();
  await page.setViewportSize(PIXEL_9);
  await expect(page.locator('.mob-topbar')).toBeVisible();
  await expect(page.locator('.mob-tabbar')).toBeVisible();
  await expect(diameter).toHaveValue(/^8(?:\.0+)?$/);

  // Tapping a different field uses the same editing view. Closing the keyboard restores navigation
  // even on browsers where closing the keyboard leaves the field focused.
  const tuning = page.locator('#mob-vent-vent-tuning');
  await tuning.tap();
  await page.setViewportSize(aboveKeyboard);
  await expect(page.getByRole('button', {name: 'Done', exact: true})).toBeVisible();
  await expect(tuning).toBeInViewport({ratio: 1});
  await page.setViewportSize(PIXEL_9);
  await expect(page.getByRole('button', {name: 'Done', exact: true})).toBeHidden();
  await expect(page.locator('.mob-tabbar')).toBeVisible();
});
