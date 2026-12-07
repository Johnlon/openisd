import {fileURLToPath} from 'node:url';
import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {OpenISDProject} from '@openisd/design';
import {createEngine} from '@openisd/design/engine';
import {COMPLETE_DRIVER_PROJECT_OWPR, ensureSampleProject} from './sampleProject.js';

/** The figures that follow from Vas, Fs, Sd and the Qs: blank in a file whose driver has no Vas. */
const FOLLOW_FROM_VAS = ['Vas_m3', 'Cms_m_per_N', 'Mms_kg', 'Rms_kg_per_s', 'BL_Tm'];

interface Entry { state: string; value?: number | null; precision?: number }
interface Project { saved: { driverEmbedding: { device: { specs: { woofer: Record<string, Entry> } } } } }

function isProject(value: unknown): value is Project {
  if (typeof value !== 'object' || value === null || !('saved' in value)) return false;
  const saved: unknown = value.saved;
  return typeof saved === 'object' && saved !== null && 'driverEmbedding' in saved;
}

function writeDriverProject(name: string, edit: (woofer: Record<string, Entry>) => Record<string, Entry>): string {
  ensureSampleProject();
  const project: unknown = JSON.parse(readFileSync(COMPLETE_DRIVER_PROJECT_OWPR, 'utf8'));
  if (!isProject(project)) throw new Error('The complete-driver sample has no driver embedding');
  const specs = project.saved.driverEmbedding.device.specs;
  specs.woofer = edit(specs.woofer);
  const path = join(dirname(COMPLETE_DRIVER_PROJECT_OWPR), `${name}.owpr`);
  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(path, JSON.stringify(project));
  return path;
}

/**
 * A project file from the complete-driver sample whose driver has no Vas (Fs, Qes, Qms, Re and Sd stay entered, and Mms,
 * Cms, Rms and BL, which follow from Vas, are blank), optionally with Mms stated as 0.
 */
export function driverWithoutVasProject(name: string, options: {mmsZero?: boolean} = {}): string {
  return writeDriverProject(name, woofer => {
    for (const key of FOLLOW_FROM_VAS) delete woofer[key];
    // The sample's excursion figures state no convention, which the project problem list reports as a note. This fixture is about the blank Vas alone.
    for (const field of ['Xmax', 'Xlim']) {
      if (woofer[`${field}_m`] !== undefined) woofer[`${field}_convention`] = {state: 'L'};
    }
    if (options.mmsZero === true) woofer['Mms_kg'] = {state: 'E', value: 0, precision: 0.001};
    return woofer;
  });
}

/** A project with a named driver whose parameter boxes start empty. */
export function blankDriverProject(name: string): string {
  return writeDriverProject(name, () => ({}));
}

/** The radiator Xmax is deliberately set to 19 m to exercise the out-of-range warning. */
export const DELIBERATELY_OUT_OF_RANGE_XMAX_PROJECT = fileURLToPath(
  new URL('./passive-radiator-deliberately-out-of-range-xmax.owpr', import.meta.url),
);

/** Adds a second problem by entering zero for the driver's Mcost. */
export function passiveRadiatorWithInvalidMcost() {
  const project = OpenISDProject.fromOwprText(readFileSync(DELIBERATELY_OUT_OF_RANGE_XMAX_PROJECT, 'utf8'), createEngine());
  if (Array.isArray(project)) throw new Error(`Could not read the passive radiator fixture: ${project.join(', ')}`);
  project.driver.specs.Mcost_kg_per_s.set(0);
  project.save();
  return {name: 'passive-radiator-with-invalid-mcost.owpr', mimeType: 'application/json', buffer: Buffer.from(project.toOwprText())};
}
