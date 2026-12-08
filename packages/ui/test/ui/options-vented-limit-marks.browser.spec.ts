import type {Locator, Page} from '@playwright/test';
import {expect, openAMobileProject, test} from '../fixtures.js';
import {forceMobileSkin, tapMobileMenuItem} from '../fixtures/mobileSkin.js';
import {fillAndBlur} from '../fixtures/numField.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';

/** Opens Options and returns the box for each vented limit label. */
interface Host {
  open(page: Page): Promise<Locator>;
}

const hosts: Record<'desktop' | 'phone', Host> = {
  desktop: {open: async page => {
    await page.goto('/');
    await page.locator('.tb-btn[title="Options"]').click();
    const dialog = page.locator('.opt-modal');
    await expect(dialog).toBeVisible();
    return dialog;
  }},
  phone: {open: async page => {
    await page.setViewportSize(PIXEL_9);
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
    await tapMobileMenuItem(page, 'Options');
    const dialog = page.locator('.mob-dlg[aria-label="Options"]');
    await expect(dialog).toBeVisible();
    return dialog;
  }},
};

const box = (dialog: Locator, label: string): Locator =>
  dialog.locator('.ui-field', {has: dialog.page().getByText(label, {exact: true})}).locator('input');

for (const [skin, host] of Object.entries(hosts)) {
  test(`${skin}: a volume band that is inside out marks only the two volume boxes; a tuning one only the tuning boxes`, async ({page}) => {
    const dialog = await host.open(page);
    const volumes = [box(dialog, 'Min box volume'), box(dialog, 'Max box volume')];
    const tunings = [box(dialog, 'Min tuning'), box(dialog, 'Max tuning')];

    await fillAndBlur(volumes[0], '900');
    await fillAndBlur(volumes[1], '5');
    await expect(dialog.getByTestId('settings-error').first()).toContainText('Minimum volume must be below maximum volume');
    for (const input of volumes) await expect(input).toHaveClass(/\bdq-flag\b/);
    for (const input of tunings) await expect(input).not.toHaveClass(/\bdq-flag\b/);

    await fillAndBlur(volumes[1], '1200');
    await fillAndBlur(tunings[0], '200');
    await expect(dialog.getByTestId('settings-error').first()).toContainText('Minimum tuning must be below maximum tuning');
    for (const input of tunings) await expect(input).toHaveClass(/\bdq-flag\b/);
    for (const input of volumes) await expect(input).not.toHaveClass(/\bdq-flag\b/);
  });
}
