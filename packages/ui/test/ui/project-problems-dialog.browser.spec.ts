import {fileURLToPath} from 'node:url';
import {expect, test} from '../fixtures.js';
import {problemBar} from '../fixtures/problemBar.js';

const sample = fileURLToPath(new URL('../../../../docs/samples/sample_project_passive-radiator.wpr', import.meta.url));

const skins = [
  {name: 'desktop', width: 1280, height: 720, shortHeight: 152, shell: '.original-root', modal: '.modal', close: 'h2 .x', backdrop: 'rgba(4, 8, 14, 0.66)'},
  {name: 'phone', width: 390, height: 844, shortHeight: 230, shell: '.mobile-root', modal: '.problem-list-sheet', close: 'h2 .mob-help-close', backdrop: 'rgba(0, 0, 0, 0.35)'},
];

for (const skin of skins) {
  test(`${skin.name}: the project problems list uses the app window and closes with its title bar button`, async ({page}, testInfo) => {
    await page.setViewportSize({width: skin.width, height: skin.height});
    await page.goto('/');
    await page.locator(skin.shell).locator('input[type=file]').setInputFiles(sample);
    await expect(page.locator('.flash, .mob-flash-banner')).toBeHidden();

    const more = problemBar(page).getByRole('button', {name: 'All 2 problems', exact: true});
    await more.click();
    const dialog = page.getByRole('dialog', {name: 'Project problems'});
    await expect(dialog).toBeVisible();
    await page.screenshot({path: testInfo.outputPath(`${skin.name}-opened.png`)});
    const appWindow = dialog.and(page.locator(skin.modal));
    await expect(appWindow).toBeVisible();
    const body = appWindow.locator('.body');
    await expect(body.getByRole('listitem')).toHaveCount(2);

    expect(await dialog.evaluate(el => getComputedStyle(el, '::backdrop').backgroundColor)).toBe(skin.backdrop);
    await page.setViewportSize({width: skin.width, height: skin.shortHeight});
    const shortWindow = await appWindow.boundingBox();
    await body.hover();
    await page.mouse.wheel(0, 400);
    await expect.poll(() => body.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await appWindow.boundingBox()).toEqual(shortWindow);

    await page.setViewportSize({width: skin.width, height: skin.height});
    await appWindow.locator(skin.close).and(page.getByRole('button', {name: 'Close', exact: true})).click();
    await expect(dialog).toBeHidden();
    await expect(more).toBeFocused();
    await more.click();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(more).toBeFocused();
  });
}
