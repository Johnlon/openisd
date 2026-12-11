import type {Page} from '@playwright/test';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {readSampleProject} from '../fixtures/sampleProject.js';
import {openISDProjectSessionJsonSchema} from '../../../design/domain/openisdSchema.js';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {OLD_BASKET_PROJECT_OWPR, readCompleteDriverProject, writeEditedProject} from '../fixtures/sampleProject.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {DELIBERATELY_OUT_OF_RANGE_XMAX_PROJECT} from '../fixtures/driverProblemProjects.js';
import {expectNoProblemBar, expectProblemBox, goToBarProblem, noteDot, problemBar, problemBarText, PROBLEM_BAR_PAINT} from '../fixtures/problemBar.js';

const skins = [
  {name: 'desktop', tab: (page: Page, name: string) => page.locator('.project-nav li', {hasText: new RegExp(`^${name}$`)}), advancedName: (page: Page) => page.locator('.project-nav li', {hasText: /^Advanced$/}), radiatorTab: 'Passive Radiator', prEdit: '#og-pr-edit', minBarHeight: 40, async openAdvancedMenu() {}, async closeAdvancedMenu() {}, async closeAir(page: Page) { await page.locator('.project-nav li', {hasText: /^Box$/}).click(); }, ventField: '#og-vent-length', filterField: '.filter-edit-body input', lossField: '#og-losses-whole-ql', airField: '#og-air-temperature', async editAir(page: Page) {
    await page.locator('.project-nav li', {hasText: /^Advanced$/}).click();
    await page.locator('#og-air-temperature').fill('410');
    await page.locator('#og-air-temperature').press('Tab');
    await page.locator('.project-nav li', {hasText: /^Box$/}).click();
  }, async open(page: Page, path: string) { await page.goto('/'); await openAProject(page, path); }, showChart: undefined},
  {name: 'phone', tab: (page: Page, name: string) => page.locator('.mob-tab', {hasText: new RegExp(`^${name}$`)}), advancedName: (page: Page) => page.locator('.mob-menu-item', {hasText: 'Advanced'}), radiatorTab: 'Box', prEdit: '#mob-pr-edit', minBarHeight: 44, async openAdvancedMenu(page: Page) { await page.getByRole('button', {name: 'Menu'}).click(); }, async closeAdvancedMenu(page: Page) { await page.locator('.mob-menu-overlay').click({position: {x: 380, y: 400}}); }, async closeAir(page: Page) { await page.getByRole('button', {name: 'Close', exact: true}).last().click(); }, ventField: '#mob-vent-vent-length_m', filterField: '.mob-fcard-body input', lossField: '#mob-losses-whole-ql', airField: '#mob-air-temperature', async editAir(page: Page) {
    await page.getByRole('button', {name: 'Menu'}).click();
    await page.locator('.mob-menu-item', {hasText: 'Advanced'}).click();
    await page.locator('#mob-air-temperature').fill('410');
    await page.locator('#mob-air-temperature').press('Tab');
    await page.getByRole('button', {name: 'Close', exact: true}).last().click();
  }, async open(page: Page, path: string) {
    await page.setViewportSize({width: 390, height: 844});
    await forceMobileSkin(page); await page.goto('/'); await openAMobileProject(page, path);
  }, async showChart(page: Page) {
    await page.locator('.mob-tab', {hasText: /^Graph$/}).click();
  }},
] as const;

const negativeVentLengthText = 'Vent length -1.00 cm is below zero.';
const ventLengthFix = (skin: 'desktop' | 'phone'): string => skin === 'phone' ? 'Fix: Vent length (Box tab).' : 'Fix: Vent length.';

