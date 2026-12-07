import type {Browser, Locator, Page} from '@playwright/test';
import {readFileSync, writeFileSync} from 'node:fs';
import {z} from 'zod';
import {expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {openISDProjectSessionJsonSchema, type OpenISDProjectSessionJson} from '../../../design/domain/openisdSchema.js';
import {tapMobileMenuItem} from './mobileSkin.js';
import {
  type BoxReadings, type SweepBoxType, type SweepInput, type SweepScreen, type SweepViewport,
  differences, enterText, freshProjectReadings, freshProjectReadingsAfter, newReferencePage, readAllBoxes,
} from './dependentValues.js';
import {type Surface, type Visit, freshVisit, innerProblems, projectProblems, visit} from './dependentValuesSurfaces.js';

/**
 * The absurdly low step of the dependent-value sweep for a box that never holds a negative. Typing the minus is refused
 * (the box keeps its value and says why), so the negative reaches the project the way a user still has: a project file
 * holding it. The journey saves its own project to a file as a user does (Save, then Export all), the one field is set
 * to the negative at its stored place in that file, and the file is opened. The fresh side opens the same file.
 */

/** Where a field is stored in a saved project (under `saved`), and whether it is a bare number or an entry `{state, value}`. */
export interface StoredPath {
  readonly path: readonly (string | number)[];
  readonly kind: 'number' | 'entry';
}

const WOOFER_KEYS: ReadonlySet<string> = new Set(['Le_H', 'KLe_H_sqrtHz', 'SPL_dB', 'SPLmax_dB', 'SPLmaxLF_dB', 'USPL_dB', 'Znom_ohm']);
const RADIATOR_KEYS: Readonly<Record<string, string>> = {pr_Fs_hz: 'Fs_hz', pr_Qms: 'Qms', pr_Sd_cm2: 'Sd_m2', pr_Vas_l: 'Vas_m3'};
/** A filter's number box, by the label both skins show, to its key in the stored filter. */
const FILTER_KEYS: Readonly<Record<string, string>> = {
  Order: 'order', Q: 'Q', Q0: 'Q0', Qp: 'Qp', t: 't', BW: 'bwOct', Gpk: 'gainPk', fpk: 'fpk', Gain: 'gain',
  Cutoff: 'fc', fc: 'fc', f0: 'f0', fp: 'fp',
};
const BOX_PATH: Readonly<Record<SweepBoxType, string>> = {
  sealed: 'sealed', vented: 'vented', bandpass4: 'bandpass4', bandpass6: 'bandpass6', abc: 'abc', 'box-passive-radiator': 'passiveRadiator',
};

function boxVolume(type: SweepBoxType, chamber: 'rear' | 'front'): readonly string[] {
  if (type === 'sealed' || type === 'box-passive-radiator') return ['box', BOX_PATH[type], 'volume_m3'];
  if (type === 'vented') return ['box', 'vented', 'chamber', 'volume_m3'];
  return ['box', type, chamber, 'volume_m3'];
}

function ventOf(type: SweepBoxType, label: string): string {
  if (type === 'vented') return 'vent';
  if (type === 'bandpass4') return 'frontVent';
  if (/^Rear/.test(label)) return 'rearVent';
  if (/^Intra/.test(label)) return 'intraVent';
  return 'frontVent';
}

/** The stored place of the field a sweep row types into, or null for a box whose value is not in the project file. */
export function storedPathOf(key: string, label: string, type: SweepBoxType, inDriverEditor: boolean): StoredPath | null {
  // The driver editor edits the driver itself: every box there is one of the driver's stated figures.
  if (WOOFER_KEYS.has(key) || inDriverEditor) return {path: ['driverEmbedding', 'device', 'specs', 'woofer', key], kind: 'entry'};
  const radiator = RADIATOR_KEYS[key];
  if (radiator !== undefined) return {path: ['box', 'passiveRadiator', 'component', 'specs', 'passive-radiator', radiator], kind: 'entry'};
  if (key.startsWith('filter_') || key.startsWith('phone_Filter_')) {
    const name = FILTER_KEYS[label];
    if (name === undefined) throw new Error(`no stored filter key for the box labelled ${label}`);
    return {path: ['filters', 'filters', 0, name], kind: 'number'};
  }
  switch (key) {
    case 'driver_VcTempRise_K': return {path: ['driverEmbedding', 'vcTempRise_K'], kind: 'number'};
    case 'driver_AddedMass_g': return {path: ['driverEmbedding', 'driverAddedMass_kg'], kind: 'number'};
    case 'alfaVC_per_K': return {path: ['driverEmbedding', 'alfaVC_per_K'], kind: 'number'};
    case 'box_Vb_l': return {path: boxVolume(type, 'rear'), kind: 'number'};
    case 'box_Vf_l': return {path: boxVolume(type, 'front'), kind: 'number'};
    case 'vent_D_cm': return {path: ['box', BOX_PATH[type], ventOf(type, label), 'diameter_m'], kind: 'entry'};
    case 'vent_portVelocityLimit_m_per_s': return {path: ['box', 'portVelocityLimit_m_per_s'], kind: 'number'};
    case 'box_Fh_hz': case 'pr_Fp_hz': return {path: ['box', 'passiveRadiator', 'tuning_goal_hz'], kind: 'entry'};
    case 'pr_Madd_g': return {path: ['box', 'passiveRadiator', 'addedMass_kg'], kind: 'entry'};
    case 'signal_Pin_W': return {path: ['signal', 'power_W'], kind: 'entry'};
    case 'signal_DriveV_V': return {path: ['signal', 'voltage_V'], kind: 'entry'};
    case 'signal_Rs_ohm': return {path: ['driverEmbedding', 'Rs_ohm'], kind: 'number'};
    case 'adv_Humidity_pct': return {path: ['environment', 'humidity_pct'], kind: 'entry'};
    // The desktop tone generator's frequency is screen state, not part of the project.
    case 'signal_GenHz_hz': return null;
    default: throw new Error(`no stored place known for the sweep field ${key} (${label})`);
  }
}

/** Whether a sweep step's entry is a minus the box refuses by key: a negative in a box that never holds one. */
export function isMinusEntry(text: string, input: SweepInput): boolean {
  const f = input.field;
  return text.trim().startsWith('-') && (f.floor === 'positive' || f.floor === 'non-negative' || f.limits.min >= 0);
}

/**
 * A minus in `box` is refused: pressing the minus key over the selected value leaves it and shows the box's reason, and
 * entering the whole `text` (a negative) leaves the value the box held.
 */
export async function expectMinusRefused(box: Locator, text: string): Promise<void> {
  const before = Number(await box.inputValue());
  await box.focus();
  await box.press('ControlOrMeta+a');
  await box.press('-');
  const note = box.locator('xpath=ancestor::*[@data-field][1]').getByRole('note');
  await expect(note, `the minus key in a box that never holds a negative shows the box's reason`).toHaveText(/\S/);
  await enterText(box, text);
  await expect.poll(async () => Number(await box.inputValue()), {message: `entering ${text} is refused: the box keeps ${before}`}).toBe(before);
}

const archiveSchema = z.object({projects: z.array(z.object({text: z.string()}))});

/** The focused project as its saved file: saved, then Export all, the way a user keeps a copy. The journey holds one project. */
export async function savedProjectFile(page: Page, viewport: SweepViewport): Promise<OpenISDProjectSessionJson> {
  if (viewport === 'desktop') await page.locator('.tb-btn[title^="Save - "]').click();
  else {
    // A phone screen such as Advanced is a dialog over the menu: closed first, as a person closes it.
    const dialog = page.locator('.mob-dlg');
    if (await dialog.isVisible()) {
      await dialog.locator('.mob-dlg-close').click();
      await expect(dialog).toBeHidden();
    }
    await tapMobileMenuItem(page, /^Save$/);
    await tapMobileMenuItem(page, 'Projects');
  }
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: viewport === 'phone' ? 'Export all projects' : 'Export all'}).click();
  const archive = archiveSchema.parse(JSON.parse(readFileSync(await (await download).path(), 'utf-8')));
  await page.getByRole('alertdialog').getByRole('button', {name: 'OK'}).click();
  expect(archive.projects, 'the journey holds one project when it is saved').toHaveLength(1);
  return openISDProjectSessionJsonSchema.parse(JSON.parse(archive.projects[0]!.text));
}

