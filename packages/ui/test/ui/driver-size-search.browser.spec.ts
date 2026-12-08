/**
 * Search by size: a size chip row filters the driver library by the maker's printed nominal size,
 * and, only where none is printed, by a class worked out from Sd. That class is for searching only,
 * so a row showing it says "from Sd" and never reads as the maker's nominal size. Both skins.
 */
import type {Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

const DERIVED_5 = '≈ 5 in (from Sd)';
const PRINTED_AND_SD_TITLE = "The maker's printed nominal size, then the size class worked out from Sd. Searching uses the maker's size.";

/** The test catalogue holds three drivers in the 5 in class: two whose maker prints a size nearest 5 in (5.5 in and
 *  5 in) and one that prints none, found by the class worked out from Sd. Each row says which its size is. */
const SIZE_5_ROWS: readonly (readonly [string, string])[] = [
  ['Dayton Audio E150HE-44', "5.5 in (maker's size) · ≈ 5 in (from Sd)"],
  ['SB Acoustics SB15BAC30-8-COAX', "5 in (maker's size) · ≈ 5 in (from Sd)"],
  ['Tang Band W5-1138SMF', DERIVED_5],
];

async function expectOnlySize5Listed(page: Page): Promise<void> {
  const rows = page.locator('.dlist .ditem:not(.my-ditem)');
  await expect(rows.first()).toBeVisible();
  await expect(rows).toHaveCount(SIZE_5_ROWS.length);
  for (const [name, label] of SIZE_5_ROWS) await expect(rows.filter({hasText: name}).locator('.dsize'), name).toHaveText(label);
}

test('desktop: the 5 in size chip narrows the library to the drivers in that size class, printed or from Sd', async ({page}) => {
  await page.goto('/');
  await openAProject(page);
  await page.locator('[title*="librar" i]').first().click();
  const all = await page.locator('.dlist .ditem:not(.my-ditem)').count();
  await page.locator('.size-row .zchip', {hasText: /^5$/}).click();
  await expectOnlySize5Listed(page);
  expect(await page.locator('.dlist .ditem:not(.my-ditem)').count()).toBeLessThan(all);
  await expect(page.locator('.filters-on-pill', {hasText: 'Size 5 in'})).toBeVisible();
  await page.locator('.filters-on .filters-clear').click();
  await expect(page.locator('.size-row .zchip.active')).toHaveCount(0);
});

test('phone: the 5 in size chip, inside Filters, narrows the library and each row says whether its size is printed or from Sd', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  await page.getByText('Select driver').click();
  await page.locator('.dl-filters-toggle').click();
  await page.locator('.size-row .zchip', {hasText: /^5$/}).click();
  await expectOnlySize5Listed(page);
  await expect(page.locator('.dl-filters-toggle')).toContainText('(1)');
});

/** The driver given a printed size here: the test catalogue's one driver that prints none. */
const UNPRINTED = 'Tang Band W5-1138SMF';
/** Gives the Tang Band row in the catalogue the test server answers with a printed 8 in size, whatever its Sd says
 *  (its Sd gives the 5 in class), so a chip found by the printed size cannot be the class from Sd. The browser loads
 *  the served catalogue itself and the row is changed in the page: a spec never fetches through the test runner
 *  (architecture/browser-specs-never-fetch-through-runner.test.ts). */
async function printNominalSizeOnUnprintedRow(page: Page): Promise<void> {
  await page.addInitScript(({name, nominalSize_cm}) => {
    const load = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const response = await load(input, init);
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (!new URL(url, location.href).pathname.endsWith('/catalogue.json') || !response.ok) return response;
      const served: unknown = await response.clone().json();
      if (typeof served !== 'object' || served === null) throw new Error('the served catalogue is not an object');
      const rows: unknown = Reflect.get(served, 'driverRows');
      if (!Array.isArray(rows)) throw new Error('the served catalogue has no driverRows');
      const driverRows = rows.map((row: unknown) =>
        typeof row === 'object' && row !== null && Reflect.get(row, 'name') === name ? {...row, nominalSize_cm} : row);
      return new Response(JSON.stringify({...served, driverRows}),
        {status: response.status, statusText: response.statusText, headers: response.headers});
    };
  }, {name: UNPRINTED, nominalSize_cm: 20.32});
}

