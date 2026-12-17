import {expect, test} from '../fixtures.js';

for (const width of [390, 1440]) {
  test('Modern and Classic share unsaved edits and a single project at ' + width, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/?ui=modern');
    await page.getByRole('button', {name: 'Try an example'}).click();
    const modern = page.locator('.project-heading .volume-field input');
    await expect(modern).toHaveValue(/^11(\.0+)?$/);
    await page.getByRole('button', {name: 'Pin baseline'}).click();
    await modern.fill('13.75');
    await modern.press('Tab');
    await expect(page.locator('.enclosure-card .volume-field input')).toHaveValue('13.75');
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
    await page.getByRole('button', {name: 'Classic', exact: true}).click();
    await page.locator(width === 390 ? '.mob-tab' : '.project-nav li').filter({hasText: /^Box$/}).click();
    const classic = page.locator(width === 390 ? '#mob-box-volume' : '#og-box-volume');
    await expect(classic).toHaveValue('13.75');
    await classic.fill('12.25');
    await classic.press('Tab');
    await page.getByRole('button', {name: 'Modern preview'}).click();
    await expect(modern).toHaveValue('12.25');
    await expect(page.getByRole('button', {name: 'Clear baseline'})).toBeVisible();
    await page.getByRole('button', {name: 'Undo'}).click();
    await expect(modern).toHaveValue('13.75');
    await page.getByRole('button', {name: 'Redo'}).click();
    await expect(modern).toHaveValue('12.25');
    await expect(page.locator('.project-count')).toHaveText('1');
    await page.getByRole('button', {name: 'Save project', exact: true}).click();
    await page.goto('/');
    await page.locator(width === 390 ? '.mob-tab' : '.project-nav li').filter({hasText: /^Box$/}).click();
    await expect(classic).toHaveValue('12.25');
    await expect(page.locator('.return-modern')).toHaveCount(0);
  });
}

test('both chambers and the drive field fit together on a phone', async ({page}) => {
  await page.setViewportSize({width: 390, height: 900});
  await page.goto('/?ui=modern');
  await page.getByRole('button', {name: 'Try an example'}).click();
  for (const name of ['4th-order bandpass', '6th-order bandpass', 'Series-tuned bandpass']) {
    await page.getByRole('button', {name, exact: true}).click();
    await expect(page.locator('.project-heading .volume-field input')).toHaveCount(2);
    expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(390);
  }
  await page.getByRole('button', {name: 'Classic', exact: true}).click();
  await page.goto('/');
});

test('driver changes remain a draft until applied and can be undone', async ({page}) => {
  await page.goto('/?ui=modern');
  await page.getByRole('button', {name: 'Try an example'}).click();
  const name = page.locator('.project-driver');
  await expect(name).toContainText('W5-1138SMF');
  await page.getByRole('button', {name: 'Choose driver'}).click();
  await page.getByRole('button', {name: 'Enter my driver'}).click();
  await page.getByLabel('Model', {exact: true}).fill('Custom');
  await page.getByRole('button', {name: 'Cancel'}).click();
  await expect(name).toContainText('W5-1138SMF');
  await page.getByRole('button', {name: 'Edit T/S'}).click();
  await page.getByLabel('Model', {exact: true}).fill('Revised');
  await page.getByRole('button', {name: 'Use this driver'}).click();
  await expect(name).toContainText('Revised');
  await page.getByRole('button', {name: 'Undo'}).click();
  await expect(name).toContainText('W5-1138SMF');
  await page.goto('/');
});

test('opening the picker while the sample is loading honours the later selection', async ({page}) => {
  let release = () => {};
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const pattern = '**/catalogue.json';
  await page.route(pattern, async route => {
    await waiting;
    await route.continue();
  });
  try {
    await page.goto('/?ui=modern', {waitUntil: 'domcontentloaded'});
    await page.getByRole('button', {name: 'Try an example'}).click();
    await page.getByRole('button', {name: 'Start a design'}).click();
    await page.getByRole('searchbox').fill('E150HE-44');
    release();
    await page.locator('dialog[open] .library-row').first().click();
    await expect(page.locator('.project-driver')).toContainText('E150HE-44');
    await expect(page.locator('.project-count')).toHaveText('1');
  } finally {
    release();
    await page.unroute(pattern);
    await page.goto('/');
  }
});

test('OpenISD icon menus switch skins and keep the unsaved project',async({page})=>{
  await page.setViewportSize({width:390,height:900});
  await page.goto('/?ui=modern');
  const button=(name:string)=>page.getByRole('button',{name,exact:true});
  const icon=page.locator('.brand img');
  await icon.click();
  const menu=page.getByRole('dialog',{name:'OpenISD menu'});
  await expect(menu).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await button('Try an example').click();
  const volume=page.locator('.project-heading .volume-field input');
  await volume.fill('13.75');
  await volume.press('Tab');
  await button('OpenISD menu').press('Enter');
  await button('Switch to Classic').click();
  await page.locator('.mob-tab').filter({hasText:/^Box$/}).click();
  await expect(page.locator('#mob-box-volume')).toHaveValue('13.75');
  await page.locator('.mob-brand img').click();
  await button('Switch to Modern').click();
  await expect(volume).toHaveValue('13.75');
  await expect(page.locator('.project-count')).toHaveText('1');
  await icon.click();
  await menu.getByRole('button',{name:'New project'}).click();
  await expect(page.locator('dialog[open] .start-choice')).toHaveCount(4);
  await page.goto('/');
});