function storedNumber(at: unknown, kind: StoredPath['kind']): number | null {
  if (kind === 'number') return typeof at === 'number' ? at : null;
  const entry = z.object({value: z.number()}).safeParse(at);
  return entry.success ? entry.data.value : null;
}

/**
 * A copy of `session` with the field at `stored` set to `valueSI`. `heldSI` is what the place must hold before the edit (the
 * entry the journey typed last), so a wrong place fails here rather than editing something else; null where the journey's
 * entry is not in the project (the What-if).
 */
export function withStoredValue(session: OpenISDProjectSessionJson, stored: StoredPath, valueSI: number, heldSI: number | null): OpenISDProjectSessionJson {
  const copy: unknown = JSON.parse(JSON.stringify(session));
  // A project with edits not yet saved carries them as a second copy that wins on opening: both copies take the value.
  for (const side of ['saved', 'edited'] as const) {
    const project = child(copy, side);
    if (project === null) continue;
    const parent = stored.path.slice(0, -1).reduce<unknown>((node, step) => child(node, step), project);
    if (!isContainer(parent)) throw new Error(`${side}.${stored.path.join('.')}: no such place in the saved project`);
    const last = stored.path.at(-1)!;
    if (heldSI !== null) {
      const held = storedNumber(child(parent, last), stored.kind);
      expect(held !== null && Math.abs(held - heldSI) <= 1e-9 * Math.abs(heldSI),
        `${side}.${stored.path.join('.')} holds ${String(held)}, not the ${heldSI} just typed: the stored place is wrong`).toBe(true);
    }
    Reflect.set(parent, last, stored.kind === 'number' ? valueSI : {state: 'E', value: valueSI});
    expect(storedNumber(child(parent, last), stored.kind), `${side}.${stored.path.join('.')} now holds the negative`).toBe(valueSI);
  }
  return openISDProjectSessionJsonSchema.parse(copy);
}

