import {clearWithKeyboard, fillAndBlur} from '../fixtures/numField.js';
import {editorTab, expect, openAProject, test} from '../fixtures.js';

// These editor-semantics tests run on the clean synthetic driver, not the scraped W5 sample:
// W5's scraped T/S is internally inconsistent (manufacturer-ballpark values), so its editor
// always carries a "some values disagree … imply …" strip. That noise is exactly what
// these assertions must not depend on — a test that wants the W5 sample opens it itself.
import {COMPLETE_DRIVER_PROJECT_OWPR, SAMPLE_PROJECT_OWPR, ensureSampleProject} from '../fixtures/sampleProject.js';
import {listItemText} from '../fixtures/problemListText.js';

ensureSampleProject();
const COMPLETE = COMPLETE_DRIVER_PROJECT_OWPR;

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await openAProject(page, COMPLETE);
});

test('brand and model fields are mandatory, have bold borders, and turn red when empty without losing focus', async ({ page }) => {
  // 1. Open the project driver editor
  await page.locator('.project-nav li', { hasText: 'Driver' }).click();
  await page.locator('.driver-id-row').getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('.de-modal')).toBeVisible();

  // Brand and Model live on the General pane, and the editor opens on Parameters by design, so
  // the cells do not exist until this switch (ui-bugfix.md testing creed).
  await editorTab(page, 'General');

  // 2. Locate the brand and model input elements
  const brandInput = page.locator('.de-fld', { has: page.locator('label', { hasText: 'Brand' }) }).locator('input');
  const modelInput = page.locator('.de-fld', { has: page.locator('label', { hasText: 'Model' }) }).locator('input');

  // 3. Verify they have the mandatory class indicating they are mandatory and should have bold borders always
  await expect(brandInput).toHaveClass(/de-input-mandatory/);
  await expect(modelInput).toHaveClass(/de-input-mandatory/);

  // 4. Brand empty check (and verifying focus is kept)
  await brandInput.focus();
  await expect(brandInput).toBeFocused();
  await clearWithKeyboard(brandInput);
  // Verify it turns red / has empty validation class without losing focus
  await expect(brandInput).toHaveClass(/de-input-empty/);
  await expect(brandInput).toBeFocused();

  // 5. Model empty check (and verifying focus is kept)
  await modelInput.focus();
  await expect(modelInput).toBeFocused();
  await clearWithKeyboard(modelInput);
  // Verify it turns red / has empty validation class without losing focus
  await expect(modelInput).toHaveClass(/de-input-empty/);
  await expect(modelInput).toBeFocused();

  // 6. Switch to Parameters tab to verify Fs, Vas, Re, and Sd
  await page.getByRole('button', { name: 'Parameters', exact: true }).click();

  const fsInput = page.locator('.de-fld', { has: page.locator('label', { hasText: /^Fs\b/ }) }).locator('input');
  const vasInput = page.locator('.de-fld', { has: page.locator('label', { hasText: /^Vas\b/ }) }).locator('input');
  const reInput = page.locator('.de-fld', { has: page.locator('label', { hasText: /^Re\b/ }) }).locator('input');
  const sdInput = page.locator('.de-fld', { has: page.locator('label', { hasText: /^Sd\b/ }) }).locator('input');

  // Verify parameters have bold border class
  await expect(fsInput).toHaveClass(/de-input-mandatory/);
  await expect(vasInput).toHaveClass(/de-input-mandatory/);
  await expect(reInput).toHaveClass(/de-input-mandatory/);
  await expect(sdInput).toHaveClass(/de-input-mandatory/);

  // Fs empty check without losing focus
  await fsInput.focus();
  await expect(fsInput).toBeFocused();
  await clearWithKeyboard(fsInput);
  await expect(fsInput).toHaveValue('');
  await expect(fsInput).not.toHaveClass(/de-input-empty/);
  await expect(fsInput).toBeFocused();

  // Vas empty check without losing focus
  await vasInput.focus();
  await expect(vasInput).toBeFocused();
  await clearWithKeyboard(vasInput);
  await expect(vasInput).toHaveValue('');
  await expect(vasInput).not.toHaveClass(/de-input-empty/);
  await expect(vasInput).toBeFocused();

  // Re empty check without losing focus
  await reInput.focus();
  await expect(reInput).toBeFocused();
  await clearWithKeyboard(reInput);
  await expect(reInput).toHaveValue('');
  await expect(reInput).not.toHaveClass(/de-input-empty/);
  await expect(reInput).toBeFocused();

  // Sd empty check without losing focus
  await sdInput.focus();
  await expect(sdInput).toBeFocused();
  await clearWithKeyboard(sdInput);
  await expect(sdInput).toHaveValue('');
  await expect(sdInput).not.toHaveClass(/de-input-empty/);
  await expect(sdInput).toBeFocused();
});

