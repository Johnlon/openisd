import {test,expect} from '../fixtures.js';

test('compare all six families and keep the original when opening an alternative',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.goto('/?ui=modern');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  await button('Try an example').click();
  await button('Explore alternatives').click();
  await button('Compare designs').click();
  const guide=page.locator('.design-guide');
  await expect(guide.locator('.candidate')).toHaveCount(3,{timeout:30000});
  await expect(page.locator('.project-count')).toHaveText('1');
  await button('Show all designs').click();
  for(const family of ['Sealed','Ported','Passive radiator','4th-order bandpass','6th-order bandpass','Series-tuned bandpass']) {
    await expect(guide.locator('.candidate h3').filter({hasText:family}).first()).toBeVisible();
  }
  const row=guide.locator('.candidate').filter({hasText:'Passive radiator'}).first();
  const f3=await row.locator('.candidate-f3').innerText();
  await row.getByRole('button',{name:'Open design'}).click();
  await expect(page.locator('.project-count')).toHaveText('2');
  await expect(page.locator('.cutoff strong')).toContainText(f3);
  await page.locator('.projects-button').click();
  await page.locator('dialog[open] .library-row').filter({hasText:'Compact vented speaker'}).first().click();
  await expect(page.locator('.project-description input').first()).toHaveValue(/^11(\.0+)?$/);
  await page.goto('/');
});

test('goal search is cancellable and honours a model filter',async({page})=>{
  await page.setViewportSize({width:320,height:900});
  await page.goto('/?ui=modern');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const finder=page.getByRole('button',{name:'Help me choose a driver'});
  await expect(finder).toBeVisible();
  await finder.click();
  await expect(page.getByRole('searchbox')).toHaveCount(0);
  await button('Music subwoofer').click();
  await button('Find drivers and boxes').click();
  await button('Cancel search').click();
  await page.getByText('Driver preferences (optional)').click();
  await page.getByLabel('Brand or model').fill('W5-1138SMF');
  await button('Find drivers and boxes').click();
  await expect(page.locator('.candidate').first()).toContainText('W5-1138SMF',{timeout:30000});
  await expect(page.locator('.project-count')).toHaveCount(0);
  await button('Edit requirements').click();
  await page.getByText('Driver preferences (optional)').click();
  await page.getByLabel('Brand or model').fill('NoSuchBrand9999999');
  await button('Find drivers and boxes').click();
  await expect(page.locator('.design-guide [role=alert]')).toContainText('No matching drivers');
  await page.goto('/');
});

test('all example digits fit at 320px and a driver can go straight to a comparison',async({page})=>{
  await page.setViewportSize({width:320,height:900});
  await page.goto('/?ui=modern');
  await page.getByRole('button',{name:'I have a driver'}).click();
  await expect(page.getByLabel('Compare boxes before opening')).toBeChecked();
  await page.getByRole('searchbox').fill('W5-1138SMF');
  await page.locator('dialog[open] .library-row').first().click();
  await expect(page.locator('.design-guide')).toContainText('W5-1138SMF');
  await expect(page.locator('.project-count')).toHaveCount(0);
  await page.getByRole('button',{name:'Close assistant'}).click();
  await page.getByRole('button',{name:'Try an example'}).click();
  const inputs=page.locator('.project-description input');
  await expect(inputs).toHaveCount(2);
  expect(await inputs.evaluateAll(ns=>ns.every(n=>n.clientWidth>=n.scrollWidth))).toBe(true);
  await page.locator('.example-help summary').click();
  await expect(page.locator('.example-help ol')).toBeVisible();
  await page.goto('/');
});

test('recommend drivers from a goal without any driver input',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.goto('/?ui=modern');
  await page.getByRole('button',{name:'Help me choose a driver'}).click();
  await page.getByRole('button',{name:'Music subwoofer'}).click();
  await expect(page.getByLabel('Brand or model')).toBeHidden();
  await page.getByRole('button',{name:'Find drivers and boxes'}).click();
  const drivers=page.locator('.candidate .driver-name');
  await expect(drivers.first()).toBeVisible({timeout:30000});
  const names=await drivers.allTextContents();
  expect(new Set(names).size).toBeGreaterThan(1);
  await expect(page.locator('.project-count')).toHaveCount(0);
  await page.locator('.candidate button').first().click();
  await expect(page.locator('.project-driver')).toHaveText(names[0]);
  await page.goto('/');
});

