/**
 * When a driver or project has been imported or exported, a short message says so. Opening a project file and exporting it as a WinISD .wpr each show a toast naming
 * the file, in both skins. The message wording for every path is proven in applicationIO.test.ts.
 */
import {readFileSync} from 'node:fs';
import type {Page} from '@playwright/test';
import {chartPicture, driverEditorField, editorTab, expect, expectChartDrawn, openAMobileProject, openAProject, openDriverEditor, test} from '../fixtures.js';
import {readCompleteDriverProject} from '../fixtures/sampleProject.js';

type Obj = Record<string, unknown>;
function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
/** The object found by following keys from v; fails the test if any step is not an object. */
function at(v: unknown, ...keys: string[]): Obj {
  let node = v;
  for (const key of keys) {
    if (!isObj(node)) throw new Error(`not an object before ${key}`);
    node = node[key];
  }
  if (!isObj(node)) throw new Error(`not an object at ${keys.join('.')}`);
  return node;
}
/** The stored value of an entry such as {state, value}; undefined when the entry or its value is absent. */
function valueOf(entry: unknown): unknown {
  return isObj(entry) ? entry.value : undefined;
}
function parsed(text: string): Obj {
  return at(JSON.parse(text));
}
import {forceMobileSkin, openMobileMenu} from '../fixtures/mobileSkin.js';

test.describe('import and export messages', () => {
  test('desktop: opening a project and exporting it as .wpr each say so', async ({ page }) => {
    await page.goto('/');
    await openAProject(page);
    await expect(page.locator('.flash')).toHaveText('Project imported from sample-project.owpr');

    await page.locator('.toolbar #btnExportMenu').click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.export-menu-list button', { hasText: 'Save As WinISD project (.wpr)' }).click(),
    ]);
    await expect(page.locator('.flash')).toHaveText(`Project exported as ${download.suggestedFilename()}`);
  });

  test('mobile: opening a project and exporting it as .wpr each say so', async ({ page }) => {
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
    await expect(page.getByTestId('flash-strip')).toHaveText('Project imported from sample-project.owpr');

    await openMobileMenu(page);
    await page.locator('.mob-menu-export .export-menu-trigger').click();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('.export-menu-list button', { hasText: 'Save As WinISD project (.wpr)' }).click(),
    ]);
    await expect(page.getByTestId('flash-strip')).toHaveText(`Project exported as ${download.suggestedFilename()}`);
  });
});

async function exportFile(page: Page, label: string): Promise<string> {
  await page.locator('.toolbar #btnExportMenu').click();
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', {name: label, exact: true}).click(),
  ]);
  return readFileSync(await download.path(), 'utf8');
}

async function expectBlankPowerAndChart(page: Page): Promise<void> {
  await expectChartDrawn(page);
  await page.locator('.gpanel canvas').first().hover();
  await expect(page.locator('.cursor-readout .ro-val')).toHaveText(/^-?\d+(?:\.\d+)? dB$/);
  await openDriverEditor(page);
  await editorTab(page, 'Parameters');
  await expect(page.locator('.de-modal [data-field-key="Pe_W"] input').first()).toHaveValue('');
  await page.locator('.de-footer').getByRole('button', {name: 'Cancel', exact: true}).click();
}

test('a driver file with invalid power loads and exports blank power and still draws', async ({page}) => {
  const driver = parsed(readFileSync('packages/ui/public/drivers/dayton-audio/dsa115-8.json', 'utf8'));
  at(driver, 'specs', 'woofer', 'Pe_W').value = 'bananas';
  at(driver, 'specs', 'woofer').Basket_m = {state: 'E', value: 2.38};
  await page.goto('/');
  await openAProject(page);
  await expectChartDrawn(page);
  const previousChart = await chartPicture(page);
  await page.locator('.project-nav li', {hasText: /^Driver$/}).click();
  await page.getByRole('button', {name: 'Select Driver'}).click();
  await page.locator('.driver-library input[type=file]').setInputFiles({
    name: 'invalid-power.owdr', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(driver)),
  });
  await expect(page.locator('.driver-library .preview')).toBeVisible();
  await expect(page.locator('.flash')).toContainText(/Pe_W.*left blank/i);
  await page.locator('.driver-library .use-btn').click();
  await expect.poll(() => chartPicture(page)).not.toBe(previousChart);
  await expectBlankPowerAndChart(page);

  await openDriverEditor(page);
  await editorTab(page, 'Dimensions');
  const basket = driverEditorField(page, 'Basket Diameter').getByRole('textbox');
  await expect(basket).toHaveValue('2380.00');
  await basket.focus();
  await expect(page.locator('.de-modal .driver-problem-list li').first()).toHaveText('Driver: Basket Diameter: Basket diameter 2380.00 mm is outside the normal range (10.00 to 610.00 mm).');
  await page.locator('.de-footer').getByRole('button', {name: 'Cancel', exact: true}).click();

  const savedWoofer = at(parsed(await exportFile(page, 'Export OpenISD Driver (.owdr)')), 'specs', 'woofer');
  expect(valueOf(savedWoofer.Pe_W)).toBeUndefined();
  expect(at(savedWoofer, 'Basket_m').value).toBe(2.38);
});

test('a project file with invalid driver power loads and exports blank power and still draws', async ({page}) => {
  // Use the download fallback so the saved bytes can be read without a native file picker.
  await page.addInitScript(() => Reflect.deleteProperty(window, 'showSaveFilePicker'));
  const project = parsed(readCompleteDriverProject().toString());
  at(project, 'saved', 'driverEmbedding', 'device', 'specs', 'woofer', 'Pe_W').value = 'bananas';
  at(project, 'saved', 'box', 'vented', 'vent').width_m = 'bananas';
  await page.goto('/');
  await page.locator('.original-root input[type=file]').setInputFiles({
    name: 'invalid-power.owpr', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.locator('.project-nav')).toBeVisible();
  const diagnostics = page.locator('.dg');
  const blanked = diagnostics.getByText(/^Left blank:/);
  await expect(blanked).toContainText('saved.driverEmbedding.device.specs.woofer.Pe_W');
  await expect(blanked).toContainText('saved.box.vented.vent.width_m');
  await diagnostics.locator('.dg-x').click();
  await expectBlankPowerAndChart(page);
  const saved = parsed(await exportFile(page, 'Save As OpenISD project (.owpr)'));
  expect(valueOf(at(saved, 'saved', 'driverEmbedding', 'device', 'specs', 'woofer').Pe_W)).toBeUndefined();
  expect(at(saved, 'saved', 'box', 'vented', 'vent').width_m).toBeNull();
});
