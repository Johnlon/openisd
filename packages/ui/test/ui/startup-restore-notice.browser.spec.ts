import {readFileSync} from 'node:fs';
import type {Page} from '@playwright/test';
import {z} from 'zod';
import {expect, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

// TASK-2347: on every start the app said "Project opened: <name>" for a project that was only being
// restored in the background, while another project was on display. Restoring the open projects at
// start-up opens nothing new, so it must not announce anything. Two genuine starts on one profile,
// two projects open, the second one focused.

const GOLDENS = 'packages/persistence/test/goldens/one-project';
const SEEDED = 'task-2347-seeded';
const FOCUSED_ID = '00000000-0000-4000-8000-000000000006';

const dumpSchema = z.object({openisd_state: z.string()});
const projectSchema = z.object({saved: z.object({meta: z.object({}).passthrough()}).passthrough()}).passthrough();
const sessionSchema = z.object({entries: z.array(z.unknown()), focusedId: z.string()});

function openEntries(): {id: string; text: string; modified: string; traceHidden: boolean}[] {
  return [5, 6].map((layout, i) => {
    const dump = dumpSchema.parse(JSON.parse(readFileSync(`${GOLDENS}/dump-layout-${layout}.json`, 'utf8')));
    const project = projectSchema.parse(JSON.parse(dump.openisd_state));
    const id = `00000000-0000-4000-8000-00000000000${layout}`;
    const name = i === 0 ? 'Background A' : 'Focused B';
    const text = JSON.stringify({...project, id, label: name, saved: {...project.saved, meta: {...project.saved.meta, name}}});
    return {id, text, modified: '', traceHidden: false};
  });
}

/** Seeds the two open projects once, before the first start only, and records every notice the app
 *  shows from the first moment of each start. */
async function seedAndWatch(page: Page): Promise<void> {
  await page.addInitScript(({entries, seeded, focusedId}) => {
    if (!localStorage.getItem(seeded)) {
      localStorage.setItem(seeded, '1');
      localStorage.setItem('openisd_open_sessions', JSON.stringify({entries, focusedId}));
    }
    const seen: string[] = [];
    Reflect.set(window, 'startNotices', seen);
    new MutationObserver(() => {
      for (const el of document.querySelectorAll('.flash, .mob-flash-banner, [data-testid="flash-strip"]')) {
        const text = el.textContent?.trim() ?? '';
        if (text && !seen.includes(text)) seen.push(text);
      }
    }).observe(document, {subtree: true, childList: true, characterData: true});
  }, {entries: openEntries(), seeded: SEEDED, focusedId: FOCUSED_ID});
}

async function notices(page: Page): Promise<string[]> {
  return z.array(z.string()).parse(await page.evaluate((): unknown => Reflect.get(window, 'startNotices')));
}

async function openSession(page: Page): Promise<string> {
  const text = await page.evaluate(() => localStorage.getItem('openisd_open_sessions') ?? '{}');
  const session = sessionSchema.safeParse(JSON.parse(text));
  return session.success ? `${session.data.entries.length} ${session.data.focusedId}` : 'unreadable';
}

for (const skin of ['desktop', 'phone'] as const) {
  test.describe(skin, () => {
    test.use({viewport: skin === 'phone' ? {width: 390, height: 844} : {width: 1440, height: 900}});
    const appShown = (page: Page) => page.locator(skin === 'phone' ? '.mob-project-title' : '.original-root').first();

    test.beforeEach(async ({page}) => {
      if (skin === 'phone') await forceMobileSkin(page);
      else await page.addInitScript(() => {
        localStorage.setItem('openisd_view', JSON.stringify({ui: {splashSeen: true, skinOverride: 'original'}}));
      });
      await seedAndWatch(page);
    });

    test('restoring the open projects at start-up announces nothing, start after start', async ({page}) => {
      for (const start of [1, 2]) {
        await page.goto('/');
        // Both projects are still open, the second one focused, and the app is on screen.
        await expect.poll(() => openSession(page)).toBe(`2 ${FOCUSED_ID}`);
        await expect(appShown(page)).toBeVisible();
        // Proving an absence needs a settle: the start-up notice, when it was shown, came within the
        // first second of the project being on display. Other notices (storage use) may come and go.
        // eslint-disable-next-line playwright/no-wait-for-timeout
        await page.waitForTimeout(1000);
        expect(await notices(page), `start ${start}`).not.toContainEqual(expect.stringContaining('Project opened'));
      }
    });
  });
}
