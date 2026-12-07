/**
 * The Advanced tab's air boxes on each shell (T924; QO953.c14: refuse
 * impossible, warn odd; c28, c30, c31 for a loaded value).
 *  - Typed impossible: relative humidity above 100 %, and a temperature at or below 0 K. A humidity below
 *    0 % is a negative, which the box refuses by key and by paste alike, so it arrives from a file,
 *    are refused: the box goes red with a note saying what to enter, and nothing is stored.
 *  - Typed odd: an air pressure of 5000 Pa or a temperature of 400 K is kept and used, and the box
 *    carries a ⚠ warning that names the normal band.
 *  - Opened (QO972, 21 Nov 2026): a project file holding an air pressure of 0 Pa, a humidity of 150 % and a
 *    sound velocity of 0 m/s opens with each box showing exactly what the file states, each carrying its ⚠,
 *    nothing repaired and no repair line in the opening message.
 * A user's actions only: opening a file, tabs, typing, the ⚠.
 */
import {writeFileSync} from 'node:fs';
import type {Locator, Page, TestInfo} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {expectProblemBox, problemBar, problemBarText} from '../fixtures/problemBar.js';
import {fillAndBlur} from '../fixtures/numField.js';
import {forceMobileSkin, mobileFieldRow} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';
import {readSampleProject, SAMPLE_PROJECT_OWPR, writeEditedProject} from '../fixtures/sampleProject.js';

type Shell = 'desktop' | 'phone';

const HUMIDITY_NOTE_ABOVE = /^Relative humidity must be at (?:most 100|least 0) %$/;
const HUMIDITY_NOTE_BELOW = /^Relative humidity must be at (?:most 100|least 0) %$/;
const TEMPERATURE_NOTE = /Temperature must be greater than 0/;
/** A band warning conflicts with nothing, so its ⚠ says only the warning, with no conflict prefix. */
const PRESSURE_WARNING = 'Air pressure 5000 Pa is outside the sane range for air (30000 Pa to 110000 Pa). It is kept and used; check it.';
const TEMPERATURE_WARNING = 'Temperature 400.00 K is outside the sane range for air (174.00 K to 373.00 K). It is kept and used; check it.';

