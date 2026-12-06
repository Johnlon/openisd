import {readFileSync} from 'node:fs';
import type {Download, Page} from '@playwright/test';
import {driverEditorField, editorTab, expect, openAMobileProject, openAProject, openDriverEditor, openTab, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

function entered(value: number, precision: number) {
  return {state: 'E', value, precision};
}

// Readings from the AudioTechnology Flexunits 10 A 77 25 10 datasheet.
const figures = {
  Mmd_kg: entered(0.0397, 0.00005), Sd_m2: entered(0.0326, 0.00005),
  Fs_hz: entered(25, 0.5), Qes: entered(0.29, 0.005), Qms: entered(2.32, 0.005),
  Re_ohm: entered(5.5, 0.05), Vas_m3: entered(0.14, 0.0005),
  Cms_m_per_N: entered(0.00094, 0.000005), BL_Tm: entered(11.3, 0.05),
};

function driverFile(woofer: Record<string, ReturnType<typeof entered>>) {
  return JSON.stringify({
    uuid: {value: 'ccd7768b-19b5-4595-920f-1eacb79783f9'},
    brand: {value: 'AudioTechnology'}, manufacturer: {value: 'AudioTechnology'},
    model: {value: '10 A 77 25 10'}, sku: {value: '10-a-77-25-10'},
    driver_type: {value: ['woofer']},
    data_sources: {value: {manufacturer_datasheet: 'https://audiotechnology.dk/files/datasheet/10_a_77_25_10_flexunits_woofer.pdf'}},
    specs: {woofer},
  });
}

async function openParameters(page: Page, phone: boolean): Promise<void> {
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

async function exportOpenisd(page: Page, phone: boolean): Promise<Download> {
  const download = page.waitForEvent('download');
  const footer = page.locator('.de-footer');
  if (phone) {
    await footer.getByRole('button', {name: 'More'}).click();
    await footer.getByRole('menuitem', {name: 'Export', exact: true}).click();
  } else {
    await footer.getByRole('button', {name: 'Export', exact: true}).click();
  }
  await page.locator('.fmt-opt').filter({hasText: '.owdr'}).click();
  return download;
}

async function expectMass(page: Page, label: string, grams: RegExp, kind: 'e' | 'c' | 'n'): Promise<void> {
  const input = driverEditorField(page, label).locator('input');
  await expect(input).toHaveValue(grams);
  await expect(input).toHaveClass(new RegExp(`\\bvalue-${kind}\\b`));
}

for (const phone of [false, true]) {
  test.describe(`Mmd on ${phone ? 'phone' : 'desktop'}`, () => {
    test('loads a printed Mmd, calculates Mms and keeps Mmd entered after export and reimport', async ({page}) => {
      await page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', {value: undefined}));
      await openParameters(page, phone);
      await importDriver(page, driverFile(figures));
      await expectMass(page, 'Mmd', /^39\.70?$/, 'e');
      await expectMass(page, 'Mms', /^46\.47$/, 'c');

      const file = await exportOpenisd(page, phone);
      expect(file.suggestedFilename()).toBe('AudioTechnology 10 A 77 25 10.owdr');
      const exported = readFileSync(await file.path(), 'utf8');
      const {Mmd_kg: _mmd, ...withoutMmd} = figures;
      await importDriver(page, driverFile({...withoutMmd, Mms_kg: entered(0.043, 0.0005)}));
      await expectMass(page, 'Mmd', /^36\.23$/, 'c');
      await expectMass(page, 'Mms', /^43(\.0+)?$/, 'e');
      await importDriver(page, exported);
      await expectMass(page, 'Mmd', /^39\.70?$/, 'e');
      await expectMass(page, 'Mms', /^46\.47$/, 'c');
    });

    test('keeps a printed Mms and explains the disagreement with Mmd and Sd', async ({page}) => {
      await openParameters(page, phone);
      await importDriver(page, driverFile({...figures, Mms_kg: entered(0.043, 0.0005)}));
      await expectMass(page, 'Mms', /^43(\.0+)?$/, 'e');
      const field = driverEditorField(page, 'Mmd');
      await field.locator('.ui-field-dq-btn').click();
      await expect(field.locator('.ui-field-note')).toContainText(/Mms differs.*Using Mmd and Sd/);
    });

    for (const mass of [0, -0.001, 1]) {
      test(`shows an invalid Mmd of ${mass * 1000} g and does not derive Mms from it`, async ({page}) => {
        await openParameters(page, phone);
        await importDriver(page, driverFile({Mmd_kg: entered(mass, 0.0005), Sd_m2: entered(0.0005, 0.00005)}));
        await expectMass(page, 'Mmd', new RegExp(`^${mass * 1000}(\\.0+)?$`), 'e');
        await expectMass(page, 'Mms', /^$/, 'n');
        await expect(driverEditorField(page, 'Mmd').locator('input')).toHaveAttribute('data-dq-severity', 'error');
        await expect(page.locator('.de-modal .driver-problem-list')).toContainText('Mmd');
        // One line says it, in plain words: no engine range line, no empty subject, no limit like 4.9e-324.
        const lines = page.locator('.de-modal .driver-problem-list li').filter({hasText: 'Mmd'});
        await expect(lines).toHaveCount(1);
        await expect(lines.first()).not.toContainText(/e-\d+/);
        await expect(lines.first()).not.toContainText('physical limit');
      });
    }
  });
}
