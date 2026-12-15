import {clearWithKeyboard} from '../fixtures/numField.js';
import {expectProblemBox, goToBarProblem} from '../fixtures/problemBar.js';
/**
 * The mobile Box tab. The FIELD WIRING itself (what a box-type change or a volume edit means)
 * is proven once, in `packages/ui/test/hooks/boxFields.test.ts`'s `createSelectedBox`/
 * `createBoxVolume` suites — the same functions this tab calls. These specs prove the UI is
 * correctly WIRED to that shared logic, not that the logic itself is correct.
 *
 * The sample fixture (`SAMPLE_PROJECT_OWPR`) opens as a VENTED box with no T/S params entered —
 * its own default, unrelated to this tab. Tests that care which box type is active select it
 * explicitly rather than assuming sealed.
 *
 * The alignment sheet and the box-losses sheet opened from this tab are `mobile-alignment-popup`
 * and `mobile-box-losses-popup`.
 */
import {COMPLETE_DRIVER_PROJECT_OWPR, expect, openAMobileProject, renameFocusedProject, setFocusedBoxType, test} from '../fixtures.js';
import type {Page} from '@playwright/test';
import {forceMobileSkin, mobileFieldRow, tapMobileMenuItem} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';

test.beforeEach(async ({ appPage: page }) => {
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
});

function volumeInput(page: Page) {
  return mobileFieldRow(page, 'Vb').locator('input').first();
}