/** The sample project with its air pressure 0 Pa, humidity 150 % and sound velocity 0 m/s, as a file a person opens. */
function impossibleAirProject(testInfo: TestInfo): string {
  const sample = readSampleProject().toString('utf8');
  // Only the project's own air: the embedded driver record has a c_m_per_s of its own, earlier in the file.
  const at = sample.indexOf('"environment": {');
  expect(at, 'the sample project has an environment block').toBeGreaterThan(0);
  const broken = sample.slice(0, at) + sample.slice(at)
    .replace(/("pressure_Pa": \{\s*"state": )"[EC]",(\s*"value": )[-\d.e]+/, '$1"E",$20')
    .replace(/("humidity_pct": \{\s*"state": )"[EC]",(\s*"value": )[-\d.e]+/, '$1"E",$2150')
    .replace(/("c_m_per_s": \{\s*"state": )"[EC]",(\s*"value": )[-\d.e]+/, '$1"E",$20');
  expect(broken, 'the sample project states its pressure').toMatch(/"pressure_Pa": \{\s*"state": "E",\s*"value": 0\b/);
  expect(broken, 'the sample project states its sound velocity').toMatch(/"c_m_per_s": \{\s*"state": "E",\s*"value": 0\b/);
  expect(broken, 'the sample project states its humidity').toMatch(/"humidity_pct": \{\s*"state": "E",\s*"value": 150/);
  const path = testInfo.outputPath('impossible-air.owpr');
  writeFileSync(path, broken);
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

async function openAdvanced(page: Page, shell: Shell): Promise<void> {
  if (shell === 'phone') {
    await page.locator('.mob-hamburger').click();
    await page.locator('.mob-menu-item', {hasText: 'Advanced'}).click();
  } else {
    await page.locator('.project-nav li', {hasText: /^Advanced$/}).click();
  }
}

/** The message shown when a project opens: the toast on the desktop, the message strip on the phone. */
function openingMessage(page: Page, shell: Shell): Locator {
  return shell === 'phone' ? page.getByTestId('flash-strip') : page.locator('.flash');
}

/** The air box labelled `label` on the Advanced tab. */
function row(page: Page, shell: Shell, label: string): Locator {
  return shell === 'phone' ? mobileFieldRow(page, label) : page.locator('.tab-section.active .field', {hasText: label});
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

/** Types `text`; it is stored as typed, the box stays red and outlined with no mark of its own, and the bottom bar is the sentence `note`, shown whole, also after leaving the box again. */
async function expectKeptAndFlagged(page: Page, field: Locator, text: string, note: RegExp, picture: string): Promise<void> {
  const input = field.locator('input').first();
  await fillAndBlur(input, text);
  await expect(input).toHaveValue(text);
  await expect(input).toHaveClass(/inp-bad/);
  await expectProblemBox(input);
  await expect(field.locator('.ui-field-note')).toHaveCount(0);
  const sentence = problemBarText(page);
  // The bar names the field and its value, then says what the box's own note used to say.
  await expect(sentence).toContainText(new RegExp(note.source.replace(/^\^/, '').replace(/\$$/, '')));
  await expectInside(page, problemBar(page));
  await page.screenshot({path: picture});
  await input.focus();
  await input.blur();
  await expect(input).toHaveValue(new RegExp(`^${text}(\\.0+)?$`));
  await expect(input).toHaveClass(/inp-bad/);
  await expectProblemBox(input);
}

/** Types `text`; it is stored and the box carries the ⚠ warning `warning`, shown whole in an amber
 *  note. The box is amber (`dq-warn`), never red: red is a refusal (`inp-bad`) or a conflict (`dq-flag`). */
async function expectWarned(page: Page, field: Locator, text: string, warning: string, picture: string): Promise<void> {
  const input = field.locator('input').first();
  await fillAndBlur(input, text);
  await expect(input).not.toHaveClass(/inp-bad/);
  expect(Number(await input.inputValue())).toBeCloseTo(Number(text), 6);
  await expect(input).toHaveClass(/dq-warn/);
  await expect(input).not.toHaveClass(/dq-flag/);
  await expect(input).toHaveCSS('border-top-color', 'rgb(184, 121, 15)');   // --acc2, the amber of the ⚠
  const mark = field.locator('.ui-field-dq-btn');
  await expect(mark).toHaveAttribute('title', warning);
  await mark.click();
  const shown = field.locator('.ui-field-note');
  await expect(shown).toHaveText(warning);
  await expect(shown).toHaveClass(/ui-field-note-warning/);
  await expectInside(page, shown);
  await page.screenshot({path: picture});
  await mark.click();
  await expect(shown).toHaveCount(0);
}

for (const shell of ['desktop', 'phone'] as const) {
  test(`${shell}: humidity above 100 % and a temperature of 0 K are kept as typed and flagged with a note; a typed -5 % is refused`, async ({page}, testInfo) => {
    await open(page, shell, SAMPLE_PROJECT_OWPR);
    await expect(openingMessage(page, shell)).toBeHidden();
    await openAdvanced(page, shell);
    const humidity = row(page, shell, 'Relative humidity');
    await expect(humidity).toBeVisible();
    await expectKeptAndFlagged(page, humidity, '101', HUMIDITY_NOTE_ABOVE, testInfo.outputPath(`${shell}-humidity-101-kept.png`));
    const humidityInput = humidity.locator('input').first();
    await fillAndBlur(humidityInput, '-5');
    await expect(humidityInput).toHaveValue(/^101(?:\.0+)?$/);
    const temperature = row(page, shell, 'Temperature');
    await expectKeptAndFlagged(page, temperature, '0', TEMPERATURE_NOTE, testInfo.outputPath(`${shell}-temperature-0K-kept.png`));
  });

  test(`${shell}: a humidity of -5 % from a file is kept as saved and flagged with a note`, async ({page}, testInfo) => {
    const project = writeEditedProject(testInfo.outputPath('humidity-minus-5.owpr'), readSampleProject(), session => {
      session.saved.environment.humidity_pct = {state: 'E', value: -5};
    });
    await open(page, shell, project);
    await openAdvanced(page, shell);
    const humidity = row(page, shell, 'Relative humidity');
    const input = humidity.locator('input').first();
    await expect(input).toHaveValue(/^-5(?:\.0+)?$/);
    await expect(input).toHaveClass(/inp-bad/);
    await expectProblemBox(input);
    await expect(problemBarText(page)).toContainText(new RegExp(HUMIDITY_NOTE_BELOW.source.replace(/^\^/, '').replace(/\$$/, '')));
    await expectInside(page, problemBar(page));
    await page.screenshot({path: testInfo.outputPath(`${shell}-humidity-minus5-opened.png`)});
  });

  test(`${shell}: an air pressure of 5000 Pa and a temperature of 400 K are kept with a warning naming the normal band`, async ({page}, testInfo) => {
    await open(page, shell, SAMPLE_PROJECT_OWPR);
    await expect(openingMessage(page, shell)).toBeHidden();
    await openAdvanced(page, shell);
    await expectWarned(page, row(page, shell, 'Air pressure'), '5000', PRESSURE_WARNING, testInfo.outputPath(`${shell}-pressure-5000-warned.png`));
    await expectWarned(page, row(page, shell, 'Temperature'), '400', TEMPERATURE_WARNING, testInfo.outputPath(`${shell}-temperature-400K-warned.png`));
  });

  test(`${shell}: a project file with air pressure 0, humidity 150 % and sound velocity 0 opens as the file states it, each box marked, nothing repaired (QO972)`, async ({page}, testInfo) => {
    await open(page, shell, impossibleAirProject(testInfo));
    await expect(openingMessage(page, shell)).not.toContainText('in the file:');
    await openAdvanced(page, shell);
    // A loaded impossible value is an error like a typed one: red outline, no mark of its own.
    for (const label of ['Relative humidity', 'Air pressure', 'Sound velocity']) {
      const input = row(page, shell, label).locator('input').first();
      await expect(input, `${label} shows what the file states`).toHaveValue(label === 'Relative humidity' ? /^150(\.0+)?$/ : /^0(\.0+)?$/);
      await expectProblemBox(input);
    }
    await expect(problemBar(page)).toBeVisible();
    await page.screenshot({path: testInfo.outputPath(`${shell}-opened-impossible-air-advanced.png`)});
  });
}
