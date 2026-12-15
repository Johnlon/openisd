import type {Page} from '@playwright/test';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {noteDot} from '../fixtures/problemBar.js';

const scenarios = [
  {name: 'desktop', noteTab: (page: Page) => page.locator('.project-nav li', {hasText: /^Passive Radiator$/}), async signal(page: Page) { await page.locator('.project-nav li', {hasText: 'Signal'}).click(); }, warning: '#og-pr-excursion-advice', count: '#og-pr-count', async open(page: Page) {
    await page.goto('/');
    await openAProject(page);
    await page.locator('.project-nav li', {hasText: 'Signal'}).click();
    await page.getByLabel('System input power', {exact: true}).fill('10');
    await page.getByLabel('System input power', {exact: true}).press('Tab');
    await page.locator('.project-nav li', {hasText: 'Box'}).click();
    await page.locator('#og-box-type').selectOption('box-passive-radiator');
    await page.locator('.project-nav li', {hasText: 'Passive Radiator'}).click();
    await page.locator('#og-pr-edit').click();
  }},
  {name: 'phone', noteTab: (page: Page) => page.locator('.mob-tab', {hasText: /^Box$/}), async signal(page: Page) { await page.locator('.mob-tab', {hasText: 'Signal'}).click(); }, warning: '#mob-pr-excursion-advice', count: '#mob-pr-count', async open(page: Page) {
    await page.setViewportSize({width: 390, height: 844});
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
    await page.locator('.mob-tab', {hasText: 'Signal'}).click();
    await page.getByLabel('Power', {exact: true}).fill('10');
    await page.getByLabel('Power', {exact: true}).press('Tab');
    await page.locator('.mob-tab', {hasText: 'Box'}).click();
    await page.locator('#mob-box-type').selectOption('box-passive-radiator');
    await page.locator('#mob-pr-edit').click();
  }},
] as const;

for (const scenario of scenarios) {
  test(`${scenario.name}: exceeding Xmax stays visible as a caution and marks its tab`, async ({appPage: page}) => {
    await scenario.open(page);
    const editor = page.getByRole('dialog', {name: "Edit Project's Passive Radiator"});
    await editor.getByRole('tab', {name: 'Parameters'}).click();
    await editor.locator('#pr-editor-xmax').fill('4');
    await editor.locator('#pr-editor-xmax').press('Tab');
    await editor.getByRole('button', {name: 'OK', exact: true}).click();
    await expect(page.locator(scenario.warning)).toHaveCount(0);
    const count = page.locator(scenario.count);
    await expect(count).toBeVisible();
    await scenario.signal(page);
    await expect(noteDot(scenario.noteTab(page))).toHaveCount(1);
    await scenario.noteTab(page).click();
    await expect(count).toBeVisible();
    const mark = page.locator('.ui-field', {has: page.locator(scenario.count)}).locator('.ui-field-dq-btn');
    await expect(mark).toHaveAttribute('data-severity', 'caution');
    await mark.click();
    // The caution is the count box's own note (the page also carries a colour-key note).
    const caution = page.locator('.ui-field', {has: page.locator(scenario.count)}).getByRole('note');
    await expect(caution).toContainText('exceeds Xmax');
    await expect(caution).toContainText('signal power');
  });
}
