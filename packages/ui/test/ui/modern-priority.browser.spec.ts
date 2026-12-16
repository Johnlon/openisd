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