/**
 * BUG_20260924: the Model input used to read sku, not model, whenever a sku was present, so
 * clearing Model showed the sku instead of going empty. The W5 sample has a sku, so it is the
 * one that exercises this.
 */
test('a sku-bearing driver: clearing Model empties it and sku is untouched', async ({ page }) => {
  await page.goto('/');
  await openAProject(page, SAMPLE_PROJECT_OWPR);
  await page.locator('.project-nav li', { hasText: 'Driver' }).click();
  await page.locator('.driver-id-row').getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('.de-modal')).toBeVisible();
  await editorTab(page, 'General');

  const modelInput = page.locator('.de-fld', { has: page.locator('label', { hasText: 'Model' }) }).locator('input');
  const skuInput = page.locator('.de-fld', { has: page.locator('label', { hasText: 'Part Number' }) }).locator('input');

  await expect(skuInput).not.toHaveValue('');    // the W5 sample carries a sku
  const skuBefore = await skuInput.inputValue();

  await clearWithKeyboard(modelInput);
  await expect(modelInput).toHaveValue('');
  await expect(modelInput).toHaveClass(/de-input-empty/);
  await expect(skuInput).toHaveValue(skuBefore);    // untouched, no re-fill from sku
});

// ── Incomplete drivers are SAVEABLE; only Brand+Model gate ────────────────────────────
// Every button on the driver editor works regardless of the driver. Only brand and model are
// required, as they are the index key: the save, copy to my drivers and OK buttons are gated on
// those two fields, and a click puts the sentence "Brand and Model are both required" in the dialog's red bar.
//
// So: nothing is ever DISABLED. OK/Save/Copy answer the click — either they act, or they
// say why not. Missing T/S is a data-quality state that only stops the CHARTS.

async function openParameters(page: import('@playwright/test').Page) {
  await page.locator('.project-nav li', { hasText: 'Driver' }).click();
  await page.locator('.driver-id-row').getByRole('button', { name: 'Edit' }).click();
  await expect(page.locator('.de-modal')).toBeVisible();
  await editorTab(page, 'Parameters');
}
function field(page: import('@playwright/test').Page, label: string) {
  return page.locator('.de-fld', { has: page.locator('label', { hasText: new RegExp(`^${label}\\b`) }) })
             .locator('input').first();
}
const okBtn   = (page: import('@playwright/test').Page) => page.locator('.de-modal .de-footer button:has-text("OK")');
const exportBtn = (page: import('@playwright/test').Page) => page.locator('.de-modal .de-footer').getByRole('button', { name: 'Export', exact: true });
const copyBtn = (page: import('@playwright/test').Page) => page.locator('.de-modal .de-footer button:has-text("Copy to My Drivers")');

test('OK, Export and Copy stay live on an incomplete driver, and it commits', async ({ page }) => {
  await openParameters(page);
  for (const f of ['Fs', 'Vas', 'Re', 'Sd', 'Qts', 'Qes', 'Qms']) await clearWithKeyboard(field(page, f));
  await field(page, 'Qms').blur();

  await expect(okBtn(page)).toBeEnabled();
  await expect(exportBtn(page)).toBeEnabled();
  await expect(copyBtn(page)).toBeEnabled();

  await okBtn(page).click();
  await expect(page.locator('.de-modal')).toHaveCount(0);   // it really did commit and close
});

