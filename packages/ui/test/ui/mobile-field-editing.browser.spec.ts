import {writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {openISDProjectSessionJsonSchema} from '../../../design/domain/openisdSchema.js';
import {expect, openAMobileProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {problemBar} from '../fixtures/problemBar.js';
import {readSampleProject} from '../fixtures/sampleProject.js';

const aboveKeyboard = {width: PIXEL_9.width, height: 300};

test.use({hasTouch: true, viewport: PIXEL_9});

test('phone problem Next gives the field pane the screen while the keyboard is open', async ({page}, testInfo) => {
  const source = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
  source.saved.box.vented.vent.diameter_m = {state: 'E', value: 0};
  const path = testInfo.outputPath('zero-vent-diameter.owpr');
  writeFileSync(path, JSON.stringify(source));
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, path);
  const notice = page.getByRole('button', {name: 'Dismiss message'});
  if (await notice.isVisible()) await notice.tap();

  const bar = problemBar(page);
  const diameter = page.locator('#mob-vent-vent-diameter_m');
  const next = bar.getByRole('button', {name: 'Next ›', exact: true});
  const count = Number(await bar.getAttribute('data-count'));
  for (let step = 0; step < count; step++) {
    await next.tap();
    if (await diameter.evaluate(input => input === document.activeElement)) break;
  }
  await expect(diameter).toBeFocused({timeout: 3000});
  await page.setViewportSize(aboveKeyboard);
  await expect(page.locator('.mobile-root')).toHaveClass(/mob-keyboard-up/);
  const capture = process.env.OPENISD_FIELD_EDIT_SCREENSHOT;
  if (capture !== undefined) await page.screenshot({path: join(capture, 'field-editing.png')});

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
