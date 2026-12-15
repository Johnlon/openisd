/**
 * Every box that takes a typed Fs keeps the decimal mark, on both skins, however an Android
 * on-screen keyboard delivers it: keydown 229 with insertText, composition, delete then retype,
 * replacing a selection. The locale is one that writes decimals with a comma.
 */
import {devices, type CDPSession, type Locator, type Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, openTab, setFocusedBoxType, driverEditorField, test, COMPLETE_DRIVER_PROJECT_OWPR} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

type Gesture = (page: Page, cdp: CDPSession, box: Locator, text: string) => Promise<void>;

async function key229(cdp: CDPSession, ch: string): Promise<void> {
  await cdp.send('Input.dispatchKeyEvent', {type: 'rawKeyDown', key: 'Unidentified', windowsVirtualKeyCode: 229});
  await cdp.send('Input.insertText', {text: ch});
  await cdp.send('Input.dispatchKeyEvent', {type: 'keyUp', key: 'Unidentified', windowsVirtualKeyCode: 229});
}

async function compose(cdp: CDPSession, text: string): Promise<void> {
  await cdp.send('Input.imeSetComposition', {text, selectionStart: text.length, selectionEnd: text.length});
}

const GESTURES: ReadonlyArray<readonly [string, Gesture]> = [
  ['keys over the selected value', async (_page, cdp, box, text) => {
    await box.press('Control+a');
    for (const ch of text) await key229(cdp, ch);
  }],
  ['backspace to empty, then keys', async (page, cdp, box, text) => {
    await box.press('End');
    for (let i = 0; i < 12; i++) await page.keyboard.press('Backspace');
    for (const ch of text) await key229(cdp, ch);
  }],
  ['one composition over the selected value', async (_page, cdp, box, text) => {
    await box.press('Control+a');
    for (let i = 1; i <= text.length; i++) await compose(cdp, text.slice(0, i));
    await cdp.send('Input.insertText', {text});
  }],
  ['a composition and commit per character', async (_page, cdp, box, text) => {
    await box.press('Control+a');
    for (const ch of text) {
      await compose(cdp, ch);
      await cdp.send('Input.insertText', {text: ch});
    }
  }],
  ['type, delete the last two, retype', async (page, cdp, box, text) => {
    await box.press('Control+a');
    for (const ch of text) await key229(cdp, ch);
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    for (const ch of text.slice(-2)) await key229(cdp, ch);
  }],
];

/** Typed text and the number it states. The last two start with the mark. */
const TYPED = [['24.8', 24.8], ['24,8', 24.8], ['.8', 0.8], [',8', 0.8]] as const;

/** Every gesture and typed text that lost the mark in this box, in words; empty when none did. */
async function lostMarks(page: Page, box: Locator): Promise<string[]> {
  await expect(box).toBeVisible();
  const cdp = await page.context().newCDPSession(page);
  const lost: string[] = [];
  for (const [name, gesture] of GESTURES) {
    for (const [text, number] of TYPED) {
      await box.click();
      await box.press('Control+a');
      await cdp.send('Input.insertText', {text: '31'});
      await box.blur();
      await box.click();
      await gesture(page, cdp, box, text);
      const typing = await box.inputValue();
      await box.blur();
      const left = await box.inputValue();
      const read = (s: string) => Number(s.replace(',', '.'));
      if (read(typing) !== number || read(left) !== number) lost.push(`${name}, "${text}": while typing "${typing}", after leaving "${left}"`);
    }
  }
  return lost;
}

const libraryBox = (page: Page, end: 'Minimum' | 'Maximum') => page.locator(`input.pnum[title="${end} Fs (Hz)"]`);

async function wizardToRadiator(page: Page, root: Locator, footer: Locator): Promise<void> {
  const next = footer.getByRole('button', {name: /Next/});
  await root.locator('.dlist .ditem').first().click();
  await next.click();
  await next.click();
  await root.locator('#np-box-type').selectOption('box-passive-radiator');
  await next.click();
}