// Brand + Model is the index key — the pair My Drivers, the project and the saved filename
// all look the driver up by — so it is the ONE thing the filing actions insist on.
const brandInputOf = (page: import('@playwright/test').Page) => page.locator('.de-modal .de-brand');
/** The dialog's own red bar, which carries the sentence for each error. */
const dialogBar = (page: import('@playwright/test').Page) => page.locator('.de-modal .problem-bar');

test('a missing Brand says so in the dialog bar instead of a dead button, and its list entry lands the caret on the box', async ({ page }) => {
  await openParameters(page);
  await editorTab(page, 'General');          // Brand only exists on this pane
  await clearWithKeyboard(brandInputOf(page));

  await expect(okBtn(page)).toBeEnabled();          // never disabled — it answers the click
  await okBtn(page).click();
  await expect(dialogBar(page)).toContainText('Brand and Model are both required');
  await expect(page.locator('.de-modal')).toBeVisible();   // nothing was committed

  await dialogBar(page).getByRole('button', {name: /Brand and Model are both required/}).click();
  await expect(brandInputOf(page)).toBeFocused();

  await brandInputOf(page).fill('Acme');
  await okBtn(page).click();
  await expect(page.locator('.de-modal')).toHaveCount(0);  // now it commits
});

test('Copy to My Drivers and Export are gated the same way', async ({ page }) => {
  await openParameters(page);
  await editorTab(page, 'General');
  await clearWithKeyboard(brandInputOf(page));

  await copyBtn(page).click();
  await expect(dialogBar(page)).toContainText('Brand and Model are both required');
  await dialogBar(page).getByRole('button', {name: /Brand and Model are both required/}).click();
  await expect(brandInputOf(page)).toBeFocused();

  await exportBtn(page).click();
  await expect(dialogBar(page)).toContainText('Brand and Model are both required');
});

/**
 * The incompleteness panel keeps the separation: a missing Brand stops the driver being FILED
 * under a name and changes no curve (an amber strip); a missing Fs blanks every chart and has
 * nothing to do with filing (one line in the pink list and no red box);
 * stated values that disagree with each other do neither, because all of them are present and
 * every chart plots from them as stated (an amber strip).
 * Collapsing them would tell the user their charts are blank because they have not typed a
 * brand name, or because two stated numbers disagree.
 *
 * Nothing blocks anything — the driver still saves.
 */
test('a missing Brand raises the IDENTITY strip only, and blanks no chart', async ({ page }) => {
  await openParameters(page);
  await editorTab(page, 'General');
  await clearWithKeyboard(brandInputOf(page));
  await brandInputOf(page).blur();

  const identity = page.locator('.de-incomplete', { hasText: 'filed under a name' });
  await expect(identity).toBeVisible();
  await expect(identity).toContainText('Brand is not set');
  await expect(identity).not.toContainText('Saves fine');
  await expect(identity).toContainText('Cannot be filed under a name');

  // The clean fixture driver has its T/S values, so nothing blanks a chart. If this strip
  // appears here, the two lists have been merged and a naming problem is being reported as a
  // physics one.
  await expect(page.locator('.de-incomplete', { hasText: 'charts stay blank' })).toHaveCount(0);

  await expect(okBtn(page)).toBeEnabled();       // "Saves fine, but..." — it must still save
  await expect(exportBtn(page)).toBeEnabled();
});

test('a missing Fs appears in the pink list, and the driver can still be filed', async ({ page }) => {
  await openParameters(page);
  await clearWithKeyboard(field(page, 'Fs'));
  await field(page, 'Fs').blur();

  await expect(dialogBar(page)).toBeVisible();
  await expect(dialogBar(page)).toContainText(listItemText(page, 'resonance (Fs) is not set. Enter one of:\nFs\nMms and Cms\nEBP and Qes\nη0, Qes and Vas\nRme, Qes and Mms\nQes, BL, Mms and Re'), {useInnerText: true});
  await expect(page.locator('.de-incomplete', { hasText: 'charts stay blank' })).toHaveCount(0);

  // Brand and Model are untouched, so the driver still has a name to be filed under.
  await expect(page.locator('.de-incomplete', { hasText: 'filed under a name' })).toHaveCount(0);
});

