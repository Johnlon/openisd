import type {Page} from '@playwright/test';
import {z} from 'zod';
import {goldenText} from '../../../persistence/test/fixtures/goldens.js';
import {expect, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';
import {PIXEL_9} from '../fixtures/phoneSizes.js';

async function restoreProjectsWithUnreadableEntries(page: Page): Promise<void> {
  const dumpSchema = z.object({openisd_state: z.string()});
  const savedProject = z.object({
    saved: z.object({meta: z.object({name: z.string()}).passthrough()}).passthrough(),
  }).passthrough();
  const entries = [5, 6].map(layout => {
    const dump = dumpSchema.parse(JSON.parse(goldenText('one-project', `dump-layout-${layout}.json`)));
    const project = savedProject.parse(JSON.parse(dump.openisd_state));
    const id = `00000000-0000-4000-8000-00000000000${layout}`;
    const label = `Sealed box ${layout}`;
    const saved = {...project.saved, meta: {...project.saved.meta, name: label}};
    const text = JSON.stringify({...project, id, label, saved});
    return {id, text, modified: '2026-01-01T00:00:00Z', traceHidden: false};
  });
  const refused = Array.from({length: 5}, (_, i) => ({
    id: `00000000-0000-4000-8000-00000000001${i}`, text: '{}', modified: '', traceHidden: false,
  }));
  await page.addInitScript(record => {
    localStorage.setItem('openisd_open_sessions', record);
  }, JSON.stringify({entries: [...entries, ...refused], focusedId: entries[1]?.id}));
  await page.goto('/');
}

test('restored project messages fit above the phone tabs and can be read or dismissed', async ({page}) => {
  await page.setViewportSize(PIXEL_9);
  await forceMobileSkin(page);
  await restoreProjectsWithUnreadableEntries(page);

  const banner = page.getByTestId('flash-strip');
  await expect(banner).toContainText('Could not restore 5 of your open projects');
  await expect(banner).toContainText('They are kept in Options › Your data › Backups.');
  expect(await banner.evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(65);

  const message = banner.getByRole('status');
  expect(await message.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
  await message.press('End');
  await expect.poll(() => message.evaluate(el => el.scrollTop)).toBeGreaterThan(0);

  const dismiss = banner.getByRole('button', {name: 'Dismiss message'});
  const size = await dismiss.evaluate(el => {
    const {width, height} = el.getBoundingClientRect();
    return Math.min(width, height);
  });
  expect(size).toBeGreaterThanOrEqual(44);
  await dismiss.click();
  await expect(banner).toBeHidden();
  await expect(page.locator('.mob-project-title')).toHaveText('Sealed box 6');
});

test('restored project messages can be dismissed on desktop', async ({page}) => {
  await restoreProjectsWithUnreadableEntries(page);

  const banner = page.locator('.flash');
  await expect(banner).toContainText('Could not restore 5 of your open projects');
  expect(await banner.evaluate(el => el.getBoundingClientRect().height)).toBeLessThan(72);
  await banner.getByRole('button', {name: 'Dismiss message'}).click();
  await expect(banner).toBeHidden();
});