test('space first carries the cabinet limit into a search without a model',async({page})=>{
  await page.setViewportSize({width:320,height:900});
  await page.goto('/?ui=modern');
  const button=(name:string)=>page.getByRole('button',{name});
  await button('I have a box or a space').click();
  await expect(page.locator('.space-total')).toContainText('22.34');
  await button('Use this space').click();
  await button('Music subwoofer').click();
  await expect(page.locator('.space-summary')).toContainText('22.34');
  await button('Find drivers and boxes').click();
  await expect(page.locator('.candidate').first()).toBeVisible({timeout:30000});
  await expect(page.locator('.candidate').first()).toContainText('Net air limit');
  await button('Edit requirements').click();
  await button('Edit space').click();
  await expect(page.locator('.space-total')).toContainText('22.34');
  await page.goto('/');
});

test('a plan can be checked for space before a driver is chosen',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.goto('/?ui=modern');
  await page.getByRole('button',{name:'Check my design'}).click();
  await expect(page.locator('.plan-result')).toContainText('2.66');
  const fields=page.locator('.design-guide .field-grid input');
  await fields.nth(3).fill('16');
  await fields.nth(3).press('Tab');
  await expect(page.locator('.design-guide [role=alert]')).toContainText('Two panels');
  await expect(page.getByRole('button',{name:'Use this space'})).toHaveCount(0);
  await page.getByLabel('Measurements').selectOption('inside');
  await expect(page.locator('.plan-result')).toContainText('9.00');
  await expect(page.locator('.project-count')).toHaveCount(0);
  await page.goto('/');
});

test('phone New project starts independently and keeps the open design',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.goto('/?ui=modern');
  const button=(name:string)=>page.getByRole('button',{name});
  const dialog=page.locator('dialog[open]');
  const start=async()=>{
    await page.locator('.projects-button').click();
    await button('New project').click();
    await expect(dialog.locator('.start-choice')).toHaveCount(4);
    await expect(page.getByRole('searchbox')).toHaveCount(0);
  };
  await start();
  await button('Close dialog').click();
  await button('Try an example').click();
  const volume=page.locator('.project-description input').first();
  await volume.fill('13');
  await volume.press('Tab');
  await start();
  await dialog.getByRole('button',{name:'Check my design'}).click();
  await expect(dialog.locator('.plan-result')).toBeVisible();
  await button('Close assistant').click();
  await start();
  await dialog.getByRole('button',{name:'I have a driver'}).click();
  await page.getByRole('searchbox').fill('W5-1138SMF');
  await dialog.locator('.library-row').first().click();
  await expect(page.getByLabel('Drivers to use')).toBeVisible();
  await button('Close assistant').click();
  await start();
  await dialog.getByRole('button',{name:'I have a box or a space'}).click();
  await button('Use this space').click();
  await button('Music subwoofer').click();
  await expect(dialog.locator('.space-summary')).toContainText('22.34');
  await button('Close assistant').click();
  await start();
  await dialog.getByRole('button',{name:'Help me choose a driver'}).click();
  await button('Music subwoofer').click();
  await expect(dialog.locator('.space-summary')).toHaveCount(0);
  await page.getByText('Driver preferences (optional)').click();
  await page.getByLabel('Brand or model').fill('W5-1138SMF');
  await button('Find drivers and boxes').click();
  await dialog.locator('.candidate button').first().click({timeout:30000});
  await expect(page.locator('.project-count')).toHaveText('2');
  await page.locator('.projects-button').click();
  await dialog.locator('.library-row').filter({hasText:'Compact vented speaker'}).first().click();
  await expect(volume).toHaveValue(/^13(\.0+)?$/);
  await page.goto('/');
});

test('driver size defaults to inches and changing units preserves both bounds',async({page})=>{
  await page.setViewportSize({width:320,height:900});
  await page.goto('/?ui=modern');
  const button=(name:string)=>page.getByRole('button',{name});
  await button('Help me choose a driver').click();
  await button('Music subwoofer').click();
  await page.locator('.driver-preferences summary').click();
  const min=page.getByLabel('Minimum size'),max=page.getByLabel('Maximum size');
  await expect(button('Inches')).toHaveAttribute('aria-pressed','true');
  const sizes=[1,1.5,2,2.5,3,3.5,4,4.5,5,5.5,6,6.5,7,7.5,8,9,10,11,12,13,14,15,16,17,18,19,20,21];
  for(const select of [min,max])await expect(select.locator('option')).toHaveText(['Any',...sizes.map(n=>n+' in')]);
  await min.selectOption({label:'6.5 in'});
  await max.selectOption({label:'10 in'});
  await button('Centimetres').click();
  await expect(min.locator('option:checked')).toHaveText('16.51 cm');
  await expect(max.locator('option:checked')).toHaveText('25.4 cm');
  await max.selectOption({label:'20.32 cm'});
  await button('Inches').click();
  await expect(min.locator('option:checked')).toHaveText('6.5 in');
  await expect(max.locator('option:checked')).toHaveText('8 in');
  await page.goto('/');
});
