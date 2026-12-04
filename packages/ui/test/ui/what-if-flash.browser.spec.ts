import {expect, openAProject, setFocusedBoxVolume, test} from '../fixtures.js';

test('a flash dismiss button leaves the overlapping What-if field clickable', async ({page}) => {
  await page.setViewportSize({width: 1080, height: 800});
  await page.goto('/');
  await openAProject(page);
  await setFocusedBoxVolume(page, 0.012);

  // Keep the Save all notice visible while the viewport is resized and the field is clicked.
  const now = Date.now();
  await page.clock.install({time: now});
  await page.clock.pauseAt(now + 60_000);
  await page.locator('.tb-btn[title^="Save all"]').click();
  await page.locator('.save-rail .what-if-btn').click();
  await expect(page.locator('.what-if-panel')).toBeVisible();
  const dismiss = page.getByRole('button', {name: 'Dismiss message'});
  await expect(page.locator('.flash')).toContainText('Saved 1 project');
  await expect(dismiss).toBeVisible();

  const fields = page.locator('.what-if-panel input[data-numinput]:not([readonly])');
  const button = (await dismiss.boundingBox())!;
  // The notice is centred and the panel is anchored to the bottom right. The field therefore
  // moves twice as far as the notice on each axis when the window is resized.
  const overlap = await fields.evaluateAll((inputs, flash) => inputs.map((input, index) => {
    const field = input.getBoundingClientRect();
    const dx = Math.round(2 * (flash.x + flash.width / 2 - field.x - field.width / 2));
    const dy = Math.round(2 * (flash.y + flash.height / 2 - field.y - field.height / 2));
    return {index, width: innerWidth + dx, height: innerHeight + dy, distance: Math.abs(dx) + Math.abs(dy)};
  }).filter(size => size.width >= 800 && size.width <= 1400 && size.height >= 720 && size.height <= 960)
    .sort((a, b) => a.distance - b.distance)[0], button);
  expect(overlap, 'a desktop window can place the notice over a What-if input').toBeDefined();
  await page.setViewportSize({width: overlap!.width, height: overlap!.height});
  const field = fields.nth(overlap!.index);
  const resizedButton = (await dismiss.boundingBox())!;
  const target = {x: resizedButton.x + resizedButton.width / 2, y: resizedButton.y + resizedButton.height / 2};
  const input = (await field.boundingBox())!;
  expect(target.x).toBeGreaterThan(input.x);
  expect(target.x).toBeLessThan(input.x + input.width);
  expect(target.y).toBeGreaterThan(input.y);
  expect(target.y).toBeLessThan(input.y + input.height);

  await page.mouse.click(target.x, target.y);
  await expect(field).toBeFocused({timeout: 1000});
  await expect(dismiss).toBeVisible();
});
