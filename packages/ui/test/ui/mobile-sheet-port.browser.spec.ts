import {readFileSync, writeFileSync} from 'node:fs';
import {expect, focusedIsModified, openAMobileProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import type {Locator, Page, TestInfo} from '@playwright/test';
import {expectProblemBox, goToBarProblem, problemBar, problemBarText} from '../fixtures/problemBar.js';
import {readSampleProject, writeEditedProject} from '../fixtures/sampleProject.js';

/**
 * The mobile sheet's Port area rows in the Tune and What-if sheets:
 * - Stepper steps the port area.
 * - Tap on the value opens the port overlay without keyboard popping up.
 * - In Tune mode, port edits write directly to the project.
 * - In What-if mode, port edits update the What-if layer and leave the project unmodified.
 */
test.use({hasTouch: true, viewport: {width: 390, height: 844}});

async function openSheet(page: Page, type: string, mode: 'tune' | 'whatIf' = 'tune', project?: string): Promise<void> {
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, project);
  await page.locator('.mob-tab', {hasText: 'Box'}).click();
  await page.locator('#mob-box-type').selectOption(type);
  await page.locator('.mob-tab', {hasText: 'Graph'}).click();
  await page.getByRole('button', {name: mode === 'tune' ? 'Open Tune' : 'Open What-if'}).click();
  await expect(page.locator('.mob-sheet')).toBeVisible();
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
  await expect(port.locator('.vpf-label')).toHaveText(['Number of Vents', 'End Correction', 'Shape']);
  for (const label of ['Number of Vents', 'End Correction', 'Shape', 'Vent diameter', 'Vent length']) {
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

async function openWhatIfPortCount(page: Page, testInfo: TestInfo, stated: number): Promise<Locator> {
  const fixture = new URL('../fixtures/loadedWpr/p4_vented_tuning0_len0.2.wpr', import.meta.url);
  const original = readFileSync(fixture, 'utf8');
  const file = testInfo.outputPath(`what-if-vent-count-${stated}.wpr`);
  writeFileSync(file, original.replace('[VentRear]\nNum=1', `[VentRear]\nNum=${stated}`));
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, file);
  await page.locator('.mob-tab', {hasText: 'Graph'}).click();
  await page.getByRole('button', {name: 'Open What-if'}).click();
  const area = cell(page, 'Port area').locator('input');
  await area.tap();
  const port = page.getByRole('dialog', {name: 'Port'});
  await expect(port).toBeVisible();
  return port.locator('.vpf-select').first();
}

test('What-if port editor shows 0 vents stated by an opened project', async ({page}, testInfo) => {
  await expect(await openWhatIfPortCount(page, testInfo, 0)).toHaveValue('0');
});

test('What-if port editor shows 5 vents stated by an opened project', async ({page}, testInfo) => {
  await expect(await openWhatIfPortCount(page, testInfo, 5)).toHaveValue('5');
});

/** Opens the sample project saved with a vent length of -1 cm and no tuning goal, as typing a length
 *  leaves it, then the sheet's port editor. The box refuses a negative by key and by paste alike, so a
 *  file saved elsewhere is the route a user still has. */
async function openNegativePortLength(page: Page, mode: 'tune' | 'whatIf', testInfo: TestInfo) {
  const project = writeEditedProject(testInfo.outputPath('negative-vent-length.owpr'), readSampleProject(), session => {
    session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
    delete session.saved.box.vented.chamber.tuning_goal_hz;
  });
  await openSheet(page, 'vented', mode, project);
  await cell(page, 'Port area').locator('input').tap();
  const port = page.getByRole('dialog', {name: 'Port'});
  const length = port.locator('.ui-field', {hasText: 'Vent length'}).locator('input');
  await expect(length).toHaveValue(/^-1(?:\.0+)?$/);
  await expect(length).toHaveClass(/dq-root/);
  await expect(problemBar(page)).toBeVisible();
  await expect(problemBarText(page)).toContainText(/Vent length -1\.00 cm is below zero\./);
  const screenshot = testInfo.outputPath('negative-length.png');
  await page.screenshot({path: screenshot, fullPage: true});
  await testInfo.attach('negative-length.png', {path: screenshot, contentType: 'image/png'});
  await port.getByRole('button', {name: 'Close'}).tap();
  await goToBarProblem(page, /Vent length -1\.00 cm is below zero\./);
  return {length, port};
}

test('Tune: the negative port length problem goes to the Box field', async ({page}, testInfo) => {
  await openNegativePortLength(page, 'tune', testInfo);
  const boxLength = page.locator('#mob-vent-vent-length_m');
  await expect(boxLength).toBeFocused();
  await expect(boxLength).toHaveValue(/^-1(?:\.0+)?$/);
  await expectProblemBox(boxLength);
});

test('What-if: the negative port length bar reopens the port editor and a What-if fix stays temporary', async ({page}, testInfo) => {
  const {length, port} = await openNegativePortLength(page, 'whatIf', testInfo);
  await expect(length).toBeFocused();
  await expect(length).toHaveValue(/^-1(?:\.0+)?$/);
  // The What-if field is a temporary copy: it keeps the red problem mark of its own, the project box's outline is not on it.
  await expect(length).toHaveClass(/dq-root/);
  // Put right in What-if only: the bar goes while What-if is open, and the project keeps its -1 cm after.
  await length.fill('10');
  await length.press('Enter');
  await expect(problemBar(page)).toHaveCount(0);
  await port.getByRole('button', {name: 'Close'}).tap();
  await page.getByRole('button', {name: 'Close', exact: true}).tap();
  await expect(problemBarText(page)).toContainText(/Vent length -1\.00 cm is below zero\./);
  expect(await focusedIsModified(page)).toBe(false);
});

test('port editor: round-to-slot keeps equivalent area and slot edits recalculate length', async ({page}) => {
  await openSheet(page, 'vented', 'whatIf');
  const area = cell(page, 'Port area').locator('input');
  await area.tap();
  const port = page.getByRole('dialog', {name: 'Port'});
  const shape = port.locator('.vpf-row').filter({has: page.locator('label').filter({hasText: /^Shape$/})}).locator('select');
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