test.describe('desktop', () => {
  test.use({locale: 'de-DE'});
  const open = async (page: Page) => {
    await page.goto('/');
    await openAProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
  };

  test('driver editor Fs', async ({page}) => {
    await open(page);
    await page.locator('.project-nav li', {hasText: 'Driver'}).click();
    await page.locator('.edit-btn[title^="Full editor for this driver"]').click();
    await page.getByRole('button', {name: 'Parameters', exact: true}).click();
    expect(await lostMarks(page, driverEditorField(page, 'Fs').locator('input').first())).toEqual([]);
  });

  test('what-if Fs', async ({page}) => {
    await open(page);
    await page.locator('.project-nav li', {hasText: 'Driver'}).click();
    await page.locator('.edit-btn', {hasText: 'What-if'}).click();
    const field = page.locator('.what-if-panel .what-if-fld').filter({has: page.locator('label', {hasText: /^Fs$/})});
    expect(await lostMarks(page, field.locator('input'))).toEqual([]);
  });

  for (const end of ['Minimum', 'Maximum'] as const) {
    test(`driver library ${end} Fs`, async ({page}) => {
      await open(page);
      await page.locator('[title*="librar" i]').first().click();
      expect(await lostMarks(page, libraryBox(page, end))).toEqual([]);
    });
  }

  test('passive radiator page and editor Fs', async ({page}) => {
    await open(page);
    await setFocusedBoxType(page, 'box-passive-radiator');
    await openTab(page, 'Passive Radiator');
    expect(await lostMarks(page, page.locator('#og-pr-fs'))).toEqual([]);
    await page.locator('#og-pr-edit').click();
    await page.getByRole('tab', {name: 'Parameters'}).click();
    expect(await lostMarks(page, page.locator('#pr-editor-fs'))).toEqual([]);
  });

  test('new project passive radiator Fs', async ({page}) => {
    await page.goto('/');
    await page.locator('.tb-btn[title*="New project"]').click();
    const root = page.locator('.overlay.open');
    await wizardToRadiator(page, root, page.locator('.overlay.open .modal-footer'));
    expect(await lostMarks(page, root.locator('#np-pr-fs'))).toEqual([]);
  });
});

test.describe('phone', () => {
  const {userAgent, viewport, deviceScaleFactor, isMobile, hasTouch} = devices['Pixel 7'];
  test.use({userAgent, viewport, deviceScaleFactor, isMobile, hasTouch, locale: 'de-DE'});

  test.beforeEach(async ({page}) => {
    await forceMobileSkin(page);
    await page.goto('/');
  });

  const driverTab = async (page: Page) => {
    await openAMobileProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
    await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  };

  test('driver editor Fs', async ({page}) => {
    await driverTab(page);
    await page.getByText('Edit', {exact: true}).click();
    await page.getByRole('button', {name: 'Parameters', exact: true}).click();
    expect(await lostMarks(page, driverEditorField(page, 'Fs').locator('input').first())).toEqual([]);
  });

  test('what-if Fs', async ({page}) => {
    await openAMobileProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
    await page.locator('.mob-tab').filter({hasText: /^Graph$/}).click();
    await page.getByRole('button', {name: 'Open What-if', exact: true}).click();
    const field = page.locator('.mob-sheet label', {hasText: /^Fs$/}).locator('..');
    expect(await lostMarks(page, field.locator('input').first())).toEqual([]);
  });

  for (const end of ['Minimum', 'Maximum'] as const) {
    test(`driver library ${end} Fs`, async ({page}) => {
      await driverTab(page);
      await page.getByText('Select driver').click();
      await page.locator('.dl-filters-toggle').click();
      const box = libraryBox(page, end);
      expect(await lostMarks(page, box)).toEqual([]);
    });
  }

  test('passive radiator editor Fs', async ({page}) => {
    await openAMobileProject(page, COMPLETE_DRIVER_PROJECT_OWPR);
    await page.locator('.mob-tab', {hasText: 'Box'}).click();
    await page.locator('#mob-box-type').selectOption('box-passive-radiator');
    await page.locator('#mob-pr-edit').click();
    await page.getByRole('tab', {name: 'Parameters'}).click();
    expect(await lostMarks(page, page.locator('#pr-editor-fs'))).toEqual([]);
  });

  test('new project passive radiator Fs', async ({page}) => {
    await page.getByText('New project').click();
    const root = page.locator('.mob-np-overlay');
    await wizardToRadiator(page, root, page.locator('.mob-np-footer'));
    expect(await lostMarks(page, root.locator('#np-pr-fs'))).toEqual([]);
  });
});
