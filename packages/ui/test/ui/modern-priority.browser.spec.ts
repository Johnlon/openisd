import {expect, test} from '../fixtures.js';

for (const width of [390, 1440]) {
  test('design priorities preserve the active design and chart at ' + width, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    await page.goto('/?ui=modern');
    await page.getByRole('button', {name: 'Try an example'}).click();
    const header = page.locator('.project-description');
    const controls = page.locator('.project-description input, .drive-controls input');
    const values = () => controls.evaluateAll(nodes => nodes.map(n => n instanceof HTMLInputElement ? n.value : ''));
    await expect(header.locator('.cutoff strong')).toContainText(/\d/);
    await expect(header).not.toContainText('Voltage');
    await expect(controls).toHaveCount(4);
    const original = await values();
    const graph = page.getByLabel('Graph type', {exact: true});
    const selected = await graph.inputValue();
    const priority = page.getByLabel('Design priority');
    const metrics = page.locator('.metrics');
    for (const [label, figure, shortcut] of [
      ['Deep bass', 'Xmax used', 'Response'],
      ['Maximum output', 'Max at 50', 'Max SPL'],
      ['Amplifier load', 'Peak load', 'Impedance'],
      ['Response shape', 'Delay at 50', 'Response'],
      ['Compact box', 'Longest port', 'Response'],
      ['Balanced', 'Peak SPL', 'SPL'],
    ]) {
      await priority.selectOption({label});
      await expect(metrics).toContainText(figure);
      await expect(page.locator('.chart-buttons button').first()).toHaveText(shortcut);
      await expect(graph).toHaveValue(selected);
      expect(await values()).toEqual(original);
      await expect(page.getByRole('button', {name:'Undo'})).toBeDisabled();
      expect(await page.evaluate(() => document.body.scrollWidth)).toBeLessThanOrEqual(width);
    }
    const tuning = header.locator('input').nth(1);
    await tuning.fill('40');
    await tuning.press('Tab');
    await expect(page.locator('.enclosure-card .field-grid input').nth(1)).toHaveValue(/^40(\.0+)?$/);
    await page.getByRole('button', {name:'Sealed', exact:true}).click();
    await expect(header).toContainText('System Qtc');
    await expect(header).not.toContainText('Tuning');
    await page.goto('/');
  });
}

test('phone drive settings expand below the graph and stay linked on resize', async ({page}) => {
  await page.setViewportSize({width:390, height:900});
  await page.goto('/?ui=modern');
  await page.getByRole('button', {name:'Try an example'}).click();
  const summary = page.locator('.drive-level summary');
  const inputs = page.locator('.drive-controls input');
  await expect(summary).toContainText('2.36 W / 2.83 V');
  await expect(inputs.first()).toBeHidden();
  expect((await summary.boundingBox())!.y).toBeGreaterThan((await page.locator('.plot').boundingBox())!.y);
  await summary.click();
  await inputs.last().fill('5');
  await inputs.last().press('Tab');
  await expect(summary).toContainText('7.35 W / 5 V');
  await summary.click();
  await expect(inputs.last()).toBeHidden();
  await page.setViewportSize({width:1440, height:900});
  await expect(summary).toHaveCount(0);
  await expect(inputs.last()).toBeVisible();
  await expect(inputs.last()).toHaveValue(/^5(\.0+)?$/);
  await page.goto('/');
});

test('phone starts with a driver, a goal or a saved project', async ({page}) => {
  await page.setViewportSize({width:390, height:900});
  await page.goto('/?ui=modern');
  const button = (name: string) => page.getByRole('button', {name});
  await button('I have a project').click();
  await expect(button('Open file')).toBeVisible();
  await expect(page.getByText('Saved on this device')).toBeVisible();
  await button('Close dialog').click();
  await button('I have a driver').click();
  await expect(button('Enter my driver')).toBeVisible();
  await expect(page.getByLabel('Compare boxes before opening')).toBeChecked();
  await page.getByRole('searchbox').fill('W5-1138SMF');
  await page.locator('dialog[open] .library-row').first().click();
  await page.getByLabel('Rank designs by').selectOption('bass');
  await button('Compare designs').click();
  await page.locator('.candidate button').first().click({timeout:30000});
  await expect(page.locator('.priority-select')).toHaveValue('bass');
  await expect(page.locator('.metrics')).toContainText('F10');
  await page.locator('.priority-select').selectOption('output');
  await expect(page.locator('.metrics')).toContainText('Max at 50');
  await expect(page.locator('.project-count')).toHaveText('1');
  await page.goto('/');
});
