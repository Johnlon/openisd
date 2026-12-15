import {COMPLETE_DRIVER_PROJECT_OWPR, expect, openAMobileProject, openAProject, openDriverEditor, setFocusedBoxType, test} from '../fixtures.js';
import type {BoxTypeName} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {auditScreen} from '../fixtures/screenSizeAudit.js';
import type {AuditMode} from '../fixtures/screenSizeAudit.js';
import {MAY_SCROLL_SIZES, MUST_FIT_SIZES} from '../fixtures/screenSizes.js';
import type {ScreenSize, SizeSkin} from '../fixtures/screenSizes.js';
import type {Page} from '@playwright/test';

/**
 * Screen sizes (docs/spec/SPEC_UI.md UI-5, sizes proposed in QO471). At each size in MUST_FIT_SIZES the
 * main screens show everything with no page scrollbar; at each size in MAY_SCROLL_SIZES they may scroll but
 * nothing overlaps, is cut, is out of reach or collapses to a strip. Screens are opened as a user does.
 */

const PROJECTS: readonly BoxTypeName[] = ['vented', 'box-passive-radiator'];

function modeFor(group: 'must-fit' | 'may-scroll', skin: SizeSkin): AuditMode {
  // A phone page scrolls down as a matter of course; a desktop page must not when it must fit.
  return group === 'may-scroll' ? {kind: 'may-scroll'} : {kind: 'must-fit', vertical: skin === 'desktop'};
}

async function audit(page: Page, label: string, mode: AuditMode): Promise<string[]> {
  // Loading a project can show a short-lived status message. Let it clear before checking
  // persistent controls, since the message intentionally sits above the screen content.
  await page.locator('.flash').waitFor({state: 'hidden'});
  return (await page.evaluate(auditScreen, mode)).map(fault => `${label}: ${fault}`);
}

/**
 * Opening a project raises its "Project imported" message a moment AFTER the screen is up, so waiting for the
 * message to be hidden straight away can return before it has appeared. The caller starts watching for it
 * before opening the project (so a short-lived message is never missed); this waits for it to show, then for
 * it to go, so the audit never runs while it covers the controls.
 */
async function importMessageGone(page: Page, shown: Promise<void>): Promise<void> {
  await shown;
  await expect(page.getByText(/^Project imported from/)).toBeHidden();
}

async function startDesktop(page: Page, size: ScreenSize, box: BoxTypeName): Promise<void> {
  await page.setViewportSize(size);
  await page.goto('/');
  const imported = expect(page.getByText(/^Project imported from/)).toBeVisible();
  await openAProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
  await importMessageGone(page, imported);
  await setFocusedBoxType(page, box);
}

async function startPhone(page: Page, size: ScreenSize, box: BoxTypeName): Promise<void> {
  await page.setViewportSize(size);
  await forceMobileSkin(page);
  await page.goto('/');
  const imported = expect(page.getByText(/^Project imported from/)).toBeVisible();
  await openAMobileProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
  await importMessageGone(page, imported);
  await page.locator('.mob-tab', {hasText: 'Box'}).click();
  await page.locator('#mob-box-type').selectOption(box);
}

/** How a user opens the Options dialog in each skin. */
const OPEN_OPTIONS: Readonly<Record<SizeSkin, (page: Page) => Promise<void>>> = {
  desktop: async page => {
    await page.locator('.tb-btn[title="Options"]').click();
    await page.locator('.opt-modal').waitFor();
  },
  phone: async page => {
    await page.locator('.mob-hamburger').click();
    await page.locator('.mob-menu-item', {hasText: 'Options'}).click();
    await page.locator('.mob-dlg[aria-label="Options"]').waitFor();
  },
};

function optionsAuditMode(skin: SizeSkin, mode: AuditMode): AuditMode {
  if (skin === 'desktop' && mode.kind === 'must-fit') return {...mode, verticalPane: '.opt-modal .opt-body'};
  return mode;
}

async function checkDesktopOptionsReset(page: Page, skin: SizeSkin): Promise<void> {
  if (skin !== 'desktop') return;
  const dialog = page.locator('.opt-modal');
  await dialog.getByRole('button', {name: 'Units & conventions'}).click();
  const pane = dialog.locator('.opt-body');
  await expect(pane.getByLabel('Default excursion convention')).toBeInViewport({ratio: 1});
  const reset = pane.getByRole('button', {name: /^Reset to Metric/});
  await reset.scrollIntoViewIfNeeded();
  await expect(reset).toBeInViewport({ratio: 1});
  await reset.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'OK', exact: true})).toBeInViewport({ratio: 1});
}

/** How a user opens the Driver Editor in each skin. */
const OPEN_DRIVER_EDITOR: Readonly<Record<SizeSkin, (page: Page) => Promise<void>>> = {
  desktop: openDriverEditor,
  phone: async page => {
    await page.locator('.mob-tab', {hasText: 'Driver'}).click();
    await page.getByText('Edit', {exact: true}).click();
    await page.locator('.de-body').waitFor();
  },
};

const TAB_SELECTOR: Readonly<Record<SizeSkin, string>> = {desktop: '.project-nav li', phone: '.mob-tab'};

const GROUPS = [
  {group: 'must-fit', sizes: MUST_FIT_SIZES},
  {group: 'may-scroll', sizes: MAY_SCROLL_SIZES},
] as const;

for (const {group, sizes} of GROUPS) {
  for (const skin of ['desktop', 'phone'] as const) {
    // A phone has a finger; a desktop window has a mouse, which keeps a short wide window on the desktop skin.
    test.describe(`${group} ${skin}`, () => {
    test.use({hasTouch: skin === 'phone'});
    for (const size of sizes[skin]) {
      const mode = modeFor(group, skin);
      const start = (page: Page, box: BoxTypeName) => skin === 'desktop' ? startDesktop(page, size, box) : startPhone(page, size, box);

      for (const box of PROJECTS) {
        test(`${group} ${skin} ${size.name}: ${box} project, every tab`, async ({page}) => {
          await start(page, box);
          const tabs = page.locator(TAB_SELECTOR[skin]);
          const names = (await tabs.allInnerTexts()).map(t => t.trim()).filter(t => t !== '');
          const faults: string[] = [];
          for (const name of names) {
            await tabs.filter({hasText: new RegExp(`^${name}$`)}).click();
            faults.push(...await audit(page, name, mode));
          }
          expect(faults).toEqual([]);
        });
      }

      test(`${group} ${skin} ${size.name}: Options dialog`, async ({page}) => {
        await start(page, 'vented');
        await OPEN_OPTIONS[skin](page);
        expect(await audit(page, 'Options', optionsAuditMode(skin, mode))).toEqual([]);
        await checkDesktopOptionsReset(page, skin);
      });

      test(`${group} ${skin} ${size.name}: Driver Editor`, async ({page}) => {
        await start(page, 'vented');
        await OPEN_DRIVER_EDITOR[skin](page);
        expect(await audit(page, 'Driver Editor', mode)).toEqual([]);
      });
    }
    });
  }
}
