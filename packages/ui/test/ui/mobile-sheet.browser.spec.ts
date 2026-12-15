/**
 * The mobile Graph page's two bottom sheets, Tune and What-if (they are
 * entirely different; one edits the project, the other is for experiments), each opened from its
 * own pull-tab, with no toggle between them:
 * - Tune writes live to the project; edits survive Close and reload.
 * - What-if edits a temporary layer; charts update live but the project is never modified.
 * - Close in What-if discards it; dragging down closes the sheet; leaving Graph ends it.
 * - The two sheets have their own fields.
 */
import {chartPicture, expect, focusedIsModified, openAMobileProject, settledChartPicture, shownBoxVolume, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import type {Locator, Page} from '@playwright/test';

async function openGraph(page: Page) {
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
  // The import's flash strip (42 px, bottom of the page) takes space from the chart for about two seconds; when it goes
  // the chart grows and is redrawn. The pictures below are taken after that, as the chart stays for the user.
  await expect(page.getByTestId('flash-strip')).toHaveCount(0);
  await page.locator('.mob-tab', { hasText: 'Graph' }).click();
  return page.locator('.mob-chart-cell .gpanel').first();
}

/** Drag `handle` to the bottom of the screen. */
async function dragToBottom(page: Page, handle: Locator) {
  const box = await handle.boundingBox();
  if (box === null) throw new Error('the drag handle is not laid out');
  const viewport = page.viewportSize();
  if (viewport === null) throw new Error('no viewport');
  const x = box.x + box.width / 2;
  await page.mouse.move(x, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(x, viewport.height - 1, { steps: 5 });
  await page.mouse.up();
}

for (const mode of ['Tune', 'What-if'] as const) {
  test(`${mode}: driver count uses the native count picker and preserves the mode's commit behaviour`, async ({page}) => {
    await openGraph(page);
    await page.getByRole('button', {name: `Open ${mode}`}).click();
    const row = page.locator('.mob-sheet .ui-field').filter({has: page.locator('.ui-field-label', {hasText: /^Drivers$/})});
    const picker = row.getByRole('combobox');
    await expect(picker).toBeVisible();
    await expect(row.locator('input,.num-stepper')).toHaveCount(0);
    expect(await picker.locator('option').evaluateAll(options => options.map(option => option.getAttribute('value')))).toEqual(Array.from({length: 64}, (_, i) => String(i + 1)));
    await picker.selectOption('4');
    await expect(picker).toHaveValue('4');
    await page.locator('.mob-sheet').getByRole('button', {name: 'Close', exact: true}).click();
    await page.getByRole('button', {name: `Open ${mode}`}).click();
    await expect(row.getByRole('combobox')).toHaveValue(mode === 'Tune' ? '4' : '1');
  });
}

test('Tune and What-if each have their own pull-tab, side by side, and no mode toggle', async ({ page }) => {
  await openGraph(page);
  const tune = page.getByRole('button', { name: 'Open Tune' });
  const whatIf = page.getByRole('button', { name: 'Open What-if' });
  await expect(tune).toHaveText('Tune ▲');
  await expect(whatIf).toHaveText('What-if ▲');
  const tuneRect = await tune.evaluate(el => el.getBoundingClientRect());
  const whatIfRect = await whatIf.evaluate(el => el.getBoundingClientRect());
  expect(Math.abs(tuneRect.top - whatIfRect.top)).toBeLessThan(1);
  expect(whatIfRect.left).toBeGreaterThan(tuneRect.right - 1);
  await expect(page.getByText(new RegExp('Lea' + 'rn'))).toHaveCount(0);

  // Tune: its own sheet, no Reset, no mode toggle, no driver Fs row.
  await tune.click();
  const sheet = page.locator('.mob-sheet');
  await expect(sheet).toHaveAttribute('aria-label', 'Tune');
  await expect(sheet.getByRole('separator', { name: 'Drag to resize' })).toBeVisible();
  await expect(sheet.getByRole('group')).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Reset' })).toHaveCount(0);
  await expect(sheet.getByRole('button', { name: 'Close' })).toHaveAttribute('title', 'Close');
  await expect(sheet.locator('.ui-field-label', { hasText: /^Fs$/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Open What-if' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(tune).toBeVisible();
  await expect(whatIf).toBeVisible();

  // What-if: its own sheet, with Reset and the driver's Fs.
  await whatIf.click();
  await expect(sheet).toHaveAttribute('aria-label', 'What-if');
  await expect(sheet.getByRole('button', { name: 'Reset' })).toHaveAttribute('title', "Back to the design's values");
  await expect(sheet.getByRole('button', { name: 'Close' })).toHaveAttribute('title', 'Close. Your project will not be updated.');
  await expect(sheet.locator('.ui-field-label', { hasText: /^Fs$/ })).toHaveCount(1);
  // Mobile What-if exposes the same four additional inputs as the desktop.
  for (const label of ['Qts', 'Sensitivity', 'Cms', 'Rms']) await expect(sheet.locator('.ui-field-label', { hasText: new RegExp(`^${label}$`) }), label).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Open Tune' })).toHaveCount(0);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
});

test('phone What-if keeps its boxes, padded chips and arrows aligned at 320 px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 640});
  await openGraph(page);
  await page.getByRole('button', {name: 'Open What-if'}).click();
  const sheet = page.getByRole('region', {name: 'What-if'});
  const initialSize = await sheet.evaluate(el => ({width: el.clientWidth, height: el.clientHeight}));
  const cms = sheet.getByLabel('Cms', {exact: true});
  await cms.fill('0.3687');
  await cms.blur();
  await expect(cms).toHaveValue('0.3687');
  const power = sheet.getByLabel('Input power', {exact: true});
  await power.fill('12345');
  await power.blur();
  await expect(power).toHaveValue(/^12345(?:\.0+)?$/);

  const rows = await sheet.locator('.mob-sheet-line .ui-field').evaluateAll(async fields => {
    await document.fonts.ready;
    const canvas = document.createElement('canvas').getContext('2d')!;
    return fields.map(field => {
      const input = field.querySelector<HTMLInputElement | HTMLSelectElement>('input,select')!;
      const box = input.getBoundingClientRect();
      const unit = field.querySelector('.ui-field-unit')!;
      const chip = unit.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(unit);
      const glyph = range.getBoundingClientRect();
      const style = getComputedStyle(input);
      const chipPadding = parseFloat(style.paddingRight);
      canvas.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      return {
        label: field.querySelector('label')?.textContent,
        left: box.left, right: box.right, width: box.width,
        arrows: [...field.querySelectorAll('.num-stepper-btn')].map(el => el.getBoundingClientRect().left),
        symbol: unit.textContent?.trim(), chipWidth: chip.width, chipRight: chip.right, chipPadding,
        unitInset: Math.min(glyph.left - chip.left, chip.right - glyph.right),
        textRoom: input.clientWidth - parseFloat(style.paddingLeft) - chipPadding,
        textWidth: canvas.measureText(input.value).width,
      };
    });
  });
  expect(rows.length).toBeGreaterThan(8);
  expect(rows.find(row => row.label === 'Cms')?.symbol).toBe('mm/N');
  expect(rows.find(row => row.label === 'Rms')?.symbol).toBe('Ns/m');
  expect(new Set(rows.map(row => row.left)).size).toBe(1);
  expect(new Set(rows.map(row => row.width)).size).toBe(1);
  const stepperRows = rows.filter(row => row.arrows.length > 0);
  for (const row of stepperRows) {
    expect(row.arrows, row.label).toHaveLength(2);
    expect(row.arrows, row.label).toEqual(stepperRows[0]?.arrows);
    expect(row.arrows[0], row.label).toBeGreaterThan(row.right);
    expect(row.textWidth, row.label).toBeLessThanOrEqual(row.textRoom);
  }
  for (const row of rows.filter(row => row.symbol)) {
    expect(row.chipWidth, row.label).toBe(46);
    expect(row.chipPadding, row.label).toBe(row.chipWidth);
    expect(row.chipRight, row.label).toBe(row.right);
    expect(row.unitInset, row.label).toBeGreaterThanOrEqual(2);
  }
  expect(await sheet.locator('.mob-sheet-rows').evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
  expect(await sheet.evaluate(el => ({width: el.scrollWidth, height: el.clientHeight}))).toEqual(initialSize);
});

test('phone What-if retains the grey driver disagreement marks', async ({page}) => {
  await openGraph(page);
  await page.getByRole('button', {name: 'Open What-if'}).click();
  const sheet = page.getByRole('region', {name: 'What-if'});
  for (const label of ['Fs', 'Vas', 'Qes']) {
    const row = sheet.locator('.ui-field').filter({has: page.locator('label', {hasText: new RegExp(`^${label}$`)})});
    await expect(row.getByRole('button', {name: 'Why this value is flagged'})).toHaveAttribute('data-severity', 'note');
    await expect(row.locator('input')).toHaveCSS('border-top-color', 'rgb(136, 136, 136)');
  }
});

/** The sheet cell's number as shown. */
const shown = async (cell: Locator) => Number(await cell.locator('input').inputValue());

test('Tune: stepping a field modifies the project; edit survives Close and reload', async ({ page }) => {
  const panel = await openGraph(page);
  await expect(panel).not.toHaveAttribute('data-y-range', '');
  await expect(panel.getByRole('checkbox', { name: 'Auto Y' })).toHaveCount(0);
  expect(await focusedIsModified(page)).toBe(false);

  // The settled picture, taken once the chart has stopped changing.
  const closedPicture = await settledChartPicture(page);

  await page.getByRole('button', { name: 'Open Tune' }).click();
  const sheet = page.locator('.mob-sheet');
  await expect(sheet).toBeVisible();
  const initialPicture = await chartPicture(page);

  // Auto Y is in the sheet footer, not on the chart
  await expect(panel.getByRole('checkbox', { name: 'Auto Y' })).toHaveCount(0);
  await expect(sheet.getByRole('checkbox', { name: 'Auto Y' })).toHaveCount(1);

  const cell = sheet.locator('.ui-field', { has: page.locator('.ui-field-label', { hasText: 'Box volume' }) });
  const initialVolume = await shown(cell);
  await cell.getByTitle('Increase').click();

  await expect.poll(() => shown(cell)).toBeGreaterThan(initialVolume);
  await expect.poll(() => chartPicture(page)).not.toBe(initialPicture);

  const tunedVolume = await shown(cell);

  // Close sheet in Tune mode
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);

  // Project stays modified and keeps the tuned design
  expect(await chartPicture(page)).not.toBe(closedPicture);
  expect(await focusedIsModified(page)).toBe(true);

  // Reload page: tuned value persists
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.locator('.mob-tab', { hasText: 'Graph' }).click();
  expect(await shownBoxVolume(page)).toBe(tunedVolume);
});

test('What-if: stepping a field changes charts but not the project; Close puts curve back', async ({ page }) => {
  await openGraph(page);
  expect(await focusedIsModified(page)).toBe(false);

  // The settled picture, taken once the chart has stopped changing.
  const closedPicture = await settledChartPicture(page);

  await page.getByRole('button', { name: 'Open What-if' }).click();
  const sheet = page.locator('.mob-sheet');
  await expect(sheet).toBeVisible();
  const initialPicture = await chartPicture(page);

  const cell = sheet.locator('.ui-field', { has: page.locator('.ui-field-label', { hasText: 'Box volume' }) });
  const initialVolume = await shown(cell);
  await cell.getByTitle('Increase').click();

  await expect.poll(() => shown(cell)).toBeGreaterThan(initialVolume);
  await expect.poll(() => chartPicture(page)).not.toBe(initialPicture);

  // Close sheet in What-if mode: values revert
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => chartPicture(page)).toBe(closedPicture);
  expect(await shownBoxVolume(page)).toBe(initialVolume);
  expect(await focusedIsModified(page)).toBe(false);
});

test('a What-if experiment never shows in Tune', async ({ page }) => {
  await openGraph(page);
  const sheet = page.locator('.mob-sheet');
  // The picture with a sheet open (it shows the Auto Y box), as the Tune baseline.
  await page.getByRole('button', { name: 'Open Tune' }).click();
  await expect(sheet).toBeVisible();
  const initialPicture = await chartPicture(page);
  await sheet.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Open What-if' }).click();
  const whatIfCell = sheet.locator('.ui-field', { has: page.locator('.ui-field-label', { hasText: 'Box volume' }) });
  const initialVolume = await shown(whatIfCell);
  await whatIfCell.getByTitle('Increase').click();
  await expect.poll(() => shown(whatIfCell)).toBeGreaterThan(initialVolume);
  await sheet.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Open Tune' }).click();
  const tuneCell = sheet.locator('.ui-field', { has: page.locator('.ui-field-label', { hasText: 'Box volume' }) });
  await expect.poll(() => shown(tuneCell)).toBe(initialVolume);
  await expect.poll(() => chartPicture(page)).toBe(initialPicture);
  expect(await focusedIsModified(page)).toBe(false);
});

test('dragging the mobile sheet down closes it and ends What-if What-if', async ({ page }) => {
  await openGraph(page);
  const initialPicture = await settledChartPicture(page);

  await page.getByRole('button', { name: 'Open What-if' }).click();
  const sheet = page.locator('.mob-sheet');
  await expect(sheet).toBeVisible();

  const cell = sheet.locator('.ui-field', { has: page.locator('.ui-field-label', { hasText: 'Box volume' }) });
  const initialVolume = await shown(cell);
  await cell.getByTitle('Increase').click();
  await expect.poll(() => shown(cell)).toBeGreaterThan(initialVolume);

  await dragToBottom(page, sheet.getByRole('separator', { name: 'Drag to resize' }));
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => chartPicture(page)).toBe(initialPicture);
  expect(await shownBoxVolume(page)).toBe(initialVolume);
  expect(await focusedIsModified(page)).toBe(false);
});

test('leaving the Graph page with What-if sheet open ends the What-if', async ({ page }) => {
  await openGraph(page);

  await page.getByRole('button', { name: 'Open What-if' }).click();
  const sheet = page.locator('.mob-sheet');
  await expect(sheet).toBeVisible();

  const cell = sheet.locator('.ui-field', { has: page.locator('.ui-field-label', { hasText: 'Box volume' }) });
  const initialVolume = await shown(cell);
  await cell.getByTitle('Increase').click();
  await expect.poll(() => shown(cell)).toBeGreaterThan(initialVolume);

  await page.locator('.mob-tab', { hasText: 'Box' }).click();
  await expect.poll(() => shownBoxVolume(page)).toBe(initialVolume);
  expect(await focusedIsModified(page)).toBe(false);
});

test.describe('phone keyboard', () => {
  test.use({hasTouch: true, viewport: {width: 374, height: 705}});

  test('phone what-if: keyboard dismiss after stepper does not shove view or close sheet', async ({ page }) => {
    await openGraph(page);

    const whatIfBtn = page.getByRole('button', { name: 'Open What-if' });
    await whatIfBtn.click();

    const sheet = page.locator('.mob-sheet');
    await expect(sheet).toBeVisible();

    const driversCell = sheet.locator('.ui-field').filter({has: page.locator('.ui-field-label', {hasText: /^Fs$/})});
    const input = driversCell.locator('input');
    const upBtn = driversCell.locator('.num-stepper-btn').first();

    await input.scrollIntoViewIfNeeded();
    await input.tap();
    const initialValue = Number(await input.inputValue());

    // Keyboard appears (shrinking viewport to soft keyboard height)
    await page.setViewportSize({ width: 374, height: 380 });

    // Stepper ▲ is tapped
    await upBtn.tap();

    // Keyboard dismisses (viewport restored to phone height)
    await page.setViewportSize({ width: 374, height: 705 });

    // Sheet MUST remain open, value incremented to 2, and document/content scroll MUST NOT be shoved up
    await expect(sheet).toBeVisible();
    expect(Number(await input.inputValue())).toBeGreaterThan(initialValue);

    const scrollOffsets = await page.evaluate(() => ({
      windowY: window.scrollY,
      docY: document.documentElement.scrollTop,
      bodyY: document.body.scrollTop,
      contentY: document.querySelector('.mob-content')?.scrollTop ?? 0,
    }));
    expect(scrollOffsets.windowY).toBe(0);
    expect(scrollOffsets.docY).toBe(0);
    expect(scrollOffsets.bodyY).toBe(0);
    expect(scrollOffsets.contentY).toBe(0);
  });
});


for (const mode of ['Tune', 'What-if']) {
  test(`${mode}: native Tab keeps the draft through unit and both spinners`, async ({page}) => {
    await openGraph(page);
    await page.getByRole('button', {name: 'Open ' + mode}).click();
    const row = page.locator('.mob-sheet .ui-field').filter({has: page.locator('.ui-field-label', {hasText: /^Box volume$/})});
    const input = row.locator('input');
    const unit = row.locator('.ui-field-unit');
    const up = row.getByTitle('Increase', {exact: true});
    const down = row.getByTitle('Decrease', {exact: true});
    await input.fill('12.3400');
    await input.evaluate(element => { if (element instanceof HTMLInputElement) element.setSelectionRange(3, 4); });
    await input.press('Tab');
    await expect(unit).toBeFocused();
    await expect(input).toHaveValue('12.3400');
    await unit.press('Tab');
    await expect(up).toBeFocused();
    await up.press('ArrowUp');
    await expect(input).toHaveValue('12.4400');
    await up.press('Tab');
    await expect(down).toBeFocused();
    await down.press('ArrowDown');
    await expect(input).toHaveValue('12.3400');
  });
}
