import {expect, openAMobileProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

test('phone fields shown in exponent form remain editable and step by digit', async ({page}) => {
  await page.setViewportSize({width: 412, height: 900});
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
  await page.locator('.mob-tab', {hasText: 'Driver'}).click();
  await page.getByText('Edit', {exact: true}).click();
  await page.locator('.de-tab', {hasText: 'Parameters'}).click();
  const target = page.locator('#de-in-Le_H');
  const up = page.locator('.de-fld[data-field-key="Le_H"] .num-stepper-btn').first();
  await expect(target).toBeVisible();

  await target.fill('0.00000006');
  await target.blur();
  await expect(target).toHaveValue(/e[+-]?\d+$/i);
  const exponentValue = Number(await target.inputValue());
  await up.click();
  expect(Number(await target.inputValue())).toBeGreaterThan(exponentValue);

  await target.fill('0.00000006');
  await target.blur();
  await expect(target).toHaveValue(/e[+-]?\d+$/i);
  await target.click();
  await target.press('Control+a');
  await target.pressSequentially('0.00007');
  await expect(target).toHaveValue('0.00007');
  const before = Number(await target.inputValue());
  await up.click();
  expect(Number(await target.inputValue())).toBeGreaterThan(before);
});
