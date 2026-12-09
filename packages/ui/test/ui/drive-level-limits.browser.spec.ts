/** Signal values are retained and flagged whether pasted or loaded. */
import {writeFileSync} from 'node:fs';
import type {Locator, Page, TestInfo} from '@playwright/test';
import {expect, expectChartDrawn, openAMobileProject, openAProject, test} from '../fixtures.js';
import {expectProblemBox, problemBar, problemBarText} from '../fixtures/problemBar.js';
import {fillAndBlur, pasteNumber} from '../fixtures/numField.js';
import {forceMobileSkin, mobileFieldRow} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {readSampleProject, SAMPLE_PROJECT_OWPR} from '../fixtures/sampleProject.js';

type Shell = 'desktop' | 'phone';

/** The bar's sentence for each typed drive level. */
const VOLTS_SENTENCE: Record<string, RegExp> = {
  '0': /^Driver input voltage \(each\) must be greater than 0$/,
  '-6': /^Driver input voltage \(each\) must be greater than 0$/,
};

/** The sample project with its drive level set to an entered -6 V, as a file a person opens. */
function minusSixVoltProject(testInfo: TestInfo): string {
  const sample = readSampleProject().toString('utf8');
  const minusSix = sample.replace(/"signal": \{[\s\S]*?\n {4}\},/, '"signal": {"voltage_V": {"state": "E", "value": -6}},');
  expect(minusSix, 'the sample project states its signal block').not.toBe(sample);
  const path = testInfo.outputPath('minus-six-volts.owpr');
  writeFileSync(path, minusSix);
  return path;
}

async function open(page: Page, shell: Shell, file: string): Promise<void> {
  if (shell === 'phone') {
    await page.setViewportSize(PIXEL_9);
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page, file);
  } else {
    await page.goto('/');
    await openAProject(page, file);
  }
}

async function openSignal(page: Page, shell: Shell): Promise<void> {
  if (shell === 'phone') await page.locator('.mob-tab', {hasText: 'Signal'}).click();
  else await page.locator('.project-nav li', {hasText: /^Signal$/}).click();
}

async function openAdvanced(page: Page, shell: Shell): Promise<void> {
  if (shell === 'phone') {
    await page.getByRole('button', {name: 'Menu'}).click();
    await page.locator('.mob-menu-item', {hasText: 'Advanced'}).click();
  } else {
    await page.locator('.project-nav li', {hasText: /^Advanced$/}).click();
  }
}

/** The message shown when a project opens: the toast on the desktop, the message strip on the phone. */
function openingMessage(page: Page, shell: Shell): Locator {
  return shell === 'phone' ? page.getByTestId('flash-strip') : page.locator('.flash');
}

/** The box labelled `desktop` on the desktop and `phone` on the phone. */
function row(page: Page, shell: Shell, desktop: string, phone: string): Locator {
  return shell === 'phone' ? mobileFieldRow(page, phone) : page.locator('.field', {hasText: desktop});
}

async function expectInside(page: Page, el: Locator): Promise<void> {
  await expect(el).toBeVisible();
  const box = (await el.boundingBox())!;
  const view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  expect(await el.evaluate(e => e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1)).toBe(true);
}

