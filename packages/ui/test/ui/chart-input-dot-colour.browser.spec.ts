import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {blankDriverProject} from '../fixtures/driverProblemProjects.js';

const layouts = [
  {name: 'desktop', viewport: {width: 1280, height: 720}, prepare: openAProject, driverTab: '.project-nav li'},
  {name: 'phone', viewport: {width: 390, height: 844}, prepare: openAMobileProject, driverTab: '.mob-tab'},
];

for (const {name, viewport, prepare, driverTab} of layouts) {
  test(`the ${name} driver editor draws violet dots by chart inputs and in the key`, async ({page}) => {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await prepare(page, blankDriverProject(`chart-input-dot-${name}`));
    await page.locator(driverTab, {hasText: 'Driver'}).click();
    await page.getByRole('button', {name: /^(?:✎ )?Edit$/}).click();

    const editor = page.locator('.de-modal');
    const label = editor.locator('label[for="de-in-Fs_hz"]');
    const key = editor.getByText('Used by charts', {exact: true});
    await expect(label).toBeVisible();
    await expect(key).toBeVisible();
    const labelColour = await label.evaluate(el => getComputedStyle(el, '::after').backgroundColor);
    const keyColour = await key.locator('.chart-key-dot').evaluate(el => getComputedStyle(el).backgroundColor);
    expect({labelColour, keyColour}).toEqual({
      labelColour: 'rgb(124, 58, 237)',
      keyColour: 'rgb(124, 58, 237)',
    });
  });
}
