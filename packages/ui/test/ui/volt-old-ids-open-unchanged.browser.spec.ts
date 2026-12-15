/**
 * The catalogue later split four Volt drivers (B220.2, B2500.1, CX220.1, RV3863) into one record per printed impedance,
 * with new record ids. A project saved before that keeps the driver it embeds. Opening it on this build and saving it
 * again keeps:
 * - the driver's brand and model;
 * - every woofer figure the file states (entered), with the same number;
 * - every woofer figure the file holds at all, entered or calculated (calculated values are worked out again, so only
 *   their presence is compared);
 * - the box type, volume and losses.
 */
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {z} from 'zod';
import {expect, openAProject, test} from '../fixtures.js';
import {savedProjectFile} from '../fixtures/negativeFromFile.js';

const FOLDER = join(import.meta.dirname, '../fixtures/oldVoltProjects');

const entry = z.looseObject({state: z.string(), value: z.unknown()});
const device = z.looseObject({
  brand: z.looseObject({value: z.string()}),
  model: z.looseObject({value: z.string()}),
  specs: z.looseObject({woofer: z.record(z.string(), z.unknown())}),
});
const sealedBox = z.looseObject({boxType: z.string(), sealed: z.looseObject({volume_m3: z.number(), losses: z.unknown()})});
const stored = z.looseObject({saved: z.looseObject({driverEmbedding: z.looseObject({device}), box: sealedBox})});

interface Driver {
  readonly brand: string;
  readonly model: string;
  /** Each figure the file states (state E), by key. */
  readonly entered: ReadonlyMap<string, unknown>;
  /** Each figure present at all, entered or calculated, by key. */
  readonly present: ReadonlyMap<string, unknown>;
  readonly box: z.infer<typeof sealedBox>;
}

function driverOf(json: unknown): Driver {
  const {saved} = stored.parse(json);
  const {brand, model, specs} = saved.driverEmbedding.device;
  const present = new Map<string, unknown>();
  const entered = new Map<string, unknown>();
  for (const key of Object.keys(specs.woofer)) {
    const cell = entry.safeParse(specs.woofer[key]);
    if (!cell.success) continue;
    present.set(key, cell.data.value);
    if (cell.data.state === 'E') entered.set(key, cell.data.value);
  }
  return {brand: brand.value, model: model.value, entered, present, box: {boxType: saved.box.boxType, sealed: {volume_m3: saved.box.sealed.volume_m3, losses: saved.box.sealed.losses}}};
}

for (const name of ['b220-2', 'b2500-1', 'cx220-1', 'rv3863']) {
  test(`a project saved with the Volt ${name} before its catalogue id changed opens and saves with its driver unchanged`, async ({page}) => {
    const file = join(FOLDER, `volt-${name}-20261130.owpr`);
    const before = driverOf(JSON.parse(readFileSync(file, 'utf-8')));
    expect(before.entered.size, 'the file states the driver figures').toBeGreaterThanOrEqual(14);

    await page.goto('/');
    await openAProject(page, file);
    await page.locator('.project-nav li', {hasText: /^Driver$/}).click();
    await expect(page.locator('.field:has(> label:text-is("Brand")) input'), 'the Driver tab names the embedded driver').toHaveValue(before.brand);
    await expect(page.locator('.driver-model-field input')).toHaveValue(before.model);

    const after = driverOf(await savedProjectFile(page, 'desktop'));
    expect({brand: after.brand, model: after.model}).toEqual({brand: before.brand, model: before.model});
    // Every figure the file stated is still stated, with the same number.
    expect(Object.fromEntries(after.entered)).toEqual(Object.fromEntries(before.entered));
    // No figure the file held (stated or calculated) is lost.
    expect([...before.present.keys()].filter(key => !after.present.has(key))).toEqual([]);
    expect(after.box).toEqual(before.box);
  });
}