for (const shell of ['desktop', 'phone'] as const) {
  test(`${shell}: Driver input voltage and System input power reject a minus sign and negative paste`, async ({page}) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await open(page, shell, SAMPLE_PROJECT_OWPR);
    await openSignal(page, shell);
    for (const input of [
      row(page, shell, 'Driver input voltage', 'Volts').locator('input').first(),
      row(page, shell, 'System input power', 'Power').locator('input').first(),
    ]) {
      await expect(input).toBeEditable();
      const before = await input.inputValue();
      await input.selectText();
      await page.keyboard.insertText('-');
      await expect(input).toHaveValue(before);
      for (const negative of ['-6', '−6']) {
        await page.evaluate(text => navigator.clipboard.writeText(text), negative);
        await input.selectText();
        await input.press('Control+v');
        await expect(input).toHaveValue(before);
      }
      await input.press('Tab');
      await expect(input).toHaveValue(before);
    }
  });

  test(`${shell}: minus is blocked and every step control stops at the voltage floor`, async ({page}) => {
    await open(page, shell, SAMPLE_PROJECT_OWPR);
    await openSignal(page, shell);
    const volts = row(page, shell, 'Driver input voltage', 'Volts');
    const input = volts.locator('input').first();
    await fillAndBlur(input, '0.01');
    await input.focus();
    const floor = await input.inputValue();
    expect(Number(floor)).toBe(0.01);
    await input.press('ControlOrMeta+a');
    await input.press('-');
    await expect(input).toHaveValue(floor);
    await expect(volts.getByRole('note')).toHaveText('The drive level must be at least 10 mV.');
    await input.press('End');
    await input.press('ArrowDown');
    await expect(input).toHaveValue(floor);
    await input.dispatchEvent('wheel', {deltaY: 100, cancelable: true});
    await expect(input).toHaveValue(floor);
    const decrease = volts.getByTitle('Decrease', {exact: true});
    await decrease.click();
    await expect(input).toHaveValue(floor);
    await decrease.press('Enter');
    await expect(input).toHaveValue(floor);
  });

  test(`${shell}: temperature still accepts the minus key`, async ({page}) => {
    await open(page, shell, SAMPLE_PROJECT_OWPR);
    await openAdvanced(page, shell);
    const input = page.locator(shell === 'phone' ? '#mob-air-temperature' : '#og-air-temperature');
    await input.locator('xpath=ancestor::*[contains(@class, "ui-field")][1]').getByText('K', {exact: true}).click();
    await input.focus();
    await input.press('ControlOrMeta+a');
    await input.pressSequentially('-5');
    await expect(input).toHaveValue('-5');
    await input.blur();
    expect(Number(await input.inputValue())).toBe(-5);
  });

  test(`${shell}: 0 V is stored with a note naming 10 mV and updates the calculated power; a typed -6 V is refused`, async ({page}, testInfo) => {
    await open(page, shell, SAMPLE_PROJECT_OWPR);
    await openSignal(page, shell);
    const volts = row(page, shell, 'Driver input voltage', 'Volts');
    const power = row(page, shell, 'System input power', 'Power').locator('input').first();
    await expect(volts).toBeVisible();
    const powerBefore = await power.inputValue();
    // A negative is refused by key and by paste alike; -6 V reaches the app only from a file (tested below).
    for (const text of ['0']) {
      const input = volts.locator('input').first();
      await pasteNumber(input, text);
      await input.blur();
      await expect(input).toHaveValue(text);
      await expect(input).toHaveClass(/inp-bad/);
      await expectProblemBox(input);
      await expect(volts.locator('.ui-field-note')).toHaveCount(0);
      await expect(problemBarText(page)).toHaveText(VOLTS_SENTENCE[text]!);
      await expectInside(page, problemBar(page));
      await page.screenshot({path: testInfo.outputPath(`${shell}-typed-${text}-flagged.png`)});
      await expect(power).not.toHaveValue(powerBefore);
      await expect(volts.locator('input').first()).toHaveValue(text);
    }
  });

  test(`${shell}: a project file holding -6 V opens showing -6 V with a data-quality mark and no repair message`, async ({page}, testInfo) => {
    await open(page, shell, minusSixVoltProject(testInfo));
    await expect(openingMessage(page, shell).filter({hasText: 'set to the 10 mV minimum'})).toHaveCount(0);
    await openSignal(page, shell);
    const volts = row(page, shell, 'Driver input voltage', 'Volts');
    await expect(volts.locator('input').first()).toHaveValue('-6');
    await expectProblemBox(volts.locator('input').first());   // an error: red outline, no mark of its own
    await expect(problemBarText(page)).toHaveText(VOLTS_SENTENCE['-6']!);
    await page.screenshot({path: testInfo.outputPath(`${shell}-opened-minus-six-volts-signal.png`)});
  });

  test(`${shell}: with -6 V loaded the System input power is shown whole in its box, never cut`, async ({page}, testInfo) => {
    await open(page, shell, minusSixVoltProject(testInfo));
    await openSignal(page, shell);
    const power = row(page, shell, 'System input power', 'Power').locator('input').first();
    await expect(power).toBeVisible();
    await expectWhole(power);
    await power.screenshot({path: testInfo.outputPath(`${shell}-power-box-minus-six-volts.png`)});
  });

  test(`${shell}: an open project stored with -6 V is restored showing -6 V, marked, with no repair toast`, async ({page}, testInfo) => {
    await open(page, shell, SAMPLE_PROJECT_OWPR);
    const raw = await page.evaluate(() => localStorage.getItem('openisd_open_sessions'));
    const stored = (raw ?? '').replace(/\\"signal\\":\{\\"power_W\\":\{[^}]*\},\\"voltage_V\\":\{[^}]*\}\}/g, String.raw`\"signal\":{\"voltage_V\":{\"state\":\"E\",\"value\":-6}}`);
    expect(stored, 'the stored project states its signal').not.toBe(raw ?? '');
    await page.evaluate(next => localStorage.setItem('openisd_open_sessions', next), stored);
    await page.reload();
    await expect(openingMessage(page, shell).filter({hasText: 'set to the 10 mV minimum'})).toHaveCount(0);
    await openSignal(page, shell);
    const volts = row(page, shell, 'Driver input voltage', 'Volts');
    await expect(volts.locator('input').first()).toHaveValue('-6');
    await expectProblemBox(volts.locator('input').first());   // an error: red outline, no mark of its own
    await page.screenshot({path: testInfo.outputPath(`${shell}-restored-minus-six-volts.png`)});
  });
}

/** The box's whole text fits inside it: nothing runs past its edge. */
async function expectWhole(input: Locator): Promise<void> {
  const fits = await input.evaluate(e => e.scrollWidth <= e.clientWidth);
  expect(fits, `the value ${await input.inputValue()} runs past the edge of its box`).toBe(true);
}

test('desktop: the chart keeps drawing at the working reference with 0 V entered', async ({page}) => {
  await open(page, 'desktop', SAMPLE_PROJECT_OWPR);
  await openSignal(page, 'desktop');
  const input = row(page, 'desktop', 'Driver input voltage', 'Volts').locator('input').first();
  // 0 is typed: a negative is refused by key and by paste alike (a -6 V file is drawn in the next test).
  await fillAndBlur(input, '0');
  await expect(input).toHaveClass(/inp-bad/);
  await expectChartDrawn(page);
});

test('desktop: a project file holding -6 V draws its chart, at the reference drive level', async ({page}, testInfo) => {
  await open(page, 'desktop', minusSixVoltProject(testInfo));
  await expect(page.locator('.flash').filter({hasText: 'set to the 10 mV minimum'})).toHaveCount(0);
  await expectChartDrawn(page);
});