/**
 * BUG_20260924: the scraped W5 driver states Qts, Qes, Qms, Fs, Mms and Cms, and the stated
 * numbers contradict each other. Every one of them is present, so no chart is blank — the
 * editor must say they disagree, and must not claim the charts are blank.
 */
test('stated values that disagree raise the CONSISTENCY strip, and no chart strip', async ({ page }) => {
  await page.goto('/');
  await openAProject(page, SAMPLE_PROJECT_OWPR);
  await openParameters(page);

  const disagree = page.locator('.de-incomplete', { hasText: 'some values disagree' });
  await expect(disagree).toBeVisible();
  await expect(disagree).toContainText('the others imply');

  await expect(page.locator('.de-incomplete', { hasText: 'charts stay blank' })).toHaveCount(0);
  await expect(okBtn(page)).toBeEnabled();       // "Saves fine…" — it must still save
});

/**
 * The heading states a CAUSE, and each item under it is a present-tense fact — "Brand is not
 * set". "until:" would read as "blocked until it stays unset", which is the opposite of what
 * is meant, so the connective has to be "because".
 */
test('each strip says BECAUSE, matching the present-tense facts it lists', async ({ page }) => {
  await openParameters(page);
  await editorTab(page, 'General');
  await clearWithKeyboard(brandInputOf(page));
  await editorTab(page, 'Parameters');       // Fs is a Parameters cell, Brand was a General one
  await clearWithKeyboard(field(page, 'Fs'));
  await field(page, 'Fs').blur();

  for (const heading of await page.locator('.de-incomplete-hd').allTextContents()) {
    expect(heading, `"${heading}" must state a cause, not a future condition`).toContain('because');
    expect(heading, `"${heading}" still says "until" over a list of present-tense facts`)
      .not.toContain('until');
  }
});

test('an incomplete driver is flagged in the editor, naming what is missing', async ({ page }) => {
  await openParameters(page);
  const warn = dialogBar(page);
  await expect(warn).toHaveCount(0);                        // the clean fixture driver is complete

  await clearWithKeyboard(field(page, 'Fs'));
  await field(page, 'Fs').blur();
  await expect(warn).toBeVisible();
  await expect(warn).toContainText('Fs');
});

test('two of Qts/Qes/Qms are needed to simulate — the bar asks for the one the circuit needs', async ({ page }) => {
  await openParameters(page);
  await clearWithKeyboard(field(page, 'Qts'));
  await clearWithKeyboard(field(page, 'Qes'));
  await field(page, 'Qms').blur();
  // No single Q is mandatory: the bar asks for the one the circuit needs (Qes), with Qts listed as one way to calculate Qes.
  await expect(dialogBar(page)).toContainText(listItemText(page, 'Qes is not set. Enter one of:\nQes\nQts and Qms\nη0, Fs and Vas\nFs, Mms, Re and BL'), {useInnerText: true});
  await expect(dialogBar(page).locator('.driver-problem-list li')).not.toHaveText(/^Qts is not set/);
  await expect(okBtn(page)).toBeEnabled();
});

test('an entered zero for Fs stays in the draft and is flagged', async ({ page }) => {
  await openParameters(page);
  const fs = field(page, 'Fs');
  const good = await fs.inputValue();

  await fs.click();
  await fs.press('Control+a');
  await fs.pressSequentially('0');
  await expect(fs).toHaveValue('0');
  await expect(fs).toHaveClass(/inp-bad/);
  await expect(fs).toBeFocused();

  await fs.blur();
  await expect(fs).toHaveValue('0');
  await expect(fs).toHaveClass(/inp-bad/);
  await expect(okBtn(page)).toBeEnabled();
  await fillAndBlur(fs, good);
  await expect(fs).toHaveValue(good);
  await expect(fs).not.toHaveClass(/inp-bad/);
  await expect(okBtn(page)).toBeEnabled();               // still saveable
});

