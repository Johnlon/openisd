/**
 * An unfinished New project wizard is never stored, so an arriving update must not reload the page under it:
 * the app offers the new version and waits (the page would otherwise discard what was typed).
 */
import {expect,openAMobileProject,openAProject,test} from '../fixtures.js';
import {myDriversJson} from '../fixtures/seedMyDrivers.js';
import {deliverWaitingBuild} from '../fixtures/updateHost.js';
import {forceMobileSkin,tapMobileMenuItem} from '../fixtures/mobileSkin.js';
import type {Page} from '@playwright/test';

async function deliverAndExpectOffer(page: Page): Promise<void> {
 await deliverWaitingBuild(page);
 await expect(page.getByTestId('update-strip')).toBeVisible();
}

test('desktop: an unfinished named project survives a page coming back into view', async({page})=>{
 const name=await fillWizardToName(page);
 await page.locator('html').dispatchEvent('visibilitychange');
 await expect(name).toHaveValue('Sunday vented draft',{timeout:2000});
});

test('desktop: an unfinished named project survives an arriving update, which is offered instead', async({page})=>{
 const name=await fillWizardToName(page);
 await deliverAndExpectOffer(page);
 await expect(name).toHaveValue('Sunday vented draft',{timeout:2000});
});

test('phone: an open New project wizard survives an arriving update, which is offered instead', async({page})=>{
 await forceMobileSkin(page);
 await page.goto('/'); await openAMobileProject(page);
 await tapMobileMenuItem(page,'New project');
 const wizard=page.locator('.mob-np-overlay');
 await expect(wizard).toBeVisible();
 await page.getByText('Tang Band W5-1138SMF').click();
 await deliverAndExpectOffer(page);
 await expect(wizard).toBeVisible({timeout:2000});
});

async function fillWizardToName(page: Page) {
 await page.goto('/'); await openAProject(page);
 await page.evaluate(raw=>localStorage.setItem('openisd_my_drivers',raw),myDriversJson([{brand:'Bench',model:'Wizard',specs:{Fs_hz:30,Qts:0.4,Qms:4,Vas_m3:0.05,Re_ohm:6.4,Sd_m2:0.02,Xmax_m:0.008}}]));
 await page.locator('.tb-btn[title*="New project"]').click();
 const wizard=page.locator('.overlay.open');
 await wizard.locator('.dlist .ditem',{hasText:'Bench Wizard'}).first().click();
 const next=()=>wizard.getByRole('button',{name:'Next',exact:true}).click();
 await next(); await next(); await wizard.getByLabel('Box type').selectOption('vented'); await next(); await next();
 const name=wizard.locator('input[type="text"]');
 await name.fill('Sunday vented draft'); await expect(name).toHaveValue('Sunday vented draft');
 return name;
}
