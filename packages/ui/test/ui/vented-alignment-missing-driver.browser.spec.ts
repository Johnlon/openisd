import type {Page} from '@playwright/test';
import {writeFileSync} from 'node:fs';
import {openISDProjectSessionJsonSchema} from '../../../design/domain/openisdSchema.js';
import {expect, openAProject, openAMobileProject, openTab, shownBoxVolume, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {readCompleteDriverProject} from '../fixtures/sampleProject.js';

async function openAlignment(page: Page, file: string, phone: boolean, incomplete: boolean) {
  const project = openISDProjectSessionJsonSchema.parse(JSON.parse(readCompleteDriverProject().toString()));
  const chamber = project.saved.box.vented.chamber;
  chamber.volume_m3 = 0.02345;
  chamber.tuning_goal_hz = {state: 'E', value: 47.77};
  project.edited = null;
  if (incomplete) project.saved.driverEmbedding.device.specs.woofer = {Re_ohm: {state: 'E', value: 6}};
  writeFileSync(file, JSON.stringify(project));

  if (phone) {
    await forceMobileSkin(page);
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/');
    await openAMobileProject(page, file);
    await openTab(page, 'Box');
    await page.locator('.mob-clink', {hasText: 'Choose alignment'}).click();
  } else {
    await page.goto('/');
    await openAProject(page, file);
    await page.getByRole('button', {name: 'Alignment', exact: true}).click();
  }
  const dialog = page.locator(phone ? '.mob-align-sheet' : '.alignment-modal');
  return {
    dialog,
    picker: dialog.locator('select'),
    result: dialog.locator('input[readonly]'),
    accept: dialog.getByRole('button', {name: 'Accept', exact: true}),
    cancel: dialog.getByRole('button', {name: 'Cancel', exact: true}),
  };
}

for (const phone of [false, true]) {
  const skin = phone ? 'phone' : 'desktop';

  test(`${skin} vented alignment with a Re-only driver`, async ({page}, info) => {
    const {dialog, picker, result, accept, cancel} = await openAlignment(page, info.outputPath('vented.owpr'), phone, true);
    for (const choice of ['bb4', 'ebs6']) {
      await picker.selectOption(choice);
      await expect.soft(result.nth(0), choice).toHaveValue('—');
      await expect.soft(result.nth(1), choice).toHaveValue('—');
      await expect.soft(accept, choice).toBeDisabled();
      await expect.soft(dialog.getByText('Missing driver figures: Fs, Qts, Vas.', {exact: true})).toBeVisible();
    }
    await cancel.click();
    expect(await shownBoxVolume(page)).toBe(23.45);
  });

  test(`${skin} vented alignment with a complete driver`, async ({page}, info) => {
    const {picker, result, accept, cancel} = await openAlignment(page, info.outputPath('vented.owpr'), phone, false);
    for (const [choice, volume, tuning] of [['bb4', '19.27', '37.0'], ['ebs6', '54.52', '22.4']]) {
      await picker.selectOption(choice);
      await expect(result.nth(0)).toHaveValue(volume);
      await expect(result.nth(1)).toHaveValue(tuning);
      await expect(accept).toBeEnabled();
    }
    await cancel.click();
    expect(await shownBoxVolume(page)).toBe(23.45);
  });
}
