import { devices, type Locator, type Page } from '@playwright/test';
import { expect, openAMobileProject, test } from '../fixtures.js';
import { forceMobileSkin } from '../fixtures/mobileSkin.js';
import { clearWithKeyboard } from '../fixtures/numField.js';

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


async function measureLastParameter(scroll: Locator) {
  return scroll.evaluate(area => {
    const body = area.querySelector<HTMLElement>('.de-body')!;
    const last = [...body.querySelectorAll('.de-params .de-fld')].at(-1)!;
    return {
      padding: Number.parseFloat(getComputedStyle(body).paddingBottom),
      scrollPadding: Number.parseFloat(getComputedStyle(body).scrollPaddingBottom) || 0,
      gap: Math.round(area.getBoundingClientRect().bottom - last.getBoundingClientRect().bottom),
      lastField: last.getAttribute('data-field-key'),
      scrollTop: area.scrollTop,
      scrollHeight: area.scrollHeight,
      scrollViewport: area.clientHeight,
    };
  });
}

test('Pixel 9 driver Parameters end at the last field after the keyboard or inspector closes', async ({page}) => {
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
  await page.getByTestId('flash-strip').waitFor({state: 'hidden'});
  await page.locator('.mob-tab').getByText('Driver', {exact: true}).tap();
  await page.getByRole('button', {name: 'Edit', exact: true}).tap();
  const editor = page.locator('.de-phone');
  const scroll = editor.locator('.de-scroll');
  const inspect = editor.getByRole('checkbox', {name: 'Inspect Provenance'});
  const fs = editor.locator('[data-field-key="Fs_hz"] input');
  await editor.getByRole('button', {name: 'Parameters', exact: true}).tap();
  await editor.getByRole('checkbox', {name: 'Auto calculate unknowns'}).uncheck();
  await clearWithKeyboard(fs);
  await fs.blur();
  await expect(editor.locator('.de-problem-bar')).toContainText('Fs');
  await expect(inspect).not.toBeChecked();

  await fs.tap();
  await page.setViewportSize({width: pixel9.viewport.width, height: KEYPAD_HEIGHT});
  await fs.blur();
  await page.setViewportSize(pixel9.viewport);
  await scroll.evaluate(area => { area.scrollTop = area.scrollHeight; });
  await expect.poll(() => measureLastParameter(scroll)).toMatchObject({padding: 0, scrollPadding: 0, lastField: 'power_peak_W'});
  expect((await measureLastParameter(scroll)).gap).toBeLessThanOrEqual(12);

  // The inspector needs the extra scroll room while its card overlays the parameters.
  await inspect.tap();
  const card = editor.locator('.eq-inspector-card');
  await expect(card).toBeVisible();
  await expect.poll(async () => (await measureLastParameter(scroll)).padding).toBeGreaterThan(0);
  await card.getByTitle('Close Equation Inspector').tap();
  await expect(card).toBeHidden();
  await expect(inspect).not.toBeChecked();
  await scroll.evaluate(area => { area.scrollTop = area.scrollHeight; });
  await expect.poll(() => measureLastParameter(scroll)).toMatchObject({padding: 0, scrollPadding: 0});
  expect((await measureLastParameter(scroll)).gap).toBeLessThanOrEqual(12);
});

test('Pixel 9 driver Parameters Done shares the disagreement row and keeps edits', async ({page}, testInfo) => {
  await forceMobileSkin(page);
  await page.goto('/');
  await openAMobileProject(page);
  await page.getByTestId('flash-strip').waitFor({state: 'hidden'});
  await page.locator('.mob-tab').getByText('Driver', {exact: true}).tap();
  await page.getByRole('button', {name: 'Edit', exact: true}).tap();
  const editor = page.locator('.de-phone');
  const parameters = editor.getByRole('button', {name: 'Parameters', exact: true});
  const done = editor.getByRole('button', {name: 'Done', exact: true});
  const footer = editor.locator('.de-footer');
  const qts = editor.locator('[data-field-key="Qts"] input');
  const peak = editor.locator('[data-field-key="power_peak_W"] input');

  await parameters.tap();
  await editor.getByRole('checkbox', {name: 'Auto calculate unknowns'}).uncheck();
  await expect(done).toBeHidden();
  await qts.tap();
  await page.setViewportSize({width: pixel9.viewport.width, height: KEYPAD_HEIGHT});
  await qts.fill('0.42');
  await expect(qts).toBeFocused();
  await expect(footer).toBeHidden();

  const scroll = editor.locator('.de-scroll');
  const bounds = (await scroll.boundingBox())!;
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height - 25;
  const initialScroll = await scroll.evaluate(area => area.scrollTop);
  const touch = await page.context().newCDPSession(page);
  await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
  for (let step = 1; step <= 8; step++) {
    await touch.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: [{x, y: y - 15 * step}]});
  }
  await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
  await expect.poll(() => scroll.evaluate(area => area.scrollTop)).toBeGreaterThan(initialScroll);
  await expect(qts).toBeFocused();
  await peak.scrollIntoViewIfNeeded();
  await peak.tap();
  await peak.fill('120');
  await expect(peak).toBeFocused();
  await expect(peak).toHaveValue('120');
  await page.screenshot({path: testInfo.outputPath('done-row.png')});
  await expect(done).toBeInViewport({ratio: 1});
  const fieldBounds = (await peak.boundingBox())!;
  const doneBounds = (await done.boundingBox())!;
  const disagreements = editor.getByRole('button', {name: /values disagree/});
  const disagreementBounds = (await disagreements.boundingBox())!;
  const arrows = editor.locator('[data-field-key="power_peak_W"] .num-stepper');
  await expect(arrows).toBeInViewport({ratio: 1});
  const arrowsBounds = (await arrows.boundingBox())!;
  expect(arrowsBounds.x).toBeGreaterThanOrEqual(fieldBounds.x + fieldBounds.width);
  expect(doneBounds.y).toBeGreaterThanOrEqual(fieldBounds.y + fieldBounds.height);
  expect(doneBounds.x).toBeGreaterThanOrEqual(disagreementBounds.x + disagreementBounds.width);
  expect(Math.abs(doneBounds.y + doneBounds.height / 2 - disagreementBounds.y - disagreementBounds.height / 2)).toBeLessThanOrEqual(2);
  await done.tap();
  await expect(peak).not.toBeFocused();
  await expect(parameters).toBeInViewport({ratio: 1});
  await expect(footer).toBeInViewport({ratio: 1});
  await page.setViewportSize(pixel9.viewport);
  await expect(editor).toBeVisible();
  await expect(parameters).toBeInViewport({ratio: 1});
  await expect(footer).toBeInViewport({ratio: 1});
  await expect(done).toBeHidden();
  await expect(qts).toHaveValue('0.42');
  await expect(peak).toHaveValue('120.00');
});
