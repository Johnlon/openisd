import {pasteNumber} from '../fixtures/numField.js';
import {expect, focusedIsModified, openAMobileProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import type {Page, TestInfo} from '@playwright/test';

/**
 * The mobile sheet's Port area rows in the Tune and What-if sheets:
 * - Stepper steps the port area.
 * - Tap on the value opens the port overlay without keyboard popping up.
 * - In Tune mode, port edits write directly to the project.
 * - In What-if mode, port edits update the What-if layer and leave the project unmodified.
 */
test.use({hasTouch: true, viewport: {width: 390, height: 844}});

async function openSheet(page: Page, type: string, mode: 'tune' | 'whatIf' = 'tune'): Promise<number> {
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
  await page.locator('.mob-tab', {hasText: 'Box'}).click();
  await page.locator('#mob-box-type').selectOption(type);
  await page.locator('.mob-tab', {hasText: 'Graph'}).click();
  const baseline = await problemCount(page);
  await page.getByRole('button', {name: mode === 'tune' ? 'Open Tune' : 'Open What-if'}).click();
  await expect(page.locator('.mob-sheet')).toBeVisible();
  return baseline;
}

async function problemCount(page: Page): Promise<number> {
  const footer = page.locator('button.problems-button:visible');
  return Number(await footer.getAttribute('data-count'));
}

const cell = (page: Page, title: string) =>
  page.locator('.mob-sheet .ui-field', {has: page.locator('.ui-field-label', {hasText: new RegExp(`^${title}$`)})});

test('vented Tune: ▲ steps the port area', async ({page}) => {
  await openSheet(page, 'vented', 'tune');
  const area = cell(page, 'Port area').locator('input');
  const before = Number(await area.inputValue());
  await cell(page, 'Port area').getByTitle('Increase').tap();
  await expect.poll(async () => Number(await area.inputValue())).toBeGreaterThan(before);
});

test('vented Tune: tap on area opens port fields, edit writes to the project', async ({page}) => {
  await openSheet(page, 'vented', 'tune');
  const area = cell(page, 'Port area').locator('input');
  const before = Number(await area.inputValue());

  await area.tap();
  const port = page.getByRole('dialog', {name: 'Port'});
  await expect(port).toBeVisible();
  await expect(area).not.toBeFocused();
  for (const label of ['Number of Vents', 'Shape', 'End Correction', 'Vent diameter', 'Vent length']) {
    await expect(port.getByText(label, {exact: true}).first()).toBeVisible();
  }

  const diameter = port.locator('.ui-field', {hasText: 'Vent diameter'}).locator('input');
  await diameter.fill('8');
  await diameter.blur();
  await port.getByRole('button', {name: 'Close'}).tap();

  await expect(port).toHaveCount(0);
  await expect.poll(async () => Number(await area.inputValue())).toBeGreaterThan(before);

  // Close sheet: project is still modified
  await page.getByRole('button', {name: 'Close'}).tap();
  expect(await focusedIsModified(page)).toBe(true);
});

test('vented What-if: a tap opens port fields, an edit moves the area, Close returns', async ({page}) => {
  await openSheet(page, 'vented', 'whatIf');
  const area = cell(page, 'Port area').locator('input');
  const before = Number(await area.inputValue());

  await area.tap();
  const port = page.getByRole('dialog', {name: 'Port'});
  await expect(port).toBeVisible();
  await expect(area).not.toBeFocused();

  const diameter = port.locator('.ui-field', {hasText: 'Vent diameter'}).locator('input');
  await diameter.fill('8');
  await diameter.blur();
  await port.getByRole('button', {name: 'Close'}).tap();

  await expect(port).toHaveCount(0);
  await expect.poll(async () => Number(await area.inputValue())).toBeGreaterThan(before);
});

async function enterNegativePortLength(page: Page, mode: 'tune' | 'whatIf', testInfo: TestInfo) {
  const baseline = await openSheet(page, 'vented', mode);
  const footer = page.locator('button.problems-button:visible');
  expect(baseline).toBe(5);
  await expect(footer).toHaveAttribute('data-count', String(baseline));
  const before = Number(await footer.getAttribute('data-count'));
  await cell(page, 'Port area').locator('input').tap();
  const port = page.getByRole('dialog', {name: 'Port'});
  const length = port.locator('.ui-field', {hasText: 'Vent length'}).locator('input');
  expect(Number(await length.inputValue())).toBeGreaterThan(0);
  await pasteNumber(length, '-1');
  await length.press('Enter');
  await expect(length).toHaveValue(/^-1(?:\.0+)?$/);
  await expect(length).toHaveClass(/dq-root/);
  await expect(page.locator('.gmsg').first()).toContainText(/negative port length/i);
  await expect(footer).toHaveAttribute('data-count', String(before + 1));
  const screenshot = testInfo.outputPath('negtyped.png');
  await page.screenshot({path: screenshot, fullPage: true});
  await testInfo.attach('negtyped.png', {path: screenshot, contentType: 'image/png'});
  await port.getByRole('button', {name: 'Close'}).tap();
  await footer.click();
  const list = page.getByRole('dialog', {name: 'Project problems'});
  const problem = list.locator('li', {hasText: /negative port length/i});
  await expect(problem).toHaveCount(1);
  await problem.getByRole('button', {name: 'Go to'}).click();
  return {baseline, footer, length, port};
}

test('Tune: the negative port length problem goes to the Box field', async ({page}, testInfo) => {
  await enterNegativePortLength(page, 'tune', testInfo);
  const boxLength = page.locator('#mob-vent-vent-length_m');
  await expect(boxLength).toBeFocused();
  await expect(boxLength).toHaveValue(/^-1(?:\.0+)?$/);
});

test('What-if: the negative port length problem reopens the port editor and keeps the edit', async ({page}, testInfo) => {
  const {baseline, footer, length, port} = await enterNegativePortLength(page, 'whatIf', testInfo);
  await expect(length).toBeFocused();
  await expect(length).toHaveValue(/^-1(?:\.0+)?$/);
  await port.getByRole('button', {name: 'Close'}).tap();
  await page.getByRole('button', {name: 'Close', exact: true}).tap();
  await expect(page.locator('.gmsg')).toHaveCount(0);
  await expect(footer).toHaveAttribute('data-count', String(baseline));
  expect(await focusedIsModified(page)).toBe(false);
});

test('port editor: round-to-slot keeps equivalent area and slot edits recalculate length', async ({page}) => {
  await openSheet(page, 'vented', 'whatIf');
  const area = cell(page, 'Port area').locator('input');
  await area.tap();
  const port = page.getByRole('dialog', {name: 'Port'});
  const shape = port.locator('select').nth(1);
  const beforeArea = Number(await area.inputValue());
  await shape.selectOption('slotted');

  const width = port.locator('.ui-field', {hasText: 'Slot width'}).locator('input');
  const height = port.locator('.ui-field', {hasText: 'Slot height'}).locator('input');
  await expect(width).toHaveValue(/^\d+(\.\d+)?$/);
  await expect(height).toHaveValue(/^\d+(\.\d+)?$/);
  const slotArea = Number(await width.inputValue()) * Number(await height.inputValue());
  expect(Math.abs(slotArea - beforeArea)).toBeLessThanOrEqual(1);

  const length = port.locator('.ui-field', {hasText: 'Vent length'}).locator('input');
  const beforeLength = Number(await length.inputValue());
  await width.fill('1');
  await height.fill('1');
  await expect.poll(async () => Number(await length.inputValue())).toBeGreaterThan(0);
  expect(Number(await length.inputValue())).not.toBe(beforeLength);
});

test('6th-order bandpass: rear and front port-area rows each open their own port dialog', async ({page}) => {
  await openSheet(page, 'bandpass6', 'tune');
  await cell(page, 'Rear port area').locator('input').tap();
  await expect(page.getByRole('dialog', {name: 'Rear port'})).toBeVisible();
  await page.getByRole('button', {name: 'Close'}).first().tap();
  await cell(page, 'Front port area').locator('input').tap();
  await expect(page.getByRole('dialog', {name: 'Front port'})).toBeVisible();
});

test('What-if: the project is not changed by an edit made in the port fields', async ({page}) => {
  await openSheet(page, 'vented', 'whatIf');
  await cell(page, 'Port area').locator('input').tap();
  const port = page.getByRole('dialog', {name: 'Port'});
  const length = port.locator('.ui-field', {hasText: 'Vent length'}).locator('input');
  await length.fill('30');
  await length.blur();
  await port.getByRole('button', {name: 'Close'}).tap();
  await page.getByRole('button', {name: 'Close'}).tap();
  expect(await focusedIsModified(page)).toBe(false);
});