for (const skin of skins) {
  const phone = skin.name === 'phone';
  const viewport = phone ? {width: 390, height: 844} : {width: 1280, height: 720};
  const shellClass = phone ? '.mobile-root' : '.original-root';

  test(`${skin.name}: the shipped passive radiator sample opens with no problem bar`, async ({page}) => {
    // WinISD stores [PassiveRadiator] Xmax in metres, as the WinISD-made golden (Xmax=0.019 for this radiator) shows;
    // the sample's Xmax=19 opened as 19000 mm and a red bar. Its Mcost=0 is WinISD's "not set" (TASK-2353 ruling).
    await page.setViewportSize(viewport);
    await page.addInitScript(() => localStorage.removeItem('openisd_view'));
    await page.goto('/');
    await page.locator('.sp-x').click();
    const sample = fileURLToPath(new URL('../../../../docs/samples/sample_project_passive-radiator.wpr', import.meta.url));
    await page.locator(shellClass).locator('input[type=file]').setInputFiles(sample);
    await expect(page.locator('.flash, .mob-flash-banner')).toBeHidden();
    await expectNoProblemBar(page);
  });


  test(`${skin.name}: the problem bar lists only Xmax for a project with deliberately out-of-range radiator Xmax`, async ({page}, testInfo) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => localStorage.removeItem('openisd_view'));
    await page.goto('/');
    await page.locator('.sp-x').click();

    const shell = page.locator(shellClass);
    await shell.locator('input[type=file]').setInputFiles(DELIBERATELY_OUT_OF_RANGE_XMAX_PROJECT);
    await expect(page.locator('.flash, .mob-flash-banner')).toBeHidden();
    await skin.showChart?.(page);
    await expect(shell.locator('canvas').first()).toBeVisible();
    await expect(shell.locator('.gblocked')).toHaveCount(0);
    const xmax = 'Xmax must be greater than 0 and at most 500 mm';
    await expect(problemBarText(page)).toHaveText(xmax);
    const more = problemBar(page).getByRole('button', {name: 'All 1 problem', exact: true});
    await page.screenshot({path: testInfo.outputPath(`${skin.name}-bar.png`)});
    await more.click();
    await page.screenshot({path: testInfo.outputPath(`${skin.name}-opened.png`)});

    const problems = page.getByRole('dialog', {name: 'Project problems'});
    await expect(problems, 'the count opens a list of all problems').toBeVisible();
    const rows = problems.getByRole('listitem');
    await expect(rows.locator('.problem-list-message')).toHaveText([xmax]);
    await expect(problems.getByRole('button', {name: 'Go to Mcost', exact: true})).toHaveCount(0);

    await rows.getByRole('button', {name: 'Go to Xmax', exact: true}).click();
    await expect(problems).toBeHidden();
    await expect(page.locator('#pr-editor-xmax')).toBeFocused();
    await page.locator('.prd-panel').getByRole('button', {name: 'Close', exact: true}).click();

    await problemBar(page).getByRole('button', {name: 'Go to', exact: true}).click();
    await expect(page.locator('#pr-editor-xmax')).toBeFocused();
  });
}

test('phone: missing slotted vent area asks for the dimensions', async ({page}, testInfo) => {
  const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
  const vent = session.saved.box.vented.vent;
  vent.shape = 'slotted';
  delete vent.height_m;
  delete vent.area_m2;
  vent.length_m = {state: 'E', value: 0.2};
  delete session.saved.box.vented.chamber.tuning_goal_hz;
  const path = testInfo.outputPath('missing-slot-height.owpr');
  writeFileSync(path, JSON.stringify(session));
  await page.setViewportSize({width: 390, height: 844});
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, path);
  await goToBarProblem(page, /set the vent diameter/i);
  await expect(problemBarText(page)).toHaveText('Can’t draw: Set the vent diameter, or the width and height for a slotted vent.');
  const area = page.locator('#mob-vent-vent-area_m2');
  await expect(area).toBeFocused();
  await expect(area).toHaveJSProperty('readOnly', true);
});

