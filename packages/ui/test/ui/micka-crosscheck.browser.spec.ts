/**
 * External oracle tests: micka.de loudspeaker enclosure calculator (https://www.micka.de/en/index.php#ideal).
 *
 * Each scenario's driver figures go into micka's form, and micka's computed outputs must equal the expected values
 * in test/scenarios.ts. That checks our expected values against an independent implementation; the OpenISD tests
 * (original-box-tab.browser.spec.ts) check the app against the same values locally.
 *
 * The suite runs offline: micka's answers are replayed from a recording kept in the repo,
 * fixtures/micka/<scenario>.har, recorded on 6 December 2026 in one read-only pass with the scenarios' public
 * driver figures. Every other site is refused, so a pass never depends on the network. The replay proves our
 * expected values match what micka answered on that date; it cannot notice micka changing since. To record again
 * (after adding a scenario or changing a formula): npm run test:crosscheck:record, then review the HAR files' diff.
 */

import {fileURLToPath} from 'node:url';
import {expect, test} from '../fixtures.js';
import {SCENARIOS} from '../scenarios.js';

const RECORDED_ON = '2026-12-06';
/** One recording per scenario, so recording one never overwrites another. */
const har = (name: string): string => fileURLToPath(new URL(`../fixtures/micka/${name.replace(/[^A-Za-z0-9]+/g, '-')}.har`, import.meta.url));
const RECORD = process.env.OPENISD_RECORD_MICKA === '1';
const TEMP_C = 20; // air temperature — micka's default; matches OpenISD's c = 343.68 m/s (20 °C)

/** The box inputs micka's form needs for this scenario, as `[input name, value]` pairs. Which
 *  ones those are is fixed by the scenario table, so it is decided here rather than in the
 *  test body — the run itself has nothing to choose. */
// `box` is the box half of one entry in the scenario table.
function boxFields(box: (typeof SCENARIOS)[number]['box']): Array<[string, string]> {
  if (box.type === 'sealed' && box.Qtc != null) return [['qtc', String(box.Qtc)]];
  // "Your own Box" (red curve) — arbitrary user-specified enclosure + vent dimensions
  if (box.type === 'vented' && box.Vb != null && box.ventD != null && box.ventL != null) {
    return [['vb2', String(box.Vb)], ['rd2', String(box.ventD)], ['lv2', String(box.ventL)]];
  }
  return [];
}

for (const S of SCENARIOS) {
  if (!S.micka) continue;

  const micka = S.micka;
  const box = boxFields(S.box);
  /** The expected output strings this scenario pins. */
  const expected = [micka.Vb, micka.fc, micka.Fb].filter((v): v is string => !!v);

  test(`micka.de, as recorded ${RECORDED_ON}: ${S.name}`, async ({ page }) => {
    // Only micka.de, and only from the recording unless recording: nothing else is fetched.
    await page.route(url => url.hostname !== 'www.micka.de', route => route.abort());
    await page.routeFromHAR(har(S.name), {url: /^https:\/\/www\.micka\.de\//, notFound: 'abort', update: RECORD, updateContent: 'embed'});
    await page.goto('https://www.micka.de/en/index.php#ideal');

    // Select "parameterinput" mode — allows manual T/S entry instead of a preset speaker
    await page.locator('select[name="chasis"]').selectOption('parameterinput');

    // Fill driver T/S — only fs, vas, qts, qtc are needed for the sealed formula
    await page.locator('input[name="fs"]').fill(String(S.driver.Fs));
    await page.locator('input[name="vas"]').fill(String(S.driver.Vas));
    await page.locator('input[name="qts"]').fill(String(S.driver.Qts));
    await page.locator('input[name="temp_luft"]').fill(String(TEMP_C));

    // Fill box-specific inputs
    for (const [name, value] of box) await page.locator(`input[name="${name}"]`).fill(value);

    // Submit — full page POST; Playwright waits for network idle before asserting
    await page.locator('input[type="submit"]').click();

    // Assert micka's computed outputs against scenario's expected values
    const table = page.locator('table.generouscolumns');
    for (const text of expected) await expect(table).toContainText(text);
  });
}