/** The Tang Band row's size, among the rows listed. */
function unprintedSize(page: Page) {
  return page.locator('.dlist .ditem:not(.my-ditem)').filter({hasText: UNPRINTED}).locator('.dsize');
}

test('desktop: a printed nominal size is listed as printed and found by its own size chip', async ({page}) => {
  await printNominalSizeOnUnprintedRow(page);
  await page.goto('/');
  await openAProject(page);
  await page.locator('[title*="librar" i]').first().click();
  await page.locator('.size-row .zchip', {hasText: /^8$/}).click();
  const printed = unprintedSize(page);
  await expect(printed).toHaveText("8 in (maker's size) · ≈ 5 in (from Sd)");
  await expect(printed).toHaveAttribute('title', PRINTED_AND_SD_TITLE);
});

/** The size heading above the chips switches the unit and back: chips, rows and the "Filters on" line follow, and the
 *  chosen size stays chosen. */
async function expectUnitSwitches(page: Page): Promise<void> {
  const heading = page.locator('.size-row .size-heading');
  const chosen = page.locator('.size-row .zchip.active');
  const printed = unprintedSize(page);
  await expect(heading).toHaveText('Size (inches)');
  const headingBox = await heading.boundingBox();
  const chipBox = await page.locator('.size-row .zchip').first().boundingBox();
  expect(headingBox).not.toBeNull();
  expect(chipBox).not.toBeNull();
  expect(headingBox!.y + headingBox!.height, 'heading above the chips').toBeLessThanOrEqual(chipBox!.y + 0.5);
  await expect(chosen).toHaveText(['8']);

  await heading.click();
  await expect(heading).toHaveText('Size (mm)');
  await expect(page.locator('.size-row .zchip')).toHaveText(
    ['25.4', '38.1', '50.8', '63.5', '76.2', '88.9', '101.6', '127', '165.1', '203.2', '254', '304.8', '381', '457.2', '533.4']);
  await expect(chosen).toHaveText(['203.2']);
  await expect(printed).toHaveText("203.2 mm (maker's size) · ≈ 127 mm (from Sd)");
  for (const label of await page.locator('.dlist .ditem:not(.my-ditem) .dsize').allTextContents()) expect(label).not.toMatch(/ in /);

  await heading.click();
  await expect(heading).toHaveText('Size (inches)');
  await expect(chosen).toHaveText(['8']);
  await expect(printed).toHaveText("8 in (maker's size) · ≈ 5 in (from Sd)");
}

test('desktop: the size heading switches between inches and millimetres, keeping the chosen size', async ({page}) => {
  await printNominalSizeOnUnprintedRow(page);
  await page.goto('/');
  await openAProject(page);
  await page.locator('[title*="librar" i]').first().click();
  await page.locator('.size-row .zchip', {hasText: /^8$/}).click();
  await expectUnitSwitches(page);
  await page.locator('.size-row .size-heading').click();
  await expect(page.locator('.filters-on-pill', {hasText: 'Size 203.2 mm'})).toBeVisible();
});

test('phone: the size heading switches between inches and millimetres, keeping the chosen size', async ({page}) => {
  await printNominalSizeOnUnprintedRow(page);
  await openPhoneLibraryWithSize(page, {width: 390, height: 844}, '8');
  await expectUnitSwitches(page);
  await expect(page.locator('.dl-filters-toggle')).toContainText('(1)');
});

/** Rule 2 of field-layout.md: nothing is clipped. With a size chosen the filters take more room, so the list
 *  gives way (shrinks and scrolls) and the footer buttons stay whole inside the dialog and the viewport. */
