import {mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {COMPLETE_DRIVER_PROJECT_OWPR, ensureSampleProject} from './sampleProject.js';

/** The figures that follow from Vas, Fs, Sd and the Qs: blank in a file whose driver has no Vas. */
const FOLLOW_FROM_VAS = ['Vas_m3', 'Cms_m_per_N', 'Mms_kg', 'Rms_kg_per_s', 'BL_Tm'];

interface Entry { state: string; value: number | null; precision?: number }
interface Project { saved: { driverEmbedding: { device: { specs: { woofer: Record<string, Entry> } } } } }

function isProject(value: unknown): value is Project {
  if (typeof value !== 'object' || value === null || !('saved' in value)) return false;
  const saved: unknown = value.saved;
  return typeof saved === 'object' && saved !== null && 'driverEmbedding' in saved;
}

/**
 * A project file from the complete-driver sample whose driver has no Vas (Fs, Qes, Qms, Re and Sd stay entered, and Mms,
 * Cms, Rms and BL, which follow from Vas, are blank), optionally with Mms stated as 0. Written beside the generated samples.
 */
export function driverWithoutVasProject(name: string, options: {mmsZero?: boolean} = {}): string {
  ensureSampleProject();
  const project: unknown = JSON.parse(readFileSync(COMPLETE_DRIVER_PROJECT_OWPR, 'utf8'));
  if (!isProject(project)) throw new Error('The complete-driver sample has no driver embedding');
  const woofer = project.saved.driverEmbedding.device.specs.woofer;
  for (const key of FOLLOW_FROM_VAS) delete woofer[key];
  if (options.mmsZero === true) woofer['Mms_kg'] = {state: 'E', value: 0, precision: 0.001};
  const path = join(dirname(COMPLETE_DRIVER_PROJECT_OWPR), `${name}.owpr`);
  mkdirSync(dirname(path), {recursive: true});
  writeFileSync(path, JSON.stringify(project));
  return path;
}
