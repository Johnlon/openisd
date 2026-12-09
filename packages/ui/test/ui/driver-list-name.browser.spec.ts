import type {Page} from '@playwright/test';
import {expect, test} from '../fixtures.js';
import {openTargets, startWalk, WalkSkin} from '../fixtures/viewOpen.js';

const LONG_NAME = 'Dayton Audio E150HE-44 5-1/2" DVC MMAG Extended Range Subwoofer 4 Ohms per Coil';
const PREVIOUS_MODEL = 'Dayton Audio CX120-8';

async function openDriverList(page: Page, viewId: string): Promise<void> {
  const target = openTargets().find(({view, skin}) => skin === WalkSkin.Desktop && view.id === viewId);
  if (target === undefined) throw new Error(`No desktop opening step for ${viewId}`);
  await startWalk(page, WalkSkin.Desktop);
  await target.plan.open(page);
}

const views = [
  {list: 'new project', viewId: 'desktop/projects/new/closed-box/choose-driver'},
  {list: 'driver database', viewId: 'desktop/driver/library/overview'},
];

for (const {list, viewId} of views) {
  test(`${list}: hovering a clipped driver name shows the full name in the compact list`, async ({page}) => {
    await openDriverList(page, viewId);
    const row = page.locator('.ditem').filter({hasText: LONG_NAME});
    const label = row.getByText(LONG_NAME, {exact: true});
    const hint = page.locator('.driver-name-hint');
    await expect(label).toBeVisible();
    const height = (await row.boundingBox())?.height;
    expect(await label.evaluate(el => el.scrollWidth > el.clientWidth)).toBe(true);
    await expect(hint).toBeHidden();

    await label.hover();

    await expect(hint).toBeVisible();
    await expect(hint).toHaveText(LONG_NAME);
    expect((await row.boundingBox())?.height).toBe(height);
    expect(await hint.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight)).toBe(true);
    await row.getByRole('link', {name: 'PDF', exact: true}).hover();
    await expect(hint).toBeHidden();
  });

  test(`${list}: tab focus shows the full driver name and leaves its row actions reachable`, async ({page}) => {
    await openDriverList(page, viewId);
    const row = page.locator('.ditem').filter({hasText: LONG_NAME});
    const name = row.getByRole('button', {name: LONG_NAME, exact: true});
    const hint = page.locator('.driver-name-hint');
    await page.locator('.ditem').filter({hasText: PREVIOUS_MODEL}).getByTitle('Add to favourites', {exact: true}).focus();
    await page.keyboard.press('Tab');

    await expect(name).toBeFocused();
    await expect(hint).toHaveText(LONG_NAME);
    await page.keyboard.press('Tab');
    await expect(row.getByRole('link', {name: 'PDF', exact: true})).toBeFocused();
    await expect(hint).toBeHidden();

    await row.getByTitle('Add to favourites', {exact: true}).focus();
    await page.keyboard.press('Enter');
    await expect(row.getByTitle('Remove from favourites', {exact: true})).toBeFocused();
    await name.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('.driver-library .preview')).toBeVisible();
    await expect(hint).toBeHidden();
  });
}
