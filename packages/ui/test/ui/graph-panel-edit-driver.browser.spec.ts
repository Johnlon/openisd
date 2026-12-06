import type {Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin, mobileFieldRow} from '../fixtures/mobileSkin.js';
import {fillAndCommit, PageOps} from '../fixtures/numField.js';
import {phoneTab} from '../fixtures/viewOpenNavigation.js';
import {SHARED_STEPS} from '../fixtures/viewOpenShared.js';
import {WalkSkin, WALK_VIEWPORT} from '../fixtures/viewOpenTypes.js';
import {goToBarProblem, problemBar, problemBarText} from '../fixtures/problemBar.js';

const blockedSteps = SHARED_STEPS.filter(([, id]) => id === 'shared/graph-blocked-message');
const setUnreachableTuning = {
  [WalkSkin.Phone]: async (page: Page) => {
    await phoneTab(page, 'Box');
    await page.locator('#mob-box-type').selectOption('vented');
    await fillAndCommit(mobileFieldRow(page, 'Fb').locator('input'), '200');
    await phoneTab(page, 'Graph');
  },
  [WalkSkin.Desktop]: async (page: Page) => {
    await new PageOps(page).setNum('#og-fb-target', '200');
  },
};

for (const [skin, , step] of blockedSteps) {
  test.describe(`Blocked chart on ${skin}`, () => {
    test.use({viewport: WALK_VIEWPORT[skin]});

    test.beforeEach(async ({page}) => {
      if (skin === WalkSkin.Phone) await forceMobileSkin(page, 'window');
      await page.goto('/');
      const openProject = skin === WalkSkin.Phone ? openAMobileProject : openAProject;
      await openProject(page);
      await expect(page.getByText(/Project imported/)).toBeHidden();
    });

    test('opens the driver editor on Parameters from the bar', async ({page}) => {
      await step.open(page);
      await expect(page.locator('.gblocked').first()).toBeVisible();
      const bar = problemBar(page);
      await expect(problemBarText(page)).toHaveText('Fs is blank. Enter Fs, or Mms and Cms, or EBP and Qes, or η0, Qes and Vas, or Rme, Qes and Mms, or Qes, BL, Mms and Re.');
      await expect(bar).toBeInViewport({ratio: 1});
      await expect.poll(() => bar.evaluate(el => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])).toEqual([0, 0]);
      await bar.getByRole('button', {name: /^Fs is blank/}).click();

      const editor = page.locator('.de-modal');
      await expect(editor).toBeVisible();
      await expect(editor.locator('[data-de-tab="Parameters"]')).toBeVisible();
    });

    test('goes to the vent length, not the driver editor, when the vent length blocks the chart', async ({page}) => {
      await setUnreachableTuning[skin](page);
      await expect(page.locator('.gblocked').first()).toBeVisible();
      await goToBarProblem(page, /can't reach that tuning/);
      await expect(page.locator('.de-modal')).toHaveCount(0);
      await expect(page.locator(skin === WalkSkin.Phone ? '#mob-vent-vent-length_m' : '#og-vent-length')).toBeFocused();
    });
  });
}