function isContainer(node: unknown): node is object {
  return typeof node === 'object' && node !== null;
}

/** One step down a parsed JSON value, without copying it; null where there is nothing. */
function child(node: unknown, step: string | number): unknown {
  return isContainer(node) ? Reflect.get(node, step) ?? null : null;
}

/** Writes `session` as a project file in this test's output folder and returns its path. */
export function writeProjectFile(session: OpenISDProjectSessionJson, name: string): string {
  const path = test.info().outputPath(`${name.replace(/[^A-Za-z0-9.-]+/g, '-')}.owpr`);
  writeFileSync(path, JSON.stringify(session));
  return path;
}

/** Opens a project file the way a user does on this skin. */
export async function openProjectFile(page: Page, viewport: SweepViewport, path: string): Promise<void> {
  if (viewport === 'phone') await openAMobileProject(page, path);
  else await openAProject(page, path);
}

/**
 * Opens the project file at `path` in place of the focused project, so the journey again holds one open project: on the
 * desktop, whose charts draw every open project, the focused one is closed from its row menu first.
 */
export async function openProjectFileInstead(page: Page, viewport: SweepViewport, path: string): Promise<void> {
  if (viewport === 'desktop') {
    await page.locator('.project-row.selected .row-menu-btn').click();
    await page.locator('.row-menu-popup .row-menu-item', {hasText: /^Close$/}).click();
    await expect(page.locator('.project-row:not(.is-closed)'), 'the journey project is closed').toHaveCount(0);
  }
  await openProjectFile(page, viewport, path);
}