async function expectFooterWholeAndListShowsARow(page: Page, dialog: string): Promise<void> {
  const frame = await page.locator(dialog).boundingBox();
  const viewport = page.viewportSize();
  expect(frame).not.toBeNull();
  expect(viewport).not.toBeNull();
  const buttons = page.locator('.driver-library .browser-footer button');
  expect(await buttons.count()).toBeGreaterThanOrEqual(2);
  for (const name of ['Add new Driver', 'Load File…']) {
    const box = await page.locator('.driver-library .browser-footer button', {hasText: name}).boundingBox();
    expect(box, name).not.toBeNull();
    expect(box!.x, `${name} left`).toBeGreaterThanOrEqual(frame!.x);
    expect(box!.y, `${name} top`).toBeGreaterThanOrEqual(frame!.y);
    expect(box!.x + box!.width, `${name} right`).toBeLessThanOrEqual(frame!.x + frame!.width + 0.5);
    expect(box!.y + box!.height, `${name} bottom in dialog`).toBeLessThanOrEqual(frame!.y + frame!.height + 0.5);
    expect(box!.y + box!.height, `${name} bottom in viewport`).toBeLessThanOrEqual(viewport!.height);
  }
  const row = await page.locator('.dlist .ditem:not(.my-ditem)').first().boundingBox();
  const list = await page.locator('.dlist').boundingBox();
  expect(row).not.toBeNull();
  expect(list).not.toBeNull();
  expect(row!.height).toBeGreaterThan(0);
  expect(row!.y + row!.height, 'first row inside the list').toBeLessThanOrEqual(list!.y + list!.height + 0.5);
}

for (const size of [{width: 1880, height: 1000}, {width: 1280, height: 720}]) {
  test(`desktop ${size.width}x${size.height}: with a size chosen the footer buttons stay inside the dialog and the list keeps a row`, async ({page}) => {
    await page.setViewportSize(size);
    await page.goto('/');
    await openAProject(page);
    await page.locator('[title*="librar" i]').first().click();
    await page.locator('.size-row .zchip', {hasText: /^5$/}).click();
    await expect(page.locator('.dlist .ditem:not(.my-ditem)')).toHaveCount(3);
    await expectFooterWholeAndListShowsARow(page, '.overlay.on .wb-modal');
  });
}

/** The dialog's short-screen behaviour belongs to this feature: the filters give way (and scroll inside themselves)
 *  so the list always shows a row or its empty state, and the footer stays in view, on any phone size. */
const PHONES = [{width: 360, height: 640}, {width: 374, height: 705}, {width: 390, height: 844}, {width: 412, height: 600}];

async function openPhoneLibraryWithSize(page: Page, size: {width: number; height: number}, chip: string): Promise<void> {
  await page.setViewportSize(size);
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  await page.getByText('Select driver').click();
  await page.locator('.dl-filters-toggle').click();
  await page.locator('.size-row .zchip', {hasText: new RegExp(`^${chip}$`)}).click();
}

for (const size of PHONES) {
  test(`phone ${size.width}x${size.height}: in millimetres with a size chosen, the footer buttons stay in view and the list keeps a row`, async ({page}) => {
    await openPhoneLibraryWithSize(page, size, '5');
    await page.locator('.size-row .size-heading').click();
    await expect(page.locator('.dlist .ditem:not(.my-ditem)')).toHaveCount(3);
    await expectFooterWholeAndListShowsARow(page, '.overlay.on .wb-modal');
  });

  test(`phone ${size.width}x${size.height}: filters open with a size chosen, the footer buttons stay in view and the list keeps a row`, async ({page}) => {
    await openPhoneLibraryWithSize(page, size, '5');
    await expect(page.locator('.dlist .ditem:not(.my-ditem)')).toHaveCount(3);
    await expectFooterWholeAndListShowsARow(page, '.overlay.on .wb-modal');
  });

  test(`phone ${size.width}x${size.height}: after reading a driver and going back, the list still keeps a row whole`, async ({page}) => {
    await openPhoneLibraryWithSize(page, size, '5');
    await page.locator('.dlist .ditem:not(.my-ditem)').first().click();
    await page.getByRole('button', {name: 'Cancel', exact: true}).click();
    await expect(page.locator('.dlist .ditem:not(.my-ditem)')).toHaveCount(3);
    await expectFooterWholeAndListShowsARow(page, '.overlay.on .wb-modal');
  });

  test(`phone ${size.width}x${size.height}: a size nothing matches shows the empty list with Clear filters in view`, async ({page}) => {
    await openPhoneLibraryWithSize(page, size, '21');
    await expect(page.locator('.dlist')).toContainText('No drivers match');
    await expect(page.locator('.dlist .filters-clear')).toBeInViewport({ratio: 1});
    const footer = await page.locator('.driver-library .browser-footer button', {hasText: 'Load File…'}).boundingBox();
    expect(footer).not.toBeNull();
    expect(footer!.y + footer!.height).toBeLessThanOrEqual(size.height);
  });
}
