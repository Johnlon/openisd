import type {Locator, Page} from '@playwright/test';
import {expect, shownBoxVolume, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

async function openWizard(page: Page, phone: boolean) {
  if (phone) {
    await forceMobileSkin(page);
    await page.setViewportSize({width: 390, height: 844});
  }
  await page.goto('/');
  if (phone) await page.getByText('New project', {exact: true}).first().click();
  else await page.locator('.tb-btn[title*="New project"]').click();
}

async function checkQtc(wizard: Locator, phone: boolean) {
  if (phone) {
    const qtc = wizard.locator('.ui-field').filter({hasText: 'Calculated Qtc'}).locator('input');
    await expect.soft(qtc).toHaveValue('0.707');
  } else {
    const qtc = wizard.locator('.readout-item').filter({hasText: 'Calculated Qtc'});
    await expect.soft(qtc).toContainText('0.707');
  }
}

async function selectCount(count: Locator, value: string | null) {
  if (value !== null) await count.selectOption(value);
}

async function typeVolume(volume: Locator, value: string | null) {
  if (value === null) return;
  await volume.fill(value);
  await volume.press('Tab');
}

for (const phone of [false, true]) {
  for (const {box, one, two} of [
    {box: 'sealed', one: 4.803, two: 9.606},
    {box: 'vented', one: 10.70, two: 21.39},
  ]) {
    for (const scenario of [
      {name: 'one driver', initialCount: '1', changedCount: null, typed: null, litres: one},
      {name: 'two drivers', initialCount: '2', changedCount: null, typed: null, litres: two},
      {name: 'typed volume after count change', initialCount: '1', changedCount: '2', typed: '23.45', litres: 23.45},
      {name: 'automatic volume after count change', initialCount: '1', changedCount: '2', typed: null, litres: two},
    ]) {
      const revisit = scenario.changedCount !== null;
      const automaticSealed = box === 'sealed' && scenario.typed === null;
      const backLabel = phone ? '◀ Back' : 'Back';
      const wizardSelector = phone ? '.mob-np-body' : '.overlay.open .modal-body';
      const footerSelector = phone ? '.mob-np-footer' : '.overlay.open .modal-footer';

      async function setUpVolume(page: Page) {
        await openWizard(page, phone);
        const wizard = page.locator(wizardSelector);
        const footer = page.locator(footerSelector);
        const next = () => footer.getByRole('button', {name: /^Next/}).click();
        const back = () => footer.getByRole('button', {name: backLabel, exact: true}).click();
        await wizard.getByText('Tang Band W5-1138SMF').first().click();
        await next();
        const count = wizard.locator('#np-ndrivers');
        await selectCount(count, scenario.initialCount);
        await next();
        await wizard.locator('#np-box-type').selectOption(box);
        await next();

        const volume = wizard.locator(`#np-${box}-volume`);
        await typeVolume(volume, scenario.typed);
        if (revisit) {
          await back();
          await back();
          await selectCount(count, scenario.changedCount);
          await next();
          await next();
        }
        if (automaticSealed) await checkQtc(wizard, phone);
        return {volume, next, footer};
      }

      test(`${phone ? 'phone' : 'desktop'} ${box}: ${scenario.name}`, async ({page}) => {
        const {volume, next, footer} = await setUpVolume(page);
        const preview = Number(await volume.inputValue());
        expect.soft(preview, 'wizard volume in litres').toBe(scenario.litres);
        await next();
        await footer.getByRole('button', {name: /^Create/}).click();
        const created = await shownBoxVolume(page);
        expect.soft(created, 'created project volume in litres').toBe(scenario.litres);
        expect(created, 'created volume matches the preview').toBe(preview);
      });
    }
  }
}
