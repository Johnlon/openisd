import {fileURLToPath} from 'node:url';
import {expect, test} from '../fixtures.js';

test.describe('Maximum power chart data for a passive radiator', () => {
  test.use({viewport: {width: 1440, height: 900}});

  for (const [file, watts] of [['0p1mm.wpr', 0.036886993], ['19mm.wpr', 43.813045]] as const) {
    test(`shows the 10 Hz value for ${file}`, async ({page}) => {
      await page.goto('/');
      const project = fileURLToPath(new URL(`../../../design/test/fixtures/pr-max-power/${file}`, import.meta.url));
      await page.locator('.original-root input[type=file]').setInputFiles(project);
      await page.locator('.chart-select').click();
      await page.locator('.chart-item').getByText('Maximum Power', {exact: true}).click();
      await page.getByRole('button', {name: 'Data', exact: true}).click();
      const table = page.getByRole('dialog', {name: 'Maximum power data'});
      const row = table.getByRole('row').filter({has: page.getByRole('cell', {name: /^10(?:\.00)?$/})});
      const power = Number(await row.getByRole('cell').nth(1).textContent());
      // Allow the default circuit's measured difference from WinISD and Data table rounding.
      expect(power).toBeGreaterThanOrEqual(watts * 0.96);
      expect(power).toBeLessThanOrEqual(watts * 1.04);
    });
  }
});