async function openDriverWithCalculableFs(page: import('@playwright/test').Page): Promise<void> {
  await openAProject(page, SAMPLE_PROJECT_OWPR);
  await openParameters(page);
  // Mms and Cms are independently entered. They can still calculate Fs after the entered Fs is cleared.
  for (const source of ['Mms', 'Cms']) {
    await expect(field(page, source)).toHaveClass(/value-e/);
    await expect(field(page, source)).toHaveValue(/^\d+(?:\.\d+)?$/);
  }
}

test('a project driver keeps Fs blank after OK and project Save when automatic calculation is off', async ({page}) => {
  await openDriverWithCalculableFs(page);
  const editor = page.locator('.de-modal');
  const fs = field(page, 'Fs');
  await editor.getByRole('checkbox', {name: 'Auto calculate unknowns'}).uncheck();
  await expect(fs).not.toHaveValue('');
  await clearWithKeyboard(fs);
  await fs.blur();
  await expect(fs).toHaveValue('');
  await okBtn(page).click();
  await expect(editor).toBeHidden();

  await openParameters(page);
  await expect.soft(fs, 'Fs after OK and reopening the editor').toHaveValue('', {timeout: 3000});
  await editor.getByRole('button', {name: 'Cancel', exact: true}).click();
  await page.locator('.tb-btn[title^="Save - "]').click();
  await page.reload();
  await openParameters(page);
  await expect(fs, 'Fs in the saved project after reload').toHaveValue('', {timeout: 3000});
  const autoCalculate = editor.getByRole('checkbox', {name: 'Auto calculate unknowns'});
  await expect(autoCalculate).not.toBeChecked();
  await autoCalculate.check();
  await expect(fs).toHaveValue(/^\d+(?:\.\d+)?$/);
  await expect(fs).toHaveClass(/value-c/);
});

test('a driver copied to My Drivers keeps Fs blank with automatic calculation off', async ({page}) => {
  await openDriverWithCalculableFs(page);
  const editor = page.locator('.de-modal');
  const fs = field(page, 'Fs');
  await editor.getByRole('checkbox', {name: 'Auto calculate unknowns'}).uncheck();
  await expect(fs).not.toHaveValue('');
  await clearWithKeyboard(fs);
  await fs.blur();
  await expect(fs).toHaveValue('');
  await copyBtn(page).click();
  const save = page.getByRole('dialog', {name: 'Save to My Drivers'});
  await expect(save).toBeVisible();
  await save.locator('.save-model-input').fill('Saved without Fs');
  await save.getByRole('button', {name: 'Save to My Drivers', exact: true}).click();
  await expect(save).toBeHidden();
  await editor.getByRole('button', {name: 'Cancel', exact: true}).click();
  await page.getByRole('button', {name: 'Manage Drivers', exact: true}).click();
  const saved = page.locator('.my-ditem').filter({hasText: 'Saved without Fs'});
  await saved.getByTitle('Edit this saved driver — changes the My Drivers entry, not the project').click();
  await editorTab(page, 'Parameters');
  await expect(fs, 'Fs in the saved library driver').toHaveValue('', {timeout: 3000});
  await expect(editor.getByRole('checkbox', {name: 'Auto calculate unknowns'})).not.toBeChecked();
});

test('clearing Fs calculates it when automatic calculation is enabled', async ({page}) => {
  await openDriverWithCalculableFs(page);
  const fs = field(page, 'Fs');
  await page.locator('.de-modal').getByRole('checkbox', {name: 'Auto calculate unknowns'}).check();
  await clearWithKeyboard(fs);
  await fs.blur();
  await expect(fs).toHaveValue(/^\d+(?:\.\d+)?$/);
  await expect(fs).toHaveClass(/value-c/);
});
