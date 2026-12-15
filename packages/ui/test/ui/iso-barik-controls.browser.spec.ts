import {join} from 'node:path';
import type {Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

const evidence = process.env.ISOBARIK_EVIDENCE;

async function capture(page: Page, filename: string): Promise<void> {
  if (evidence) await page.screenshot({path: join(evidence, filename), animations: 'disabled'});
}

for (const phone of [false, true]) {
  const skin = phone ? 'phone' : 'desktop';
  const helpName = `Help: ${phone ? 'User options' : 'Placement'}`;
  const navSelector = phone ? '.mob-tab' : '.project-nav li';

  async function openDriverTab(page: Page): Promise<void> {
    await page.setViewportSize(phone ? {width: 390, height: 844} : {width: 1440, height: 900});
    if (phone) await forceMobileSkin(page);
    await page.goto('/');
    await (phone ? openAMobileProject : openAProject)(page);
    await page.locator(navSelector).filter({hasText: /^Driver$/}).click();
  }

  async function openAdvanced(page: Page): Promise<void> {
    if (phone) {
      await page.locator('.mob-hamburger').click();
      await page.locator('.mob-menu-item', {hasText: 'Advanced'}).click();
    } else {
      await page.locator(navSelector).filter({hasText: /^Advanced$/}).click();
    }
  }

  test(`${skin}: Driver help explains Iso-Barik in both placement modes`, async ({page}) => {
    await openDriverTab(page);
    const help = page.getByRole('button', {name: helpName, exact: true});
    for (const mode of ['Standard', 'Iso-Barik']) {
      await page.getByRole('radio', {name: mode, exact: true}).check();
      await help.click();
      const dialog = page.getByRole('dialog');
      await capture(page, `${skin}-${mode.toLowerCase()}-help.png`);
      await expect(dialog).toContainText('half the net box volume');
      await expect(dialog).toContainText('a parallel pair has half the impedance');
      await expect(dialog).toContainText('6 dB less SPL and half the cone travel');
      await page.keyboard.press('Escape');
    }
  });

  test(`${skin}: Iso-Barik counts pairs and its bug switch lives in Advanced`, async ({page}) => {
    await openDriverTab(page);
    const count = page.locator(phone ? '#mob-n-drivers' : '#og-ndrivers');
    await expect(count).toHaveValue('1');
    await capture(page, `after-${skin}-driver-standard.png`);
    const isobarik = page.getByRole('radio', {name: 'Iso-Barik', exact: true});
    await isobarik.check();
    await capture(page, `after-${skin}-driver-pairs.png`);
    const labelRight = await isobarik.evaluate(input => input.closest('label')!.getBoundingClientRect().right);
    const badge = page.getByRole('button', {name: /Differs from WinISD:.*Iso-Barik/});
    const badgeLeft = await badge.evaluate(button => button.getBoundingClientRect().left);
    expect(badgeLeft - labelRight).toBeGreaterThanOrEqual(6);
    await expect(count.locator('option').first()).toHaveText('1 pair');
    await expect(count.locator('option').nth(1)).toHaveText('2 pairs');
    await expect(count.locator('option').nth(2)).toHaveText('3 pairs');
    await expect(count.locator('option').nth(3)).toHaveText('4 pairs');
    await expect(page.getByLabel('Iso-Barik pairs', {exact: true})).toHaveValue('1');
    await expect(page.getByRole('checkbox', {name: /Iso-Barik/})).toHaveCount(0);
    await count.selectOption('4');
    await expect(count).toHaveValue('4');
    await count.selectOption('1');
    await page.getByRole('button', {name: helpName, exact: true}).click();
    await capture(page, `after-${skin}-driver-help.png`);
    await page.keyboard.press('Escape');

    await openAdvanced(page);
    await capture(page, `after-${skin}-advanced.png`);
    const toggle = page.locator('[data-field-key="winisdIsobarik"] input');
    await expect(toggle).toBeVisible();
    await expect(toggle).toBeEnabled();
    await expect(toggle).not.toBeChecked();
    await page.getByRole('button', {name: 'Help: Enable WinISD bugs', exact: true}).click();
    await capture(page, `after-${skin}-advanced-help.png`);
    await expect(page.getByText(/shows one driver’s impedance regardless of the wiring/i).first()).toBeVisible();
    await page.keyboard.press('Escape');
    await toggle.check();
    await expect(toggle).toBeChecked();
    await capture(page, `after-${skin}-advanced-checked.png`);
  });
}