/** The journey's project saved, with the swept field set to the typed negative: written as a file, its path returned. */
export async function negativeProjectFile(
  page: Page, viewport: SweepViewport, input: SweepInput, stored: StoredPath, low: string, heldText: string | null,
): Promise<{readonly unedited: string; readonly edited: string}> {
  const session = await savedProjectFile(page, viewport);
  const held = heldText === null ? null : input.field.toSI(Number(heldText));
  return {
    unedited: writeProjectFile(session, `${input.label}-saved`),
    edited: writeProjectFile(withStoredValue(session, stored, input.field.toSI(Number(low)), held), `${input.label}-${low}`),
  };
}

/** What a fresh browser context shows once it has opened the project file at `path`: every box read. */
export async function fileProjectReadings(browser: Browser, baseURL: string, viewport: SweepViewport, screens: readonly SweepScreen[], path: string): Promise<BoxReadings> {
  const page = await newReferencePage(browser, baseURL, viewport);
  try {
    await page.goto('/');
    await page.locator('.original-root, .mobile-root').first().waitFor({state: 'visible'});
    await openProjectFile(page, viewport, path);
    return await readAllBoxes(page, viewport, screens);
  } finally {
    await page.context().close();
  }
}

/** The surface visited, with no entry, in a fresh browser context that has opened the project file at `path`. */
export async function freshVisitOfFile(
  browser: Browser, baseURL: string, viewport: SweepViewport, surface: Surface, input: SweepInput, tab: string,
  screens: readonly SweepScreen[], path: string,
): Promise<Visit> {
  const page = await newReferencePage(browser, baseURL, viewport);
  try {
    await page.goto('/');
    await page.locator('.original-root, .mobile-root').first().waitFor({state: 'visible'});
    await openProjectFile(page, viewport, path);
    return await visit(page, viewport, surface, input, tab, screens, null);
  } finally {
    await page.context().close();
  }
}

/** The text of a sweep's absurdly high step; null for a sweep without one (a count picked from a list). */
export function highOf(steps: readonly (readonly [string, string])[]): string | null {
  return steps.find(([step]) => step === 'high')?.[1] ?? null;
}

function highFor(high: string | null, input: SweepInput): string {
  if (high === null) throw new Error(`${input.label}: a refused minus with no absurdly high step before it`);
  return high;
}

/** One step of a sweep over a project screen's input. */
export interface ProjectStep {
  readonly page: Page;
  readonly browser: Browser;
  readonly baseURL: string;
  readonly viewport: SweepViewport;
  readonly type: SweepBoxType;
  readonly screens: readonly SweepScreen[];
  readonly input: SweepInput;
  /** The input's field key, as `data-field` names it. */
  readonly key: string;
  /** The text of the absurdly high step, which the box holds when the minus is pressed. */
  readonly high: string | null;
  /** How the journey enters a text into the box. */
  readonly enter: (box: Locator, text: string) => Promise<void>;
}

/**
 * Enters `text` in the journey and returns what a fresh project shows for the same entry. A minus is refused with its
 * note: where the project stores the value, the journey and the fresh side open the same file holding the negative; the
 * tone generator's frequency is not in the project, so the fresh side types the high value and is refused the minus too.
 */
export async function projectStep(s: ProjectStep, text: string): Promise<BoxReadings> {
  if (!isMinusEntry(text, s.input)) {
    await s.enter(s.input.locate(s.page), text);
    return freshProjectReadings(s.browser, s.baseURL, s.viewport, s.type, s.screens, s.input, text);
  }
  await expectMinusRefused(s.input.locate(s.page), text);
  const high = highFor(s.high, s.input);
  const stored = storedPathOf(s.key, s.input.label, s.type, false);
  if (stored === null) {
    return freshProjectReadingsAfter(s.browser, s.baseURL, s.viewport, s.type, s.screens, s.input,
      [box => enterText(box, high), box => expectMinusRefused(box, text)]);
  }
  const file = await negativeProjectFile(s.page, s.viewport, s.input, stored, text, high);
  await openProjectFileInstead(s.page, s.viewport, file.edited);
  return fileProjectReadings(s.browser, s.baseURL, s.viewport, s.screens, file.edited);
}