test.describe('MobileBoxTab', () => {
  test('alignment and box-loss links stay on one line without overrunning their mobile row', async ({appPage: page}) => {
    await page.locator('#mob-box-type').selectOption('sealed');
    const links = page.locator('.mob-clinks').filter({has: page.locator('.mob-clink', {hasText: 'Choose alignment'})}).first();
    await expect(links).toBeVisible();

    for (const width of [320, PIXEL_9.width]) {
      await page.setViewportSize({width, height: PIXEL_9.height});
      const layout = await links.evaluate(root => {
        const bounds = root.getBoundingClientRect();
        return [...root.querySelectorAll<HTMLButtonElement>('.mob-clink')].map(button => {
          const rect = button.getBoundingClientRect();
          return {
            label: button.textContent?.trim(),
            whiteSpace: getComputedStyle(button).whiteSpace,
            textFits: button.scrollWidth <= button.clientWidth,
            staysInRow: rect.top >= bounds.top && rect.bottom <= bounds.bottom + 0.5,
          };
        });
      });

      expect(layout.map(item => item.label)).toEqual(['Choose alignment…', 'Box losses (Qa, Ql, Qp)…']);
      for (const item of layout) {
        expect(item.whiteSpace, `${item.label} should not wrap at ${width}px`).toBe('nowrap');
        expect(item.textFits, `${item.label} text should fit at ${width}px without clipping`).toBe(true);
        expect(item.staysInRow, `${item.label} should stay inside its row at ${width}px`).toBe(true);
      }
    }
  });

  // The Vb row and the Fb row put the box, ▲▼
  // and unit at the same x.
  test('the Vb row lines up with the Fb row below it', async ({ appPage: page }) => {
    const edges = async (label: string) => {
      const row = page.locator('.mob-ui-field, .mob-field-row').filter({ hasText: label }).first();
      const box = async (sel: string) => (await row.locator(sel).first().boundingBox()) ?? { x: NaN, width: NaN };
      const input = await box('input'), up = await box('button:has-text("▲")'), unit = await box('.ui-field-unit, .mob-unit');
      return [input.x, input.x + input.width, up.x, unit.x].map(Math.round);
    };
    expect(await edges('Vb')).toEqual(await edges('Fb'));
  });

  // T211: an emptied vented volume settles to the volume
  // the current alignment gives (10.70 L for the sample's driver: the app's one default alignment,
  // C4, T726), never blank and never 0.
  test('emptying the box volume settles it to the alignment volume', async ({ appPage: page }) => {
    const input = mobileFieldRow(page, 'Vb').first().locator('input');
    await input.fill('40');
    await input.blur();
    await expect(input).toHaveValue(/^40/);
    await clearWithKeyboard(input);
    await input.blur();
    await expect(input).toHaveValue('10.70');
  });

  test('shows the box-type select, the enclosure diagram, and a volume field', async ({ appPage: page }) => {
    await expect(page.locator('#mob-box-type')).toBeVisible();
    await expect(page.locator('.mob-cpic')).toBeVisible();
    await expect(page.locator('.ui-field-label', { hasText: 'Vb' }).first()).toBeVisible();
  });

  test('a field problem takes no room from its row: the row keeps its box, has no mark, and the next field does not move', async ({ appPage: page }) => {
    await page.locator('#mob-box-type').selectOption('box-passive-radiator');
    // Vb: the radiator's own figures moved to its editor (QO946.c115), the box's volume stays on the page.
    const qms = mobileFieldRow(page, 'Vb').first();
    const next = qms.locator('xpath=following-sibling::*[contains(concat(" ", normalize-space(@class), " "), " mob-ui-field ")][1]');
    const boxOf = (row: typeof qms) => row.evaluate(el => { const r = el.getBoundingClientRect(); return {y: r.y, width: r.width, height: r.height}; });
    const qmsBefore = await boxOf(qms);
    const nextBefore = await boxOf(next);
    // 0 is typed: the box refuses a negative by key and by paste alike.
    await qms.locator('input').fill('0');
    await qms.locator('input').blur();
    // A zero volume is an error: the bar says so and the box is outlined, with no mark or note of its own in the row.
    await expectProblemBox(qms.locator('input'));
    await expect(qms.locator('.ui-field-note')).toHaveCount(0);

    expect(await boxOf(qms)).toEqual(qmsBefore);
    expect(await boxOf(next)).toEqual(nextBefore);
    // Last: the sentence the bar gives for the zero volume.
    await goToBarProblem(page, /Box volume must be greater than 0/);
  });

  test('editing the volume writes the value through to the field', async ({ appPage: page }) => {
    const input = mobileFieldRow(page, 'Vb').locator('input').first();
    await input.fill('40');
    await input.blur();
    await expect(input).toHaveValue(/40/);
  });

  test('the Qtc row shows only for a sealed box', async ({ appPage: page }) => {
    await page.locator('#mob-box-type').selectOption('sealed');
    await expect(mobileFieldRow(page, 'Qtc')).toBeVisible();
    await expect(mobileFieldRow(page, 'Fsc')).toBeVisible();

    await page.locator('#mob-box-type').selectOption('vented');
    await expect(mobileFieldRow(page, 'Qtc')).toHaveCount(0);
    // T074: the line pointing to the Vented tab is gone; the tab bar already shows that tab.
    await expect(page.locator('.mob-hint', { hasText: '"Vented" tab' })).toHaveCount(0);
  });

  // BUG_20261016_box-tab-tuning-input-missing-for-bandpass4-and-pr: every two-chamber box has an
  // enterable front-chamber tuning on the Box tab, the 4th-order bandpass included.
  test('a 4th-order bandpass Box tab takes the front chamber tuning', async ({ appPage: page }) => {
    await setFocusedBoxType(page, 'bandpass4');
    const tuning = mobileFieldRow(page, 'Ffc').locator('input').first();
    await expect(tuning).toBeEditable();
    await tuning.fill('42');
    await tuning.blur();
    await expect(tuning).toHaveValue(/^42/);
  });

  // Same flex-shrink clipping bug as the Advanced tab's scroll test (see mobile-advanced-tab).
  test('scrolls to its last button (Box losses) instead of clipping it', async ({ appPage: page }) => {
    await page.setViewportSize({ width: 412, height: 700 });
    const lastControl = page.locator('.mob-clink', { hasText: 'Box losses' });
    await lastControl.scrollIntoViewIfNeeded();
    await expect(lastControl).toBeVisible();
  });

  // 6th-order and ABC boxes showed one chamber with volume 0 on mobile.
  for (const boxType of ['bandpass4', 'bandpass6', 'abc']) {
    test(`${boxType}: the Box tab has a Front chamber volume that steps`, async ({ appPage: page }) => {
      await page.locator('#mob-box-type').selectOption(boxType);
      const panel = page.locator('.mob-csection', { has: page.locator('.mob-band-title', { hasText: 'Front chamber' }) });
      // The chamber holds its volume only; the tuning row heads the Front vent section.
      await expect(panel.locator('input')).toHaveCount(1);
      const input = panel.locator('input').first();
      const before = Number(await input.inputValue());
      await panel.locator('.num-stepper-btn').first().click();
      expect(Number(await input.inputValue())).toBeGreaterThan(before);
    });
  }

  // The box-type switch defaults matrix: for each of sealed / vented /
  // box-passive-radiator, switching to each OTHER simulatable type must "work immediately" — no
  // blank/zero volume, no missing vent/PR geometry — instead of the blank-field cascade
  // BUG_20260929_box-type-switch-leaves-volume-zero describes. The domain rule is
  // `OpenISDBox.applyStartingValues`, run by `boxType.set()`; these prove the seam from the select
  // to it. bandpass4/6/abc are a follow-up (dual-chamber geometry).
  //
  // Seeded from COMPLETE_DRIVER_PROJECT_OWPR (real Fs/Qes/Vas; the default sample has no T/S
  // params, so the guard would never fire), its box type then set through the domain.
  test.describe('switching box type', () => {
    async function startAs(page: Page, boxType: 'sealed' | 'vented' | 'box-passive-radiator'): Promise<void> {
      await openAMobileProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
      await setFocusedBoxType(page, boxType);
    }

    // Each helper starts by returning to the Box tab: they are chained within one test.
    async function expectSealedReady(page: Page): Promise<void> {
      await page.locator('.mob-tab', { hasText: 'Box' }).click();
      await page.locator('#mob-box-type').selectOption('sealed');
      await expect(volumeInput(page)).not.toHaveValue('0.00');
      await expect(volumeInput(page)).not.toHaveValue('');
    }

    async function expectVentedReady(page: Page): Promise<void> {
      await page.locator('.mob-tab', { hasText: 'Box' }).click();
      await page.locator('#mob-box-type').selectOption('vented');
      await expect(volumeInput(page)).not.toHaveValue('0.00');
      const targetTuning = mobileFieldRow(page, 'Fb').locator('input');
      await expect(targetTuning).not.toHaveValue('');
      await expect(targetTuning).not.toHaveValue('0.00');
      await expect(mobileFieldRow(page, 'Vent diameter').locator('input')).not.toHaveValue('0.00');
    }

    async function expectPassiveRadiatorReady(page: Page): Promise<void> {
      await page.locator('.mob-tab', { hasText: 'Box' }).click();
      await page.locator('#mob-box-type').selectOption('box-passive-radiator');
      await expect(volumeInput(page)).not.toHaveValue('0.00');
      // The phone shows the radiator by name, its Sd among its Key figures (QO946.c115, 12:57).
      await expect(page.locator('#mob-pr-name-btn')).toHaveText('Dummy PR');
      await expect(page.locator('#mob-pr-key-sd')).not.toHaveValue('0.00');
    }

    // eslint-disable-next-line playwright/expect-expect -- assertions live in the shared expect*Ready() helpers above
    test('from sealed, switching to vented then passive radiator both work immediately', async ({ appPage: page }) => {
      await startAs(page, 'sealed');
      await expectVentedReady(page);
      await expectPassiveRadiatorReady(page);
    });

    // eslint-disable-next-line playwright/expect-expect -- assertions live in the shared expect*Ready() helpers above
    test('from vented, switching to sealed then passive radiator both work immediately', async ({ appPage: page }) => {
      await startAs(page, 'vented');
      await expectSealedReady(page);
      await expectPassiveRadiatorReady(page);
    });

    // eslint-disable-next-line playwright/expect-expect -- assertions live in the shared expect*Ready() helpers above
    test('from passive radiator, switching to sealed then vented both work immediately', async ({ appPage: page }) => {
      await startAs(page, 'box-passive-radiator');
      await expectSealedReady(page);
      await expectVentedReady(page);
    });
  });

  // Switching between open projects (menu → open projects) must show the box type of the project
  // switched TO: the tab bar's enclosure tab and the Box tab's box type follow it (before, they showed the
  // last opened box).
  test.describe('switching project', () => {
    /** Names and types the project the beforeEach opened, then opens a second one (complete
     *  driver, so a box-type change has T/S params to compute from) and names and types that. */
    async function openTwoProjects(
      page: Page,
      first: { name: string; boxType: 'sealed' | 'vented' },
      second: { name: string; boxType: 'vented' | 'box-passive-radiator' },
    ): Promise<void> {
      await setFocusedBoxType(page, first.boxType);
      await renameFocusedProject(page, first.name);
      await openAMobileProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
      await setFocusedBoxType(page, second.boxType);
      await renameFocusedProject(page, second.name);
    }

    async function switchTo(page: Page, name: string): Promise<void> {
      await tapMobileMenuItem(page, 'Projects');
      await page.locator('.mob-project-name', { hasText: name }).click();
    }

    test('between a vented and a passive radiator project repaints the tabs and the Box tab', async ({ appPage: page }) => {
      await openTwoProjects(page, { name: 'Vented one', boxType: 'vented' }, { name: 'Radiator one', boxType: 'box-passive-radiator' });
      const tabs = page.locator('.mob-tab');
      const sections = page.locator('.mob-band-title');
      await expect(sections.filter({ hasText: /^Passive radiator$/ })).toHaveCount(1);

      await switchTo(page, 'Vented one');
      await expect(sections.filter({ hasText: /^Passive radiator$/ })).toHaveCount(0);
      await expect(sections.filter({ hasText: /^Vents$/ })).toHaveCount(1);
      await tabs.filter({ hasText: 'Box' }).click();
      await expect(page.locator('#mob-box-type')).toHaveValue('vented');

      await switchTo(page, 'Radiator one');
      await expect(sections.filter({ hasText: /^Passive radiator$/ })).toHaveCount(1);
      await expect(page.locator('#mob-box-type')).toHaveValue('box-passive-radiator');
    });

    test('while the Box tab is showing repaints it and the tab bar', async ({ appPage: page }) => {
      await openTwoProjects(page, { name: 'Vented two', boxType: 'vented' }, { name: 'Radiator two', boxType: 'box-passive-radiator' });
      const tabs = page.locator('.mob-tab');
      await tabs.filter({ hasText: 'Box' }).click();
      await expect(page.locator('#mob-box-type')).toHaveValue('box-passive-radiator');

      await switchTo(page, 'Vented two');
      await expect(page.locator('#mob-box-type')).toHaveValue('vented');
      await expect(page.locator('.mob-band-title', { hasText: /^Passive radiator$/ })).toHaveCount(0);

      await switchTo(page, 'Radiator two');
      await expect(page.locator('#mob-box-type')).toHaveValue('box-passive-radiator');
      await expect(page.locator('.mob-band-title', { hasText: /^Passive radiator$/ })).toHaveCount(1);
    });

    test('while the passive radiator section is showing leaves a page that fits the new box', async ({ appPage: page }) => {
      await openTwoProjects(page, { name: 'Vented three', boxType: 'vented' }, { name: 'Radiator three', boxType: 'box-passive-radiator' });
      await expect(page.getByText('Select PR')).toBeVisible();

      await switchTo(page, 'Vented three');
      await expect(page.getByText('Select PR')).toHaveCount(0);
      await expect(page.locator('.mob-band-title', { hasText: /^Passive radiator$/ })).toHaveCount(0);
    });

    test('from a vented project to a sealed one on the Box tab repaints it', async ({ appPage: page }) => {
      await openTwoProjects(page, { name: 'w5 sealed', boxType: 'sealed' }, { name: 'w5 vented', boxType: 'vented' });
      const tabs = page.locator('.mob-tab');
      await tabs.filter({ hasText: 'Box' }).click();
      await expect(page.locator('#mob-box-type')).toHaveValue('vented');

      await switchTo(page, 'w5 sealed');
      await expect(page.locator('#mob-box-type')).toHaveValue('sealed');
      await expect(page.locator('.mob-band-title', { hasText: /^Vents$/ })).toHaveCount(0);

      await switchTo(page, 'w5 vented');
      await expect(page.locator('#mob-box-type')).toHaveValue('vented');
      await expect(page.locator('.mob-band-title', { hasText: /^Vents$/ })).toHaveCount(1);
    });
  });
});