for (const skin of skins) {
  test.describe(`${skin.name}: imported negative vent length`, () => {
    test.beforeEach(async ({page}, testInfo) => {
      const path = testInfo.outputPath('negative-port-length.owpr');
      const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readCompleteDriverProject().toString('utf8')));
      session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
      delete session.saved.box.vented.chamber.tuning_goal_hz;
      writeFileSync(path, JSON.stringify(session));
      await skin.open(page, process.env.OPENISD_NEGATIVE_VENT_PROJECT ?? path);
      await expect(page.locator('.flash, .mob-flash-banner')).toBeHidden();
    });

    test('the problem bar and chart use the field label, value and unit', async ({page}, testInfo) => {
      await skin.showChart?.(page);
      const fix = ventLengthFix(skin.name);
      const chart = page.locator('.gblocked').first();
      const chartProblem = chart.locator('.refused-row');
      await expect(chart.locator('details')).toHaveCount(0);
      await expect(chart.getByRole('button', {name: 'Show field', exact: true})).toBeVisible();
      await expect(problemBarText(page)).toHaveText(`Can’t draw: ${negativeVentLengthText} ${fix}`);
      await expect(chartProblem).toHaveText(`${negativeVentLengthText} ${fix}`);
      await page.screenshot({path: testInfo.outputPath('chart.png'), animations: 'disabled'});

      await skin.tab(page, skin.name === 'desktop' ? 'Vented' : 'Box').click();
      const field = page.locator(skin.ventField);
      const row = page.locator('.ui-field').filter({has: field});
      const unit = row.getByText('cm', {exact: true});
      await expect(field).toHaveValue('-1.00');
      await row.scrollIntoViewIfNeeded();
      await page.screenshot({path: testInfo.outputPath('field.png'), animations: 'disabled'});
      await unit.click();
      await expect(field).toHaveValue('-10.0');
      await skin.showChart?.(page);
      const inMillimetres = 'Vent length -10.0 mm is below zero.';
      await expect(problemBarText(page)).toHaveText(`Can’t draw: ${inMillimetres} ${fix}`);
      await expect(chartProblem).toHaveText(`${inMillimetres} ${fix}`);
    });
  });
}

for (const skin of skins) {
  test(`${skin.name}: one error is one sentence in the pale pink bar; cautions and notes are dots on their tabs`, async ({page}, testInfo) => {
    const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
    session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
    session.saved.environment.temperature_K = {state: 'E', value: 410};
    const path = testInfo.outputPath('mixed-problems.owpr');
    writeFileSync(path, JSON.stringify(session));
    await page.emulateMedia({reducedMotion: 'reduce'});
    await skin.open(page, path);
    await skin.showChart?.(page);

    // A single error has a sentence and one list button.
    const bar = problemBar(page);
    await expect(bar).toHaveCount(1);
    await expect(bar).toBeInViewport({ratio: 1});
    await expect(problemBarText(page)).toContainText('Vent length -1.00 cm is below zero.');
    await expect(problemBarText(page)).not.toContainText('Enter a vent length greater than zero.');
    await expect(bar).toHaveCSS('background-color', PROBLEM_BAR_PAINT[skin.name].background);
    await expect(bar).toHaveCSS('color', PROBLEM_BAR_PAINT[skin.name].text);
    await expect(bar.getByRole('button', {name: 'All 1 problem', exact: true})).toBeVisible();
    await expect(page.getByText(/\b\d+ (problems?|errors?|notes?|cautions?)\b/)).toHaveText('All 1 problem');
    const barBox = (await bar.boundingBox())!;
    expect(barBox.height).toBeGreaterThanOrEqual(skin.minBarHeight);
    expect(barBox.width).toBe(page.viewportSize()!.width);
    // The removed places: no banner on the chart, no count button, no pop-up list.
    await expect(page.locator('.gwarn, .gmsg, .problems-button, .problems-panel')).toHaveCount(0);
    await expect(page.getByRole('dialog', {name: 'Project problems'})).toHaveCount(0);
    // The temperature caution and the driver's disagreeing values never reach the bar: their tabs carry a dot, with no number.
    await expect(noteDot(skin.tab(page, 'Driver'))).toHaveCount(1);
    await expect(skin.tab(page, 'Driver')).toHaveText('Driver');
    await skin.openAdvancedMenu(page);
    await expect(noteDot(skin.advancedName(page))).toHaveCount(1);
    await skin.closeAdvancedMenu(page);
    await expect(page.locator('.flash, .mob-flash-banner')).toBeHidden();
    const file = `bar-${skin.name}.png`;
    const screenshot = testInfo.outputPath(file);
    await page.screenshot({path: screenshot, animations: 'disabled'});
    await testInfo.attach(file, {path: screenshot, contentType: 'image/png'});

    await bar.getByRole('button', {name: 'All 1 problem', exact: true}).click();
    const problems = page.getByRole('dialog', {name: 'Project problems'});
    await expect(problems.getByRole('listitem')).toHaveCount(1);
    await expect(problems.getByRole('button', {name: 'Go to Vent length'})).toBeVisible();
    await problems.getByRole('button', {name: 'Close', exact: true}).click();

    // Go to opens the field, which is outlined red and has a marker.
    await bar.getByRole('button', {name: 'Go to', exact: true}).click();
    await expect(page.locator(skin.ventField)).toBeFocused();
    const field = page.locator(skin.ventField);
    await expectProblemBox(field);
    const marker = page.locator('.ui-field', {has: field}).getByRole('button', {name: 'Why this value is flagged'});
    await expect(marker).toHaveAttribute('title', /Vent length -1\.00 cm is below zero/);
    await marker.click();
    await expect(page.getByRole('note').filter({hasText: negativeVentLengthText})).toBeVisible();
  });
}

