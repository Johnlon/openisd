import {join} from 'node:path';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

const evidence = process.env.ISOBARIK_EVIDENCE;

for (const phone of [false, true]) {
  const skin = phone ? 'phone' : 'desktop';
  test(`${skin}: Driver help explains Iso-Barik in both placement modes`, async ({page}) => {
    await page.setViewportSize(phone ? {width: 390, height: 844} : {width: 1440, height: 900});
    if (phone) await forceMobileSkin(page);
    await page.goto('/');
    await (phone ? openAMobileProject : openAProject)(page);
    await page.locator(phone ? '.mob-tab' : '.project-nav li').filter({hasText: /^Driver$/}).click();
    const help = page.getByRole('button', {name: `Help: ${phone ? 'User options' : 'Placement'}`, exact: true});
    for (const mode of ['Standard', 'Iso-Barik']) {
      await page.getByRole('radio', {name: mode, exact: true}).check();
      await help.click();
      const dialog = page.getByRole('dialog');
      if (evidence) await page.screenshot({path: join(evidence, `${skin}-${mode.toLowerCase()}-help.png`), animations: 'disabled'});
      await expect(dialog).toContainText('half the net box volume');
      await expect(dialog).toContainText('a parallel pair has half the impedance');
      await expect(dialog).toContainText('6 dB less SPL and half the cone travel');
      await page.keyboard.press('Escape');
    }
  });

  test(`${skin}: Iso-Barik counts pairs and its bug switch lives in Advanced`, async ({page}) => {
    await page.setViewportSize(phone ? {width: 390, height: 844} : {width: 1440, height: 900});
    if (phone) await forceMobileSkin(page);
    await page.goto('/');
    const nav = page.locator(phone ? '.mob-tab' : '.project-nav li');
    await (phone ? openAMobileProject : openAProject)(page);
    await nav.filter({hasText: /^Driver$/}).click();
    const count = page.locator(phone ? '#mob-n-drivers' : '#og-ndrivers');
    const capture = async (state: string): Promise<void> => {
      if (evidence) await page.screenshot({path: join(evidence, `after-${skin}-${state}.png`), animations: 'disabled'});
    };
    await expect(count).toHaveValue('1');
    await capture('driver-standard');
    await page.getByRole('radio', {name: 'Iso-Barik', exact: true}).check();
    await capture('driver-pairs');
    await expect(count.locator('option').first()).toHaveText('1 pair');
    await expect(count.locator('option').nth(1)).toHaveText('2 pairs');
    await expect(count.locator('option').nth(2)).toHaveText('3 pairs');
    await expect(count.locator('option').nth(3)).toHaveText('4 pairs');
    await expect(page.getByLabel('Iso-Barik pairs', {exact: true})).toHaveValue('1');
    await expect(page.getByRole('checkbox', {name: /Iso-Barik/})).toHaveCount(0);
    await count.selectOption('4');
    await expect(count).toHaveValue('4');
    await count.selectOption('1');
    await page.getByRole('button', {name: `Help: ${phone ? 'User options' : 'Placement'}`, exact: true}).click();
    await capture('driver-help');
    await page.keyboard.press('Escape');

    if (phone) {
      await page.locator('.mob-hamburger').click();
      await page.locator('.mob-menu-item', {hasText: 'Advanced'}).click();
    } else {
      await nav.filter({hasText: /^Advanced$/}).click();
    }
    await capture('advanced');
    const toggle = page.locator('[data-field-key="winisdIsobarik"] input');
    await expect(toggle).toBeVisible();
    await expect(toggle).toBeEnabled();
    await expect(toggle).not.toBeChecked();
    await page.getByRole('button', {name: 'Help: Enable WinISD bugs', exact: true}).click();
    await capture('advanced-help');
    await expect(page.getByText(/shows one driver’s impedance regardless of the wiring/i).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await toggle.check();
    await expect(toggle).toBeChecked();
    await capture('advanced-checked');
  });
}
