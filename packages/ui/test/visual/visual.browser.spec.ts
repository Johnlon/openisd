import {devices} from '@playwright/test';
import {join} from 'node:path';
import {expect, test} from '../fixtures.js';
import {SCREENS, VisualSkin} from './screens.js';
import {chartFontReport, watchChartFonts} from '../fixtures/chartFonts.js';

// Each screen is one launch of a new visitor's browser, so the feedback question never shows; the pictures that print the stored size
// (Options, Your data) count the bytes of the stored feedback state, which a tab seeded as "answered" would change.
test.use({feedbackQuestionQuiet: false});

/**
 * One screenshot per screen and skin, compared with its committed baseline. A difference fails the
 * test, named by the screen; the post-land run publishes the before/after pictures.
 */
const captureDir = process.env.OPENISD_PIXEL9_CAPTURE_DIR;
const pixel9 = devices['Pixel 9'];
// Playwright supplies screen dimensions at runtime but omits them from DeviceDescriptor's type.
function pixel9ScreenSize() {
  const size = 'screen' in pixel9 ? pixel9.screen : undefined;
  if (typeof size !== 'object' || size === null
    || !('width' in size) || typeof size.width !== 'number'
    || !('height' in size) || typeof size.height !== 'number') {
    throw new Error('Playwright Pixel 9 descriptor has no screen dimensions');
  }
  return {width: size.width, height: size.height};
}
const pixel9Screen = captureDir ? pixel9ScreenSize() : undefined;
if (captureDir) {
  const {userAgent, viewport, deviceScaleFactor, isMobile, hasTouch} = pixel9;
  test.use({userAgent, viewport, deviceScaleFactor, isMobile, hasTouch, contextOptions: {screen: pixel9Screen}});
}

for (const screen of SCREENS) {
  if (captureDir && screen.skin !== VisualSkin.MOBILE) continue;
  test(`visual ${screen.skin.name} ${screen.name}`, async ({page, browserLog}) => {
    await watchChartFonts(page);
    await screen.open(page);
    // A fault view writes its own console error on purpose; any other one stays and fails the browser-log check.
    expect(browserLog.consoleErrors.filter(message => !screen.ownConsoleErrors.some(own => own.test(message))), `${screen.name}: console errors other than its own fault`).toEqual([]);
    browserLog.reset();
    if (captureDir) {
      expect(await page.evaluate(() => ({
        screen: {width: window.screen.width, height: window.screen.height},
        deviceScaleFactor: window.devicePixelRatio,
        userAgent: navigator.userAgent,
        touch: navigator.maxTouchPoints > 0,
      }))).toEqual({
        screen: pixel9Screen,
        deviceScaleFactor: pixel9.deviceScaleFactor,
        userAgent: pixel9.userAgent,
        touch: pixel9.hasTouch,
      });
      expect(page.viewportSize()).toEqual(pixel9.viewport);
      const mask = [page.getByTestId('app-version'), ...screen.mask.map(selector => page.locator(selector))];
      await page.screenshot({path: join(captureDir, `mobile-${screen.name}.png`), mask, animations: 'disabled', caret: 'hide', scale: 'css'});
      return;
    }
    // The build stamp differs on every build and is always masked; a screen masks only the parts the machine decides. The font record goes with the
    // report: a chart's labels left in the fallback font turn the picture red (bug what-if-close-curve-not-restored).
    await expect(page).toHaveScreenshot(`${screen.skin.name}-${screen.name}.png`, {mask: [page.getByTestId('app-version'), ...screen.mask.map(selector => page.locator(selector))]}).finally(async () => {
      await test.info().attach('chart fonts', {body: await chartFontReport(page), contentType: 'text/plain'});
    });
  });
}
