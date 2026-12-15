import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import type {Locator, Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {myDriversJson} from '../fixtures/seedMyDrivers.js';

const driverKey = 'openisd_my_drivers';
const radiatorKey = 'openisd_my_passive_radiators';
const driverFile = {
  name: 'mx6.owdr',
  mimeType: 'application/json',
  buffer: readFileSync('packages/ui/public/drivers/dayton-audio/mx6-22.json'),
};
const original = myDriversJson([{brand: 'Bench', model: 'Original', specs: {Fs_hz: 40, Re_ohm: 6}}]);

type Fault = 'read' | 'quota' | 'denied';

const reasons: Record<Fault, string> = {
  read: 'Saved library could not be read.',
  quota: 'Browser storage is full.',
  denied: 'Browser storage could not be written.',
};

async function failNextLibraryAccess(page: Page, key: string, fault: Fault): Promise<void> {
  await page.evaluate(({key, fault}) => {
    if (fault === 'read') {
      const getItem = Storage.prototype.getItem;
      Storage.prototype.getItem = function (name) {
        if (name !== key) return getItem.call(this, name);
        Storage.prototype.getItem = getItem;
        document.body.dataset.libraryFault = fault;
        throw new Error('Simulated failed read');
      };
    } else {
      const setItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (name, value) {
        if (name !== key) return setItem.call(this, name, value);
        Storage.prototype.setItem = setItem;
        document.body.dataset.libraryFault = fault;
        throw new DOMException('Simulated failed write', fault === 'quota' ? 'QuotaExceededError' : 'SecurityError');
      };
    }
  }, {key, fault});
}

async function stored(page: Page, key: string): Promise<string | null> {
  return page.evaluate(key => localStorage.getItem(key), key);
}

type Skin = 'desktop' | 'phone';

async function openDriverLibrary(page: Page, skin: Skin): Promise<void> {
  if (skin === 'phone') {
    await page.locator('.mob-tab', {hasText: 'Driver'}).click();
    await page.getByRole('button', {name: 'Select driver'}).click();
  } else {
    await page.locator('[title*="librar" i]').first().click();
  }
  await expect(page.locator('.my-ditem')).toContainText('Bench Original');
}

async function startDrivers(page: Page, skin: Skin): Promise<void> {
  if (skin === 'phone') await forceMobileSkin(page);
  await page.goto('/');
  if (skin === 'phone') await openAMobileProject(page);
  else await openAProject(page);
  await page.evaluate(({key, raw}) => localStorage.setItem(key, raw), {key: driverKey, raw: original});
  await openDriverLibrary(page, skin);
}

async function captureCopyOutcome(page: Page, skin: Skin): Promise<void> {
  const dir = process.env.OPENISD_LIBRARY_EVIDENCE;
  if (!dir) return;
  const changed = page.locator('.de-save-failure, .flash-message').filter({hasText: /Copy not saved|Saved as a copy/});
  await expect(changed).toBeVisible();
  // The old editor closes back to the picker, which covers the shell's flash.
  // Close the picker for the picture so the flash itself is visible.
  if (!await page.locator('.de-modal').isVisible()) await page.locator('.wb-modal h2 .x').click();
  await changed.evaluate(element => {
    if (!(element instanceof HTMLElement)) return;
    if (element.classList.contains('de-save-failure')) {
      element.style.width = 'fit-content';
      element.style.outlineOffset = '-2px';
    }
    element.style.outline = '3px solid red';
  });
  await page.screenshot({path: join(dir, `${skin}.png`), animations: 'disabled'});
}

for (const skin of ['desktop', 'phone'] satisfies Skin[]) {
  test(`${skin}: refused Save as a copy keeps the draft and can be retried`, async ({page}) => {
    await startDrivers(page, skin);
    await page.locator('.my-ditem .my-edit').click();
    await page.locator('.de-tabs').getByRole('button', {name: 'General', exact: true}).click();
    await page.locator('.de-btns').getByRole('button', {name: 'OK', exact: true}).click();
    await page.locator('.save-model-input').fill('Measured');
    await page.locator('.save-confirm-btn').click();
    const before = await stored(page, driverKey);
    await failNextLibraryAccess(page, driverKey, 'quota');
    await page.locator('.save-as-copy-btn').click();

    await expect(page.locator('body')).toHaveAttribute('data-library-fault', 'quota');
    expect(await stored(page, driverKey)).toBe(before);
    await captureCopyOutcome(page, skin);
    const editor = page.locator('.de-modal');
    await expect(editor.locator('.de-save-failure')).toHaveText('Copy not saved. Browser storage is full.');
    await expect(editor.locator('.de-model')).toHaveValue('Measured');
    await expect(page.getByText('Saved as a copy to My Drivers')).toHaveCount(0);

    await editor.getByRole('button', {name: 'OK', exact: true}).click();
    await page.locator('.save-confirm-btn').click();
    await page.locator('.save-as-copy-btn').click();
    await expect(editor).toBeHidden();
    await expect(page.getByText('Saved as a copy to My Drivers')).toBeVisible();
    const after = await stored(page, driverKey);
    expect(after).toContain('Original');
    expect(after).toContain('Measured');
  });
}

type SaveAction = 'save in place' | 'rename';

async function openDriverSave(page: Page, action: SaveAction): Promise<void> {
  await startDrivers(page, 'desktop');
  await page.locator('.my-ditem .my-edit').click();
  await page.locator('.de-btns').getByRole('button', {name: 'OK', exact: true}).click();
  if (action === 'rename') await page.locator('.save-model-input').fill('Measured');
}

async function confirmDriverSave(page: Page, action: SaveAction): Promise<void> {
  await page.locator('.save-confirm-btn').click();
  if (action === 'rename') await page.locator('.rename-in-place-btn').click();
}

for (const action of ['save in place', 'rename'] satisfies SaveAction[]) {
  test(`refused driver ${action} keeps the editor open`, async ({page}) => {
    await openDriverSave(page, action);
    const before = await stored(page, driverKey);
    await failNextLibraryAccess(page, driverKey, 'quota');
    await confirmDriverSave(page, action);
    await expect(page.locator('body')).toHaveAttribute('data-library-fault', 'quota');
    expect(await stored(page, driverKey)).toBe(before);
    await expect(page.locator('.de-save-failure')).toHaveText('Driver not saved. Browser storage is full.');
  });
}

for (const fault of ['read', 'quota', 'denied'] satisfies Fault[]) {
  test(`.owdr import reports a ${fault} failure and preserves the saved drivers`, async ({page}) => {
    await startDrivers(page, 'desktop');
    const input = page.locator('.driver-library input[type=file]');
    await input.setInputFiles(driverFile);
    await page.locator('.wb-modal .cancel-btn').click();
    await expect(page.locator('.my-ditem')).toHaveCount(2);

    const before = await stored(page, driverKey);
    await failNextLibraryAccess(page, driverKey, fault);
    await input.setInputFiles(driverFile);
    await expect(page.locator('body')).toHaveAttribute('data-library-fault', fault);
    expect(await stored(page, driverKey)).toBe(before);
    await expect(page.locator('.driver-library .status.err')).toContainText('Could not import mx6.owdr');
    await expect(page.locator('.driver-library .status.err')).toContainText(reasons[fault]);
    await expect(page.locator('.wb-modal .cancel-btn')).toHaveCount(0);

    await page.reload();
    await page.locator('[title*="librar" i]').first().click();
    await expect(page.locator('.my-ditem')).toHaveCount(2);
    await expect(page.locator('.my-ditem').filter({hasText: 'Bench Original'})).toBeVisible();
    await expect(page.locator('.my-ditem').filter({hasText: 'MX6-22'})).toBeVisible();
    console.log(`Import ${fault} refusal: storage bytes matched and both driver rows survived reload.`);
  });
}

async function browseRadiators(page: Page, skin: Skin): Promise<void> {
  if (skin === 'phone') await page.getByRole('button', {name: 'Select PR'}).click();
  else await page.locator('.edit-btn[title^="Browse bundled"]').click();
}

async function editRadiator(page: Page, skin: Skin, name: string) {
  await page.locator(skin === 'phone' ? '#mob-pr-edit' : '#og-pr-edit').click();
  const editor = page.getByRole('dialog', {name: "Edit Project's Passive Radiator"});
  await editor.getByRole('tab', {name: 'General'}).click();
  await editor.locator('#pr-editor-name').fill(name);
  return editor;
}

async function copyRadiator(editor: Locator, skin: Skin): Promise<void> {
  if (skin === 'phone') {
    await editor.getByRole('button', {name: /More/}).click();
    await editor.getByRole('menuitem', {name: 'Copy to My PRs'}).click();
  } else {
    await editor.getByRole('button', {name: 'Copy to My PRs'}).click();
  }
}

async function startRadiators(page: Page, skin: Skin): Promise<Locator> {
  if (skin === 'phone') {
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
    const tab = page.locator('.mob-tab', {hasText: /^Box$/});
    await tab.click();
    await page.locator('#mob-box-type').selectOption('box-passive-radiator');
    return tab;
  }
  await page.goto('/');
  await openAProject(page);
  await page.locator('#og-box-type').selectOption('box-passive-radiator');
  const tab = page.locator('.project-nav li', {hasText: 'Passive Radiator'});
  await tab.click();
  return tab;
}

for (const skin of ['desktop', 'phone'] satisfies Skin[]) {
  for (const fault of ['read', 'quota', 'denied'] satisfies Fault[]) {
    test(`${skin}: Copy to My PRs reports a ${fault} failure and preserves Bench A`, async ({page}) => {
      const tab = await startRadiators(page, skin);
      await browseRadiators(page, skin);
      await page.locator('.pr-lib-name', {hasText: 'ND140-PR'}).first().click();

      const first = await editRadiator(page, skin, 'Bench A');
      await copyRadiator(first, skin);
      await expect(first.getByRole('status')).toContainText('Copied "Bench A"');
      await first.getByRole('button', {name: 'Cancel', exact: true}).click();

      const editor = await editRadiator(page, skin, 'Bench B');
      const before = await stored(page, radiatorKey);
      await failNextLibraryAccess(page, radiatorKey, fault);
      await copyRadiator(editor, skin);
      await expect(page.locator('body')).toHaveAttribute('data-library-fault', fault);
      expect(await stored(page, radiatorKey)).toBe(before);
      await expect(editor.getByRole('status')).toHaveText(`Copy not saved. ${reasons[fault]}`);
      await expect(editor.locator('#pr-editor-name')).toHaveValue('Bench B');
      await editor.getByRole('button', {name: 'Cancel', exact: true}).click();

      await page.reload();
      await tab.click();
      await browseRadiators(page, skin);
      await expect(page.locator('.pr-lib-name', {hasText: 'Bench A'})).toBeVisible();
      await expect(page.locator('.pr-lib-name', {hasText: 'Bench B'})).toHaveCount(0);
    });
  }
}