/** One step of a sweep over an input on a surface (the filters, the driver editor, the What-if, the Driver tab). */
export interface SurfaceStep {
  readonly page: Page;
  readonly browser: Browser;
  readonly baseURL: string;
  readonly viewport: SweepViewport;
  readonly surface: Surface;
  readonly input: SweepInput;
  /** The surface's tab holding the input; '' where it has none. */
  readonly tab: string;
  readonly screens: readonly SweepScreen[];
  readonly key: string;
  readonly high: string | null;
}

/**
 * Enters `text` on the surface and requires every box, on the surface and on the project screens, to show what a fresh
 * vented project shows for the same entry. A minus is refused with its note, and the surface closed; then:
 * - a surface that writes the project: the journey and the fresh side open the same file holding the negative;
 * - the What-if, which never writes the project: the negative goes into the project file it opens from (file B, from the
 *   journey's project A as it is). B is compared with a fresh context opening B, the project screens must be as B opened
 *   them once the What-if is closed, and A is opened again by the user route for the steps that follow.
 */
export async function checkSurfaceStep(s: SurfaceStep, step: string, text: string): Promise<void> {
  let live: Visit;
  let typed: Visit;
  if (!isMinusEntry(text, s.input)) {
    live = await visit(s.page, s.viewport, s.surface, s.input, s.tab, s.screens, text);
    typed = await freshVisit(s.browser, s.baseURL, s.viewport, 'vented', s.surface, s.input, s.tab, s.screens, text);
      const surfaceDiffs = innerProblems(typed.inner, live);
    await expect.poll(async () => [...surfaceDiffs, ...differences(typed.outer, await readAllBoxes(s.page, s.viewport, s.screens), 'exact', true)],
      {message: `${s.input.label} typed ${step} (${text}): every box must show what a fresh project shows`, timeout: 20_000}).toEqual([]);
    return;
  }
  await s.surface.open(s.page, s.viewport);
  await s.surface.show(s.page, s.tab);
  await expectMinusRefused(s.input.locate(s.page), text);
  // Closed as a person closes it after a refused key, so the project can be saved.
  await s.surface.leave(s.page);
  const stored = storedPathOf(s.key, s.input.label, 'vented', s.surface.name === 'editor');
  if (stored === null) throw new Error(`${s.input.label}: a box with no stored value`);
  const file = await negativeProjectFile(s.page, s.viewport, s.input, stored, text, s.surface.projectStaysUnchanged ? null : highFor(s.high, s.input));
  await openProjectFileInstead(s.page, s.viewport, file.edited);
  const loaded = await readAllBoxes(s.page, s.viewport, s.screens);
  live = await visit(s.page, s.viewport, s.surface, s.input, s.tab, s.screens, null);
  typed = await freshVisitOfFile(s.browser, s.baseURL, s.viewport, s.surface, s.input, s.tab, s.screens, file.edited);
  // Both visits read the project screens the same way (with the What-if, while it is open), so they are compared as read.
  const loadedDiffs = innerProblems(typed.inner, live);
  await expect.poll(async () => [...loadedDiffs, ...differences(typed.outer, live.outer, 'exact', true)],
    {message: `${s.input.label} from a file holding ${text} (${step}): every box must show what a fresh project with that file shows`, timeout: 20_000}).toEqual([]);
  if (!s.surface.projectStaysUnchanged) return;
  await expect.poll(() => projectProblems(s.page, s.viewport, s.surface, s.screens, loaded),
    {message: `${s.input.label}: after the What-if is closed the project screens must be as the file opened them`, timeout: 20_000}).toEqual([]);
  await openProjectFileInstead(s.page, s.viewport, file.unedited);
}