for (const skin of skins) {
  test(`${skin.name}: a negative length from a file is the port length shown and the bar says the chart can't be drawn`, async ({page}, testInfo) => {
    // The sample project saved with a vent length of -1 cm and no tuning goal, as typing a length leaves
    // it. The box refuses a negative by key and by paste, so a file is the route a user still has.
    const path = writeEditedProject(testInfo.outputPath('negative-vent-length.owpr'), readSampleProject(), session => {
      session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
      delete session.saved.box.vented.chamber.tuning_goal_hz;
    });
    await skin.open(page, path);
    await skin.tab(page, skin.name === 'desktop' ? 'Vented' : 'Box').click();
    const field = page.locator(skin.ventField);
    await expect(field).toHaveValue(/^-1(?:\.0+)?$/);
    await expect(field).toHaveClass(/dq-root/);
    await expect(problemBar(page)).toHaveAttribute('data-count', '1');
    const refusal = `${negativeVentLengthText} ${ventLengthFix(skin.name)}`;
    await expect(problemBarText(page)).toHaveText(`Can’t draw: ${refusal}`);
    await skin.showChart?.(page);
    // The chart that cannot be drawn lists the reason in its own area as well as in the bar.
    await expect(page.locator('.gblocked').first()).toBeVisible();
    await expect(page.locator('.gblocked').first().getByText(refusal, {exact: true})).toBeVisible();
    await expect(problemBarText(page)).toContainText(/Vent length -1\.00 cm is below zero\./);
    const screenshot = testInfo.outputPath('negtyped.png');
    await page.screenshot({path: screenshot, fullPage: true});
    await testInfo.attach('negtyped.png', {path: screenshot, contentType: 'image/png'});
    await goToBarProblem(page, /Vent length -1\.00 cm is below zero\./);
    await expect(field).toBeFocused();
    await expect(field).toHaveClass(/dq-root/);
    await expect(field).toHaveValue(/^-1(?:\.0+)?$/);
    await expectProblemBox(field);
  });

  test(`${skin.name}: a loaded negative port length is reported and navigates to the field`, async ({page}, testInfo) => {
    const raw: unknown = JSON.parse(readSampleProject().toString('utf8'));
    const session = openISDProjectSessionJsonSchema.parse(raw);
    session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
    const path = testInfo.outputPath('negative-port-length.owpr');
    writeFileSync(path, JSON.stringify(session));
    await skin.open(page, path);
    await skin.showChart?.(page);
    await expect(problemBarText(page)).toContainText(/Vent length -1\.00 cm is below zero\./);
    await expect(page.locator('.gwarn')).toHaveCount(0);
    const chartScreenshot = testInfo.outputPath('negative-port-length-chart.png');
    await page.screenshot({path: chartScreenshot, fullPage: true});
    await testInfo.attach('negative-port-length-chart', {path: chartScreenshot, contentType: 'image/png'});
    await expect(problemBar(page)).toBeVisible();
    await expect(problemBar(page)).toHaveAttribute('data-count', /^[1-9]\d*$/);
    await goToBarProblem(page, /Vent length -1\.00 cm is below zero\./);
    const field = page.locator(skin.ventField);
    await expect(field).toBeFocused();
    await expect(field).toHaveClass(/error|invalid|dq/i);
    await expect(field).toHaveValue(/^-1(?:\.0+)?$/);
    const fieldScreenshot = testInfo.outputPath('negative-port-length-field.png');
    await page.screenshot({path: fieldScreenshot, fullPage: true});
    await testInfo.attach('negative-port-length-field', {path: fieldScreenshot, contentType: 'image/png'});
  });

  test(`${skin.name}: the bar goes to the driver field in the editor`, async ({page}, testInfo) => {
    await skin.open(page, OLD_BASKET_PROJECT_OWPR);
    const bar = problemBar(page);
    await expect(bar).toBeVisible();
    await expect(problemBarText(page)).toContainText(/basket/i);
    await expect(page.getByRole('dialog', {name: 'Project problems'})).toHaveCount(0);
    await testInfo.attach('problems-bar', {body: await page.screenshot(), contentType: 'image/png'});
    await goToBarProblem(page, /basket/i);
    const editor = page.locator('.de-modal');
    await expect(editor).toBeVisible();
    await expect(editor.locator('[data-de-tab="Dimensions"]')).toBeVisible();
    await expect(editor.locator('[data-field-key="Basket_m"] input')).toBeFocused();
  });
}

