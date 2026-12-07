import {expect, test} from '../fixtures.js';
import {auditScreen, type AuditMode} from '../fixtures/screenSizeAudit.js';

/**
 * The overlap check measures what is painted: the part of a control scrolled past its scrolling panel's edge is
 * clipped away and cannot sit under anything, while a control that is painted under another control still fails.
 */
const MODE: AuditMode = {kind: 'may-scroll'};

const page390 = (scrollerContent: string, after: string): string => `<body style="margin:0">
  <div id="scroller" style="height:200px;overflow-y:auto;position:relative">
    <div style="height:180px"></div>
    ${scrollerContent}
    <div style="height:400px"></div>
  </div>
  ${after}
</body>`;

const STRIP = '<div style="height:44px"><button id="strip" style="width:100%;height:30px;margin-top:6px">Strip note</button></div>';

const overlaps = (faults: readonly string[]): string[] => faults.filter(f => f.startsWith('controls overlap'));

test('a control half scrolled past its scrolling panel does not count as under the strip below', async ({page}) => {
  await page.setViewportSize({width: 390, height: 600});
  // The input spans 180..214 inside a panel that ends at 200, so its lower 14 px are clipped away; the strip starts at 206.
  await page.setContent(page390('<input id="row" style="display:block;width:300px;height:34px;box-sizing:border-box">', STRIP));
  expect(overlaps(await page.evaluate(auditScreen, MODE))).toEqual([]);
});

test('a control painted under the strip still fails', async ({page}) => {
  await page.setViewportSize({width: 390, height: 600});
  // Outside any scroller, the input is positioned to sit over the strip's top 10 px.
  await page.setContent(page390('', `${STRIP}<input id="over" style="position:absolute;left:0;top:186px;width:300px;height:30px;box-sizing:border-box">`));
  expect(overlaps(await page.evaluate(auditScreen, MODE)).length).toBeGreaterThan(0);
});

test('a control inside the visible part of its panel that the strip is laid over still fails', async ({page}) => {
  await page.setViewportSize({width: 390, height: 600});
  // The strip is laid over the panel's visible area at 170..200; the input at 150..184 is painted there, inside the panel.
  await page.setContent(`<body style="margin:0">
    <div id="scroller" style="height:200px;overflow-y:auto;position:relative">
      <div style="height:150px"></div>
      <input id="row" style="display:block;width:300px;height:34px;box-sizing:border-box">
      <div style="height:400px"></div>
    </div>
    <button id="strip" style="position:absolute;left:0;top:174px;width:100%;height:26px">Strip note</button>
  </body>`);
  expect(overlaps(await page.evaluate(auditScreen, MODE)).length).toBeGreaterThan(0);
});
