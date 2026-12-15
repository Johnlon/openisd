/**
 * `OpenISDProject.fromOwprTextRepairing` — a stored project with bad fields loads with those
 * fields reset, and says which.
 * BUG_20261001_one-bad-field-refuses-a-whole-project.
 */
import {describe, expect, it} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {driverFromSpec} from '../fixtures/recordBuilders.js';

const engine = createEngine();

/** A saved sealed project, 30 L, port-velocity limit 25 m/s, as `.owpr` text. */
function savedText(): string {
  const driver = driverFromSpec(engine, {Fs_hz: 30, Qes: 0.4, Qms: 4, Sd_m2: 0.02, Cms_m_per_N: 0.0005, Re_ohm: 6});
  const p = new ProjectBuilder(driver, engine).sealed().volume_m3(0.03).build();
  p.portVelocityLimit_m_per_s.set(25);
  p.save();
  return p.toOwprText();
}

/** The same project with an unsaved change on top: the volume edited to 40 L. */
function editedText(): string {
  const p = OpenISDProject.fromOwprText(savedText(), engine);
  if (Array.isArray(p)) throw new Error(p.join('; '));
  p.box.sealed.volume_m3.set(0.04);
  return p.toOwprText();
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** `text` with the value at `path` replaced by `value`. */
function withValueAt(text: string, path: readonly string[], value: unknown): string {
  const root: unknown = JSON.parse(text);
  let here: unknown = root;
  for (const key of path.slice(0, -1)) {
    if (!isRecord(here)) throw new Error(`no ${key}`);
    here = here[key];
  }
  const last = path[path.length - 1];
  if (!isRecord(here) || last === undefined || !(last in here)) throw new Error(`no ${path.join('.')}`);
  here[last] = value;
  return JSON.stringify(root);
}

function opened(text: string): {project: OpenISDProject; repaired: readonly (readonly (string | number)[])[]} {
  const result = OpenISDProject.fromOwprTextRepairing(text, engine);
  if (Array.isArray(result)) throw new Error(`refused: ${result.join('; ')}`);
  return result;
}

describe('a required field of the wrong type opens at its default, named, in either layer', () => {
  for (const layer of ['saved', 'edited'] as const) {
    const text = (): string => layer === 'saved' ? savedText() : editedText();
    const volume = layer === 'saved' ? 0.03 : 0.04;

    it(`${layer}: "nDrivers": "2" opens with one driver`, () => {
      const path = [layer, 'driverEmbedding', 'nDrivers'];
      const result = opened(withValueAt(text(), path, '2'));
      expect(result.repaired).toEqual([path]);
      expect(result.project.nDrivers.value).toBe(1);
      expect(result.project.box.sealed.volume_m3.value).toBeCloseTo(volume, 9);
      expect(result.project.isModified()).toBe(layer === 'edited');
    });

    it(`${layer}: a loss "Ql": null opens with the new-box Ql`, () => {
      const path = [layer, 'box', 'sealed', 'losses', 'Ql'];
      const result = opened(withValueAt(text(), path, null));
      expect(result.repaired).toEqual([path]);
      expect(result.project.cloneSession()[layer]?.box.sealed.losses).toEqual({Ql: 10, Qa: 100});
      expect(result.project.box.sealed.volume_m3.value).toBeCloseTo(volume, 9);
    });

    it(`${layer}: "volume_m3": "12" opens with the volume blank, the rest of the box kept`, () => {
      const path = [layer, 'box', 'sealed', 'volume_m3'];
      const result = opened(withValueAt(text(), path, '12'));
      expect(result.repaired).toEqual([path]);
      expect(result.project.cloneSession()[layer]?.box.sealed.volume_m3).toBeNull();
      expect(result.project.cloneSession()[layer]?.box.sealed.losses).toEqual({Ql: 10, Qa: 100});
      expect(result.project.nDrivers.value).toBe(1);
    });
  }

  it('an unsaved layer that cannot be read is dropped and named; the saved design opens', () => {
    const result = opened(withValueAt(editedText(), ['edited', 'driverEmbedding', 'device'], 5));
    expect(result.repaired).toContainEqual(['edited']);
    expect(result.project.isModified()).toBe(false);
    expect(result.project.box.sealed.volume_m3.value).toBeCloseTo(0.03, 9);
  });
});

describe('OpenISDProject.fromOwprTextRepairing', () => {
  it('a clean project loads with nothing repaired', () => {
    const result = OpenISDProject.fromOwprTextRepairing(savedText(), engine);
    if (Array.isArray(result)) throw new Error(result.join('; '));
    expect(result.repaired).toEqual([]);
  });

  it('a bad field is reset and named; every other field survives', () => {
    const text = savedText();
    const broken = text.replace(/"portVelocityLimit_m_per_s":\s*25/, '"portVelocityLimit_m_per_s": "fast"');
    expect(broken).not.toBe(text);
    expect(Array.isArray(OpenISDProject.fromOwprText(broken, engine))).toBe(true); // the old loader refuses it

    const result = OpenISDProject.fromOwprTextRepairing(broken, engine);
    if (Array.isArray(result)) throw new Error(result.join('; '));
    expect(result.repaired).toEqual([['saved', 'box', 'portVelocityLimit_m_per_s']]);
    expect(result.project.portVelocityLimit_m_per_s.value).toBe(17);   // the field's own default
    expect(result.project.box.sealed.volume_m3.value).toBeCloseTo(0.03, 9); // the design survives
  });

  it('a key the schema does not know (written by a later build) is dropped silently', () => {
    const broken = savedText().replace('"saved": {', '"saved": {"notAField": 1,');
    const result = OpenISDProject.fromOwprTextRepairing(broken, engine);
    if (Array.isArray(result)) throw new Error(result.join('; '));
    expect(result.repaired).toEqual([]);
    expect(result.project.box.sealed.volume_m3.value).toBeCloseTo(0.03, 9);
  });

  it('text that is not a project at all is still refused', () => {
    expect(Array.isArray(OpenISDProject.fromOwprTextRepairing('not json', engine))).toBe(true);
    expect(Array.isArray(OpenISDProject.fromOwprTextRepairing('[1,2]', engine))).toBe(true);
  });
});
