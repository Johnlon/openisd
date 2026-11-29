import {pasteNumber} from '../fixtures/numField.js';
import type {Page} from '@playwright/test';
import {writeFileSync} from 'node:fs';
import {readSampleProject} from '../fixtures/sampleProject.js';
import {openISDProjectSessionJsonSchema} from '../../../design/domain/openisdSchema.js';
import {expect, openAMobileProject, openAProject, SAMPLE_PROJECT_OWPR, test} from '../fixtures.js';
import {OLD_BASKET_PROJECT_OWPR} from '../fixtures/sampleProject.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

const skins = [
  {name: 'desktop', async closeAir(page: Page) { await page.locator('.project-nav li', {hasText: /^Box$/}).click(); }, ventField: '#og-vent-length', filterField: '.filter-edit-body input', lossField: '#og-losses-whole-ql', airField: '#og-air-temperature', async editAir(page: Page) {
    await page.locator('.project-nav li', {hasText: /^Advanced$/}).click();
    await page.locator('#og-air-temperature').fill('410');
    await page.locator('#og-air-temperature').press('Tab');
    await page.locator('.project-nav li', {hasText: /^Box$/}).click();
  }, async open(page: Page, path: string) { await page.goto('/'); await openAProject(page, path); }, showChart: undefined},
  {name: 'phone', async closeAir(page: Page) { await page.getByRole('button', {name: 'Close', exact: true}).last().click(); }, ventField: '#mob-vent-vent-length_m', filterField: '.mob-fcard-body input', lossField: '#mob-losses-whole-ql', airField: '#mob-air-temperature', async editAir(page: Page) {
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

for (const skin of skins) {
  test(`${skin.name}: grouped problems disclose details and keep dismissal within reach`, async ({page}, testInfo) => {
    const session = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
    session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
    session.saved.environment.temperature_K = {state: 'E', value: 410};
    const path = testInfo.outputPath('mixed-problems.owpr');
    writeFileSync(path, JSON.stringify(session));
    await page.emulateMedia({reducedMotion: 'reduce'});
    await skin.open(page, path);
    await skin.showChart?.(page);

    const indicator = page.locator('button.problems-button:visible');
    const shrink = page.getByRole('button', {name: 'Shrink problems indicator'});
    await expect(shrink).toBeVisible();
    const buttonBox = (await indicator.boundingBox())!;
    const shrinkBox = (await shrink.boundingBox())!;
    const labelBox = (await indicator.locator('.problems-label').boundingBox())!;
    expect(shrinkBox.width).toBeGreaterThanOrEqual(44);
    expect(shrinkBox.height).toBeGreaterThanOrEqual(44);
    expect(shrinkBox.x).toBeGreaterThan(labelBox.x + labelBox.width);
    expect(shrinkBox.x + shrinkBox.width).toBeLessThan(buttonBox.x + buttonBox.width);
    expect(shrinkBox.y).toBeGreaterThan(buttonBox.y);
    expect(shrinkBox.y + shrinkBox.height).toBeLessThan(buttonBox.y + buttonBox.height);

    await indicator.click();
    const popup = page.getByRole('dialog', {name: 'Project problems'});
    const close = popup.getByRole('button', {name: 'Close project problems'});
    await expect(close).toBeFocused();
    const closeBox = (await close.boundingBox())!;
    expect(closeBox.width).toBeGreaterThanOrEqual(44);
    expect(closeBox.height).toBeGreaterThanOrEqual(44);
    await expect(popup.getByRole('heading', {level: 3})).toHaveText([/^errors 1$/i, /^cautions [1-9]/i, /^notes [1-9]/i]);
    for (const severity of ['error', 'caution', 'note']) {
      const rows = popup.locator(`li[data-severity="${severity}"]`);
      const count = await rows.count();
      await expect(popup.locator('.problems-counts')).toContainText(`${count} ${severity}${count === 1 ? '' : 's'}`);
    }

    const error = popup.locator('li[data-severity="error"]');
    const title = error.locator('summary');
    const detail = error.locator('.problem-detail');
    await expect(title).toContainText('Negative port length: -0.01 m');
    await expect(detail).toBeHidden();
    const caution = popup.locator('li[data-severity="caution"]').filter({hasText: /Temperature/});
    await expect(caution.locator('summary')).toBeVisible();
    await expect(caution.getByRole('button', {name: 'Go to'})).toBeInViewport();
    const scrollBody = popup.locator('.problems-list');
    expect(await scrollBody.evaluate(list => list.scrollWidth)).toBe(await scrollBody.evaluate(list => list.clientWidth));
    await expect(popup.locator('li[data-severity="note"] .problem-title').filter({hasText: /^Fs differs by 7\.8%$/})).toBeVisible();
    await expect(page.locator('.flash, .mob-flash-banner')).toBeHidden();
    const save = async (state: string) => {
      const file = `popup-${skin.name}-${state}.png`;
      const screenshot = testInfo.outputPath(file);
      await page.screenshot({path: screenshot, animations: 'disabled'});
      await testInfo.attach(file, {path: screenshot, contentType: 'image/png'});
    };
    await save('grouped');
    await title.click();
    await expect(detail).toBeVisible();
    await expect(detail).toContainText('Enter a port length greater than zero.');
    await save('expanded');
    await title.press('Space');
    await expect(detail).toBeHidden();

    const popupBox = (await popup.boundingBox())!;
    expect(popupBox.y + popupBox.height).toBeLessThanOrEqual(buttonBox.y);
    await scrollBody.evaluate(list => { list.scrollTop = list.scrollHeight; });
    expect(await scrollBody.evaluate(list => list.scrollTop)).toBeGreaterThan(0);
    expect((await close.boundingBox())!.y).toBe(closeBox.y);
    await close.click();
    await expect(popup).toHaveCount(0);
    await expect(indicator).toBeFocused();
    await shrink.click();
    await expect(shrink).toHaveCount(0);
    await expect(indicator).toBeFocused();

    await indicator.click();
    await error.getByRole('button', {name: 'Go to'}).click();
    await expect(popup).toHaveCount(0);
    await expect(page.locator(skin.ventField)).toBeFocused();
  });
}

for (const skin of skins) {
  test(`${skin.name}: typing a negative length replaces the port length and adds a problem`, async ({page}, testInfo) => {
    await skin.open(page, SAMPLE_PROJECT_OWPR);
    const footer = page.locator('button.problems-button:visible');
    await expect(footer).toHaveAttribute('data-count', /^\d+$/);
    const before = Number(await footer.getAttribute('data-count'));
    await page.locator('.project-nav li, .mob-tab', {hasText: skin.name === 'desktop' ? /^Vented$/ : /^Box$/}).click();
    const field = page.locator(skin.ventField);
    expect(Number(await field.inputValue())).toBeGreaterThan(0);
    await pasteNumber(field, '-1');
    await field.blur();
    await expect(field).toHaveValue(/^-1(?:\.0+)?$/);
    await expect(field).toHaveClass(/dq-root/);
    await expect(footer).toHaveAttribute('data-count', String(before + 1));
    await skin.showChart?.(page);
    await expect(page.locator('.gmsg').first()).toContainText(/negative port length/i);
    const screenshot = testInfo.outputPath('negtyped.png');
    await page.screenshot({path: screenshot, fullPage: true});
    await testInfo.attach('negtyped.png', {path: screenshot, contentType: 'image/png'});
    await footer.click();
    const problem = page.getByRole('dialog', {name: 'Project problems'}).locator('li', {hasText: /negative port length/i});
    await expect(problem).toHaveCount(1);
    await problem.getByRole('button', {name: 'Go to'}).click();
    await expect(field).toBeFocused();
    await expect(field).toHaveClass(/dq-root/);
    await expect(field).toHaveValue(/^-1(?:\.0+)?$/);
  });

  test(`${skin.name}: a loaded negative port length is reported and navigates to the field`, async ({page}, testInfo) => {
    const raw: unknown = JSON.parse(readSampleProject().toString('utf8'));
    const session = openISDProjectSessionJsonSchema.parse(raw);
    session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
    const path = testInfo.outputPath('negative-port-length.owpr');
    writeFileSync(path, JSON.stringify(session));
    await skin.open(page, path);
    await skin.showChart?.(page);
    await expect(page.locator('.gwarn')).toContainText(/negative port length/i);
    const chartScreenshot = testInfo.outputPath('negative-port-length-chart.png');
    await page.screenshot({path: chartScreenshot, fullPage: true});
    await testInfo.attach('negative-port-length-chart', {path: chartScreenshot, contentType: 'image/png'});
    const footer = page.locator('button.problems-button:visible');
    await expect(footer).toBeVisible();
    await expect(footer).toHaveAttribute('data-count', /^[1-9]\d*$/);
    await footer.click();
    const list = page.getByRole('dialog', {name: 'Project problems'});
    const problem = list.locator('li').filter({hasText: /negative port length/i}).first();
    await expect(problem).toBeVisible();
    const listScreenshot = testInfo.outputPath('negative-port-length-problems.png');
    await page.screenshot({path: listScreenshot, fullPage: true});
    await testInfo.attach('negative-port-length-problems', {path: listScreenshot, contentType: 'image/png'});
    await problem.getByRole('button', {name: 'Go to'}).click();
    await expect(page.locator(skin.ventField)).toBeFocused();
    await expect(page.locator(skin.ventField)).toHaveClass(/error|invalid|dq/i);
    await expect(page.locator(skin.ventField)).toHaveValue('-1.00');
    const fieldScreenshot = testInfo.outputPath('negative-port-length-field.png');
    await page.screenshot({path: fieldScreenshot, fullPage: true});
    await testInfo.attach('negative-port-length-field', {path: fieldScreenshot, contentType: 'image/png'});
  });

  test(`${skin.name}: footer opens problems and goes to the driver field`, async ({page}, testInfo) => {
    await skin.open(page, OLD_BASKET_PROJECT_OWPR);
    const footer = page.locator('button.problems-button:visible');
    await expect(footer).toBeVisible();
    const list = page.getByRole('dialog', {name: 'Project problems'});
    await expect(list).toHaveCount(0);
    await testInfo.attach('problems-footer', {body: await page.screenshot(), contentType: 'image/png'});
    await footer.click();
    await expect(list).toBeVisible();
    await testInfo.attach('problems-list', {body: await page.screenshot(), contentType: 'image/png'});
    const problem = list.locator('li').filter({hasText: /basket/i}).first();
    await expect(problem).toBeVisible();
    await problem.getByRole('button', {name: 'Go to'}).click();
    await expect(list).toHaveCount(0);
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
    await page.locator('button.problems-button:visible').click();
    const list = page.getByRole('dialog', {name: 'Project problems'});
    const problem = list.locator('li').filter({hasText: /leakage.*(greater|zero)/i}).first();
    await expect(problem).toBeVisible();
    await problem.getByRole('button', {name: 'Go to'}).click();
    await expect(page.locator(skin.lossField)).toBeFocused();
  });
}

for (const skin of skins) {
  test(`${skin.name}: an air problem returns to Advanced`, async ({page}) => {
    await skin.open(page, OLD_BASKET_PROJECT_OWPR);
    await skin.editAir(page);
    await page.locator('button.problems-button:visible').click();
    const list = page.getByRole('dialog', {name: 'Project problems'});
    const problem = list.locator('li').filter({hasText: /temperature/i}).first();
    await expect(problem).toBeVisible();
    await problem.getByRole('button', {name: 'Go to'}).click();
    await expect(page.locator(skin.airField)).toBeFocused();
    await page.locator(skin.airField).fill('293.15');
    await page.locator(skin.airField).press('Tab');
    await skin.closeAir(page);
    await page.locator('button.problems-button:visible').click();
    await expect(page.getByRole('dialog', {name: 'Project problems'}).locator('li').filter({hasText: /temperature/i})).toHaveCount(0);
  });
}

for (const skin of skins) {
  test(`${skin.name}: a radiator figure problem opens the radiator editor`, async ({page}, testInfo) => {
    const raw: unknown = JSON.parse(readSampleProject().toString('utf8'));
    const session = openISDProjectSessionJsonSchema.parse(raw);
    session.saved.box.boxType = 'box-passive-radiator';
    session.saved.box.passiveRadiator.volume_m3 = 0.01;
    session.saved.box.passiveRadiator.component.specs['passive-radiator'].Mms_kg = {state: 'E', value: 0.1};
    const path = testInfo.outputPath('radiator-disagreement.owpr');
    writeFileSync(path, JSON.stringify(session));
    await skin.open(page, path);
    await page.locator('button.problems-button:visible').click();
    const list = page.getByRole('dialog', {name: 'Project problems'});
    const problem = list.locator('li').filter({hasText: /Passive radiator: Fs: Fs differs/i}).first();
    await expect(problem).toBeVisible();
    await problem.getByRole('button', {name: 'Go to'}).click();
    const editor = page.getByRole('dialog', {name: "Edit Project's Passive Radiator"});
    await expect(editor).toBeVisible();
    await expect(editor.locator('input:focus')).toBeVisible();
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
    await page.locator('button.problems-button:visible').click();
    const list = page.getByRole('dialog', {name: 'Project problems'});
    const problem = list.locator('li').filter({hasText: /negative peak gain/i}).first();
    await expect(problem).toBeVisible();
    await problem.getByRole('button', {name: 'Go to'}).click();
    await expect(page.locator(skin.filterField).first()).toBeFocused();
  });
}

for (const skin of skins) {
  test(`${skin.name}: a vent problem goes to the vent field`, async ({page}, testInfo) => {
    const raw: unknown = JSON.parse(readSampleProject().toString('utf8'));
    const session = openISDProjectSessionJsonSchema.parse(raw);
    session.saved.box.vented.vent.diameter_m = {state: 'E', value: 0};
    const path = testInfo.outputPath('zero-vent-diameter.owpr');
    writeFileSync(path, JSON.stringify(session));
    await skin.open(page, path);
    await page.locator('button.problems-button:visible').click();
    const list = page.getByRole('dialog', {name: 'Project problems'});
    const problem = list.locator('li').filter({hasText: /vent length cannot be calculated/i}).first();
    await expect(problem).toBeVisible();
    await problem.getByRole('button', {name: 'Go to'}).click();
    await expect(page.locator(skin.ventField)).toBeFocused();
  });
}

test('phone: the problems footer remains available in Advanced', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page, OLD_BASKET_PROJECT_OWPR);
  await page.getByRole('button', {name: 'Menu'}).click();
  await page.locator('.mob-menu-item', {hasText: 'Advanced'}).click();
  const footer = page.locator('button.problems-button:visible');
  await expect(footer).toBeVisible();
  await footer.click();
  const list = page.getByRole('dialog', {name: 'Project problems'});
  const basket = list.locator('li').filter({hasText: /basket/i}).first();
  await basket.getByRole('button', {name: 'Go to'}).click();
  await expect(page.locator('.de-modal [data-field-key="Basket_m"] input')).toBeFocused();
});