for (const skin of skins) {
  test(`${skin.name}: a box loss problem opens its field`, async ({page}, testInfo) => {
    const raw: unknown = JSON.parse(readSampleProject().toString('utf8'));
    const session = openISDProjectSessionJsonSchema.parse(raw);
    session.saved.box.boxType = 'sealed';
    session.saved.box.sealed.volume_m3 = 0.01;
    session.saved.box.sealed.losses.Ql = 0;
    const path = testInfo.outputPath('zero-box-leakage.owpr');
    writeFileSync(path, JSON.stringify(session));
    await skin.open(page, path);
    await expect(problemBarText(page)).toHaveText(/Leakage Ql is 0.*dashed curve is for 10/);
    await goToBarProblem(page, /Leakage Ql is 0.*dashed curve is for 10/);
    await expect(page.locator(skin.lossField)).toBeFocused();
  });
}

for (const skin of skins) {
  test(`${skin.name}: an air caution is a dot by Advanced and a mark on its box, and goes when put right`, async ({page}) => {
    await skin.open(page, OLD_BASKET_PROJECT_OWPR);
    // The basket error is the only bar entry. The app default supplies the unstated Xmax convention.
    const bar = problemBar(page);
    await expect(bar).toContainText(/Basket Diameter/);
    await expect(bar).toHaveAttribute('data-count', '1');
    await skin.editAir(page);
    // A caution never reaches the bar: its count is unchanged and it says nothing about the air.
    await expect(bar).toHaveAttribute('data-count', '1');
    await expect(bar).not.toContainText(/temperature/i);
    await skin.openAdvancedMenu(page);
    await expect(noteDot(skin.advancedName(page))).toHaveCount(1);
    await skin.advancedName(page).click();
    const air = page.locator(skin.airField);
    await expect(air.locator('xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " ui-field ")][1]').locator('.ui-field-dq-btn')).toBeVisible();
    await air.fill('293.15');
    await air.press('Tab');
    await skin.closeAir(page);
    await skin.openAdvancedMenu(page);
    await expect(noteDot(skin.advancedName(page))).toHaveCount(0);
  });
}

