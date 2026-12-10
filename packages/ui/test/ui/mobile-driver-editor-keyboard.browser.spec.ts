import { devices, type Locator, type Page } from '@playwright/test';
import { expect, openAMobileProject, test } from '../fixtures.js';
import { forceMobileSkin } from '../fixtures/mobileSkin.js';

const pixel9 = devices['Pixel 9'];
// Model the visible area above the keypad without displaying a native keyboard.
const KEYPAD_HEIGHT = 341;
test.use({
  viewport: pixel9.viewport,
  deviceScaleFactor: pixel9.deviceScaleFactor,
  userAgent: pixel9.userAgent,
  isMobile: pixel9.isMobile,
  hasTouch: pixel9.hasTouch,
});

async function installVisualKeyboard(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const events = new EventTarget();
    let height: number | undefined;
    Object.defineProperty(window, 'visualViewport', { configurable: true, value: {
      get height() { return height ?? window.innerHeight; },
      get width() { return window.innerWidth; },
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      scale: 1,
      addEventListener: events.addEventListener.bind(events),
      removeEventListener: events.removeEventListener.bind(events),
    }});
    window.addEventListener('test-keyboard-height', event => {
      if (!(event instanceof CustomEvent && typeof event.detail === 'number')) return;
      height = event.detail;
      events.dispatchEvent(new Event('resize'));
    });
  });
}

async function visibleParameters(scroll: Locator, viewportHeight: number) {
  return scroll.evaluate((area, height) => {
    const clip = area.getBoundingClientRect();
    return [...area.querySelectorAll<HTMLElement>('.de-params .de-fld')].flatMap(row => {
      const field = row.getAttribute('data-field-key');
      const input = row.querySelector('input');
      const bounds = row.getBoundingClientRect();
      if (!field || !input || bounds.height === 0 || bounds.top < Math.max(0, clip.top) - 1
        || bounds.bottom > Math.min(height, clip.bottom) + 1) return [];
      const r = input.getBoundingClientRect();
      return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === input ? [field] : [];
    });
  }, viewportHeight);
}

const viewportModes = [
  {name: 'layout', resize: (page: Page, height: number) => page.setViewportSize({width: pixel9.viewport.width, height})},
  {name: 'visual', prepare: installVisualKeyboard, resize: (page: Page, height: number) =>
    page.evaluate(value => window.dispatchEvent(new CustomEvent('test-keyboard-height', {detail: value})), height)},
];

for (const mode of viewportModes) {
  test(`Pixel 9 driver editor preserves room to type Qts with a reduced ${mode.name} viewport`, async ({page}) => {
    await mode.prepare?.(page);
    const keyboard = (height: number) => mode.resize(page, height);
    await forceMobileSkin(page);
    await page.goto('/');
    await openAMobileProject(page);
    const viewport = await page.evaluate(() => ({layout: window.innerHeight, visual: window.visualViewport?.height}));
    expect(viewport.visual, JSON.stringify(viewport)).toBe(viewport.layout);
    await page.getByTestId('flash-strip').waitFor({state: 'hidden'});
    await page.locator('.mob-tab').getByText('Driver', {exact: true}).tap();
    await page.getByRole('button', {name: 'Edit', exact: true}).tap();
    const editor = page.locator('.de-phone');
    const parameters = editor.getByRole('button', {name: 'Parameters', exact: true});
    const footer = editor.locator('.de-footer');
    const scroll = editor.locator('.de-scroll');
    const qts = editor.locator('[data-field-key="Qts"] input');

    await parameters.tap();
    await keyboard(KEYPAD_HEIGHT);
    await expect(parameters).toBeVisible();
    await expect(footer).toBeVisible();
    await keyboard(pixel9.viewport.height);

    await qts.tap();
    await keyboard(KEYPAD_HEIGHT);
    await expect.poll(async () => (await visibleParameters(scroll, KEYPAD_HEIGHT)).length).toBeGreaterThanOrEqual(3);
    expect(await visibleParameters(scroll, KEYPAD_HEIGHT)).toContain('Qts');
    await expect(parameters).toBeHidden();
    await expect(footer).toBeHidden();

    await qts.selectText();
    await page.keyboard.insertText('0.42');
    await expect(qts).toHaveValue('0.42');
    await expect(qts).toBeFocused();

    await keyboard(pixel9.viewport.height);
    await expect(qts).toBeFocused();
    await expect(parameters).toBeInViewport({ratio: 1});
    await expect(footer).toBeInViewport({ratio: 1});
    await expect(qts).toHaveValue('0.42');
    await editor.locator('.de-more').tap();
    await expect(editor.locator('.de-more-menu')).toBeVisible();
  });
}
