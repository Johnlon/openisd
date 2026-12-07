/**
 * The driver editor's problem list names each fault once: a driver file with a bad Mmd or a negative Mcost,
 * imported in the editor, gives one line for that figure, on desktop and phone.
 */
import type {Locator, Page} from '@playwright/test';
import {editorTab, expect, openAMobileProject, openAProject, openDriverEditor, openTab, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

interface Entered {
  readonly state: 'E';
  readonly value: number;
  readonly precision: number;
}

const entered = (value: number, precision: number): Entered => ({state: 'E', value, precision});

// Readings from the AudioTechnology Flexunits 10 A 77 25 10 datasheet, Mmd left to each case.
const FIGURES: Readonly<Record<string, Entered>> = {
  Sd_m2: entered(0.0326, 0.00005), Fs_hz: entered(25, 0.5), Qes: entered(0.29, 0.005), Qms: entered(2.32, 0.005),
  Re_ohm: entered(5.5, 0.05), Vas_m3: entered(0.14, 0.0005), Cms_m_per_N: entered(0.00094, 0.000005), BL_Tm: entered(11.3, 0.05),
};

function driverFile(woofer: Readonly<Record<string, Entered>>): string {
  return JSON.stringify({
    uuid: {value: 'ccd7768b-19b5-4595-920f-1eacb79783f9'},
    brand: {value: 'AudioTechnology'}, manufacturer: {value: 'AudioTechnology'},
    model: {value: '10 A 77 25 10'}, sku: {value: '10-a-77-25-10'},
    driver_type: {value: ['woofer']},
    data_sources: {value: {manufacturer_datasheet: 'https://audiotechnology.dk/files/datasheet/10_a_77_25_10_flexunits_woofer.pdf'}},
    specs: {woofer},
  });
}

interface FaultCase {
  readonly name: string;
  readonly label: string;
  readonly figures: Readonly<Record<string, Entered>>;
}

const CASES: readonly FaultCase[] = [
  {name: 'a negative Mmd (-1 g)', label: 'Mmd', figures: {...FIGURES, Mmd_kg: entered(-0.001, 0.0005)}},
  // Above the 200 kg per m² of cone area ceiling (6.52 kg for this Sd), below the box's own 10 kg limit.
  {name: 'an Mmd too heavy for its cone (8000 g)', label: 'Mmd', figures: {...FIGURES, Mmd_kg: entered(8, 0.0005)}},
  {name: 'a negative Mcost (-1 kg/s)', label: 'Mcost', figures: {...FIGURES, Mmd_kg: entered(0.0397, 0.00005), Mcost_kg_per_s: entered(-1, 0.5)}},
];

async function openEditor(page: Page, phone: boolean): Promise<void> {
  if (phone) {
    await page.setViewportSize({width: 390, height: 844});
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
    await openTab(page, 'Driver');
    await page.getByText('Edit', {exact: true}).click();
  } else {
    await page.setViewportSize({width: 1440, height: 1000});
    await page.goto('/');
    await openAProject(page);
    await openDriverEditor(page);
  }
  await editorTab(page, 'Parameters');
}

async function importDriver(page: Page, text: string): Promise<void> {
  await page.locator('.de-modal input[type=file]').setInputFiles({
    name: 'Flexunits.owdr', mimeType: 'application/x-openisd-driver', buffer: Buffer.from(text),
  });
  await expect(page.locator('.flash-message')).toContainText('Driver imported from Flexunits.owdr');
}

/** Every line of the dialog's problem list, opened as a user opens it. */
async function problemLines(page: Page): Promise<readonly string[]> {
  const bar = page.locator('.de-modal .problem-bar');
  const list: Locator = bar.locator('.driver-problem-list');
  if (!await list.isVisible()) await bar.getByRole('button', {name: 'Show'}).click();
  await expect(list.locator('li').first()).toBeVisible();
  return (await list.locator('li').allInnerTexts()).map(text => text.trim());
}

for (const phone of [false, true]) {
  test.describe(`${phone ? 'phone' : 'desktop'} driver editor: one line per fault`, () => {
    for (const c of CASES) {
      test(`${c.name} is listed once`, async ({page}) => {
        await openEditor(page, phone);
        await importDriver(page, driverFile(c.figures));
        const lines = await problemLines(page);
        const naming = lines.filter(line => new RegExp(`\\b${c.label}\\b`).test(line));
        expect(naming, `lines naming ${c.label}, of: ${JSON.stringify(lines)}`).toHaveLength(1);
      });
    }
  });
}