for (const skin of skins) {
  test(`${skin.name}: a radiator figure note is a dot on its tab and a mark in the radiator editor`, async ({page}, testInfo) => {
    const raw: unknown = JSON.parse(readSampleProject().toString('utf8'));
    const session = openISDProjectSessionJsonSchema.parse(raw);
    session.saved.box.boxType = 'box-passive-radiator';
    session.saved.box.passiveRadiator.volume_m3 = 0.01;
    session.saved.box.passiveRadiator.component.specs['passive-radiator'].Mms_kg = {state: 'E', value: 0.1};
    const path = testInfo.outputPath('radiator-disagreement.owpr');
    writeFileSync(path, JSON.stringify(session));
    await skin.open(page, path);
    await expect(noteDot(skin.tab(page, skin.radiatorTab))).toHaveCount(1);
    await skin.tab(page, skin.radiatorTab).click();
    await page.locator(skin.prEdit).click();
    const editor = page.getByRole('dialog', {name: "Edit Project's Passive Radiator"});
    await expect(editor).toBeVisible();
    await expect(editor.locator('.ui-field-dq-btn').first()).toBeVisible();
  });
}

for (const skin of skins) {
  test(`${skin.name}: a filter problem opens the affected filter`, async ({page}, testInfo) => {
    const sample = readSampleProject().toString('utf8');
    const withFilter = sample.replace(/"filters": \[\]/, '"filters": [{"id": "00000000-0000-4000-0001-0000000009f1", "type": "peakHighpass", "enabled": true, "fpk": 50, "gainPk": -6}]');
    expect(withFilter).not.toBe(sample);
    const path = testInfo.outputPath('negative-filter.owpr');
    writeFileSync(path, withFilter);
    await skin.open(page, path);
    await expect(problemBar(page)).toBeVisible();
    await goToBarProblem(page, /negative peak gain/i);
    await expect(page.locator(skin.filterField).first()).toBeFocused();
  });
}

for (const skin of skins) {
  test(`${skin.name}: a vent-area warning goes to its field`, async ({page}, testInfo) => {
    const raw: unknown = JSON.parse(readSampleProject().toString('utf8'));
    const session = openISDProjectSessionJsonSchema.parse(raw);
    session.saved.box.vented.vent.diameter_m = {state: 'E', value: 0};
    const path = testInfo.outputPath('zero-vent-diameter.owpr');
    writeFileSync(path, JSON.stringify(session));
    await skin.open(page, path);
    await goToBarProblem(page, /set the vent diameter/i);
    await expect(problemBarText(page)).toHaveText('Can’t draw: Set the vent diameter, or the width and height for a slotted vent.');
    const field = page.locator(skin.name === 'phone' ? '#mob-vent-vent-area_m2' : skin.ventField);
    await expect(field).toBeFocused({timeout: 2000});
    await expect(field).toBeInViewport({ratio: 1});
    await expect(field).toHaveJSProperty('readOnly', skin.name === 'phone');
  });
}

test('phone: the bar remains available in Advanced and leaves it for the problem', async ({page}, testInfo) => {
  const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
  session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
  const path = testInfo.outputPath('negative-port-length.owpr');
  writeFileSync(path, JSON.stringify(session));
  await page.setViewportSize({width: 390, height: 844});
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, path);
  await page.getByRole('button', {name: 'Menu'}).click();
  await page.locator('.mob-menu-item', {hasText: 'Advanced'}).click();
  const bar = problemBar(page);
  await expect(bar).toHaveCount(1);
  await expect(bar).toBeInViewport({ratio: 1});
  await expect(problemBarText(page)).toContainText(/Vent length -1\.00 cm is below zero\./);
  await bar.getByRole('button', {name: 'Go to', exact: true}).click();
  await expect(page.getByRole('dialog', {name: 'Advanced'})).toHaveCount(0);
  await expect(page.locator('#mob-vent-vent-length_m')).toBeFocused();
});
