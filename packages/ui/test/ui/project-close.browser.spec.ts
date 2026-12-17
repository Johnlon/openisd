import type {Page} from '@playwright/test';
import {expect,test} from '../fixtures.js';

async function openList(page:Page,classic:boolean) {
  if(classic){
    await page.getByRole('button',{name:'Classic',exact:true}).click();
    await page.locator('.mob-tab').filter({hasText:/^Box$/}).click();
    await page.locator('.mob-hamburger').click();
  } else await page.locator('.projects-button').click();
}

async function returnToLibrary(page:Page,classic:boolean) {
  if(classic){
    await page.getByRole('button',{name:'Modern preview'}).click();
    await page.locator('.projects-button').click();
  }
}

for (const classic of [false,true]) {
  test((classic?'Classic phone':'Modern')+' close offers cancel, save and abandon on the selected project',async({page})=>{
    await page.setViewportSize({width:390,height:900});
    await page.goto('/?ui=modern');
    const click=(name:string)=>page.getByRole('button',{name,exact:true}).click();
    await click('Try an example');
    const volume=page.locator('.project-heading .volume-field input');
    await expect(volume).toHaveValue('11.00');
    await volume.fill('13.75');
    await volume.press('Tab');
    await openList(page,classic);
    const close=page.locator(classic?'.mob-open-project-close':'dialog[open] button[aria-label^="Close Compact"]');
    await close.click();
    await expect(page.getByRole('button',{name:'Save and close'})).toBeVisible();
    await click('Cancel');
    await expect(close).toBeVisible();
    await close.click();
    await click('Save and close');
    await expect(close).toHaveCount(0);
    await returnToLibrary(page,classic);
    const saved=page.locator('dialog[open] .library-row').filter({hasText:'Compact vented speaker'});
    await saved.click();
    await expect(volume).toHaveValue('13.75');
    await volume.fill('17');
    await volume.press('Tab');
    await openList(page,classic);
    await close.click();
    await click('Abandon changes');
    await returnToLibrary(page,classic);
    await saved.click();
    await expect(volume).toHaveValue('13.75');
    await page.goto('/');
  });
}

test('an unchanged shared design with no local copy needs an explicit close decision',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.goto('/?ui=modern');
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click();
  await click('Try an example');
  await click('Share');
  await expect.poll(()=>page.url()).toContain('s=');
  const url=new URL(page.url());
  url.searchParams.set('ui','modern');
  await page.evaluate(()=>localStorage.clear());
  await page.goto('about:blank');
  await page.goto(url.href);
  await page.locator('.projects-button').click();
  await expect(page.getByText('No saved projects yet.')).toBeVisible();
  await click('Close Compact vented speaker');
  await expect(page.getByRole('button',{name:'Save and close'})).toBeVisible();
  await click('Save and close');
  await expect(page.getByText('No saved projects yet.')).toHaveCount(0);
  await page.locator('dialog[open] .library-row').click();
  await expect(page.locator('.project-heading .volume-field input')).toHaveValue('11.00');
  await page.goto('/');
});

test('a failed save leaves the project open with its edits',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.addInitScript(()=>{
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key==='openisd_projects' && Reflect.get(window,'failProjectWrites')){
        throw new DOMException('Storage full','QuotaExceededError');
      }
      original.call(this,key,value);
    };
  });
  await page.goto('/?ui=modern');
  const click=(name:string)=>page.getByRole('button',{name,exact:true}).click();
  await click('Try an example');
  const volume=page.locator('.project-heading .volume-field input');
  await volume.fill('14.25');
  await volume.press('Tab');
  await page.locator('.projects-button').click();
  await click('Close Compact vented speaker');
  await page.evaluate(()=>Reflect.set(window,'failProjectWrites',true));
  await click('Save and close');
  await click('Not now');
  await click('Close dialog');
  await expect(volume).toHaveValue('14.25');
  await expect(page.locator('.project-count')).toHaveText('1');
  await page.goto('/');
});
