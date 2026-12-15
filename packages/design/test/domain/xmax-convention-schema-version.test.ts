import {describe, expect, it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import {driverDeviceJsonSchema, openISDProjectSessionJsonSchema, radiatorDeviceJsonSchema} from '../../domain/openisdSchema.js';
import {CURRENT_SCHEMA_VERSION, upgradeToCurrent} from '../../domain/schemaVersion.js';
import {OpenISDDriverStandalone} from '../../domain/driver/openISDDriver.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {compactedStoredText} from '../../domain/project/projectSerialization.js';
import {createEngine} from '../../engine/index.js';
import {compactedStoredText as packageCompactedStoredText} from '@openisd/design';

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, '..', '..', '..', '..');

type Obj = Record<string, unknown>;
function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
/** The object found by following keys from v; fails the test if any step is not an object. */
function at(v: unknown, ...keys: string[]): Obj {
  let node = v;
  for (const key of keys) {
    if (!isObj(node)) throw new Error(`not an object before ${key}`);
    node = node[key];
  }
  if (!isObj(node)) throw new Error(`not an object at ${keys.join('.')}`);
  return node;
}
function parsed(text: string): Obj {
  return at(JSON.parse(text));
}
const DAYTON = parsed(readFileSync(join(ROOT, 'packages/ui/public/drivers/dayton-audio/rss460-pr.json'), 'utf8'));
const WOOFER = parsed(readFileSync(join(ROOT, 'packages/ui/public/drivers/dayton-audio/hts545he-4.json'), 'utf8'));
const PROJECT_FIXTURE = readFileSync(join(here, '..', 'fixtures', 'air-migration', 'saved-by-t375-sample_project_vented.owpr'), 'utf8');

describe('excursion convention schema version 7', () => {
  it('accepts entered, calculated, and not-available Xmax and Xlim conventions on driver and radiator specs', () => {
    const driver = structuredClone(WOOFER);
    const woofer = at(driver, 'specs', 'woofer');
    woofer.Xmax_convention = {state: 'E', value: 'peak-to-peak'};
    woofer.Xlim_convention = {state: 'C', value: 'one-way'};
    woofer.Xmax_m = {state: 'N'};
    woofer.Xlim_m = {state: 'E', value: 0.03};
    const tweeter = driverDeviceJsonSchema.safeParse(driver);
    expect(tweeter.success).toBe(true);

    const radiator = structuredClone(DAYTON);
    radiator.specs = {'passive-radiator': {
      Xmax_m: {state: 'E', value: 0.016}, Xmax_convention: {state: 'N'},
      Xlim_m: {state: 'C', value: 0.02}, Xlim_convention: {state: 'E', value: 'one-way'},
    }};
    expect(radiatorDeviceJsonSchema.safeParse(radiator).success).toBe(true);
    for (const value of ['two-way', 'pp', 1]) {
      const invalid = structuredClone(driver);
      at(invalid, 'specs', 'woofer').Xmax_convention = {state: 'E', value};
      expect(driverDeviceJsonSchema.safeParse(invalid).success).toBe(false);
    }
  });

  it('upgrade keeps excursion values as stored and marks their conventions as legacy-origin', () => {
    const old = {schemaVersion: 6, specs: {'passive-radiator': {
      Xmax_m: {state: 'E', value: 0.034}, Xlim_m: {state: 'C', value: 0.012},
    }}};
    const result = upgradeToCurrent(old);
    assert.ok('value' in result);
    expect(result.value).toEqual({schemaVersion: 7, specs: {'passive-radiator': {
      Xmax_m: {state: 'E', value: 0.034}, Xmax_convention: {state: 'L'},
      Xlim_m: {state: 'C', value: 0.012}, Xlim_convention: {state: 'L'},
    }}});
  });

  it('version 7 driver save and load keeps excursion fields unchanged', () => {
    const record = structuredClone(WOOFER);
    record.schemaVersion = 7;
    const recordWoofer = at(record, 'specs', 'woofer');
    recordWoofer.Xmax_m = {state: 'E', value: 0.016};
    recordWoofer.Xmax_convention = {state: 'E', value: 'peak-to-peak'};
    recordWoofer.Xlim_m = {state: 'N'};
    recordWoofer.Xlim_convention = {state: 'E', value: 'one-way'};
    const loaded = OpenISDDriverStandalone.fromConformingRecord(record, createEngine());
    assert.ok(!Array.isArray(loaded));
    const saved = parsed(loaded.toOwdrText());
    expect(saved.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    const savedWoofer = at(saved, 'specs', 'woofer');
    expect(savedWoofer.Xmax_m).toEqual(recordWoofer.Xmax_m);
    expect(savedWoofer.Xmax_convention).toEqual(recordWoofer.Xmax_convention);
    expect(savedWoofer.Xlim_m).toEqual(recordWoofer.Xlim_m);
    expect(savedWoofer.Xlim_convention).toEqual(recordWoofer.Xlim_convention);
    const reloaded = OpenISDDriverStandalone.fromOwdrText(loaded.toOwdrText(), createEngine());
    assert.ok(!Array.isArray(reloaded));
    const afterReload = at(parsed(reloaded.toOwdrText()), 'specs', 'woofer');
    expect(afterReload.Xmax_convention).toEqual(recordWoofer.Xmax_convention);
    expect(afterReload.Xlim_convention).toEqual(recordWoofer.Xlim_convention);
  });

  it('version 7 project save and load keeps explicit excursion conventions unchanged', () => {
    const compacted = compactedStoredText(JSON.stringify({id: 'p1', ...JSON.parse(PROJECT_FIXTURE)}));
    assert.ok(compacted);
    expect(parsed(compacted).schemaVersion).toBe(7);
    const packageCompacted = packageCompactedStoredText(JSON.stringify({id: 'p1', ...JSON.parse(PROJECT_FIXTURE)}));
    assert.ok(packageCompacted);
    expect(parsed(packageCompacted).schemaVersion).toBe(7);
    const projectFile = parsed(PROJECT_FIXTURE);
    projectFile.id = 'p1';
    const embedded = at(projectFile, 'saved', 'driverEmbedding', 'device', 'specs', 'woofer');
    embedded.Xmax_convention = {state: 'E', value: 'peak-to-peak'};
    embedded.Xlim_convention = {state: 'N'};
    const upgraded = upgradeToCurrent(projectFile);
    assert.ok('value' in upgraded);
    const session = openISDProjectSessionJsonSchema.safeParse(upgraded.value);
    if (!session.success) throw new Error(session.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; '));
    const loaded = OpenISDProject.fromOwprText(JSON.stringify(projectFile), createEngine());
    if (Array.isArray(loaded)) throw new Error(loaded.join('; '));
    const saved = parsed(loaded.toOwprText());
    expect(saved.schemaVersion).toBe(7);
    expect(at(saved, 'saved', 'driverEmbedding', 'device', 'specs', 'woofer').Xmax_convention).toEqual({state: 'E', value: 'peak-to-peak'});
    expect(at(saved, 'saved', 'driverEmbedding', 'device', 'specs', 'woofer').Xlim_convention).toEqual({state: 'N'});
    const reloaded = OpenISDProject.fromOwprText(loaded.toOwprText(), createEngine());
    assert.ok(!Array.isArray(reloaded));
    const afterReload = parsed(reloaded.toOwprText());
    expect(at(afterReload, 'saved', 'driverEmbedding', 'device', 'specs', 'woofer').Xmax_convention).toEqual({state: 'E', value: 'peak-to-peak'});
  });

  it('migrated project keeps legacy origin through save and reopen', () => {
    const loaded = OpenISDProject.fromOwprText(PROJECT_FIXTURE, createEngine());
    assert.ok(!Array.isArray(loaded));
    const saved = loaded.toOwprText();
    const section = at(parsed(saved), 'saved', 'driverEmbedding', 'device', 'specs', 'woofer');
    expect(section.Xmax_convention).toEqual({state: 'L'});
    const reopened = OpenISDProject.fromOwprText(saved, createEngine());
    assert.ok(!Array.isArray(reopened));
    expect(at(parsed(reopened.toOwprText()), 'saved', 'driverEmbedding', 'device', 'specs', 'woofer').Xmax_convention).toEqual({state: 'L'});
  });

  it('version 3 stored project compaction writes the upgraded version and legacy origin', () => {
    const stored = parsed(readFileSync(join(ROOT, 'packages/persistence/test/fixtures/stored-v3-projects.json'), 'utf8'));
    assert.ok(Array.isArray(stored.entries));
    const text = at(stored.entries[0]).text;
    assert.ok(typeof text === 'string');
    const compacted = compactedStoredText(text);
    assert.ok(compacted);
    const output = parsed(compacted);
    expect(output.schemaVersion).toBe(7);
    expect(at(output, 'saved', 'driverEmbedding', 'device', 'specs', 'woofer').Xmax_convention).toEqual({state: 'L'});
  });

  it('compaction drops transient cursor drafts from both project layers during upgrade', () => {
    const project = parsed(PROJECT_FIXTURE);
    const state = {...at(project, 'saved'), cursorDraft: '125'};
    const compacted = compactedStoredText(JSON.stringify({...project, id: 'p1', saved: state, edited: state}));
    assert.ok(compacted);
    const output = parsed(compacted);
    expect(output.schemaVersion).toBe(7);
    expect(output.saved).not.toHaveProperty('cursorDraft');
    expect(output.edited).not.toHaveProperty('cursorDraft');
  });

  it('typing over a migrated legacy value ends its marker, while save and reopen retain the change', () => {
    const old = structuredClone(WOOFER);
    old.schemaVersion = 6;
    const oldWoofer = at(old, 'specs', 'woofer');
    oldWoofer.Xmax_m = {state: 'E', value: 0.00625, precision: 0.000125};
    delete oldWoofer.Xmax_convention;
    const upgraded = upgradeToCurrent(old);
    assert.ok('value' in upgraded);
    const loaded = OpenISDDriverStandalone.fromConformingRecord(upgraded.value, createEngine());
    assert.ok(!Array.isArray(loaded));
    expect(loaded.specs.Xmax_m.value).toBe(0.00625);
    expect(loaded.specs.Xmax_m.precision).toBe(0.000125);
    expect(at(parsed(loaded.toOwdrText()), 'specs', 'woofer').Xmax_convention).toEqual({state: 'L'});
    loaded.specs.Xmax_m.set(0.007, 0.0005);
    const saved = loaded.toOwdrText();
    expect(at(parsed(saved), 'specs', 'woofer').Xmax_m).toEqual({state: 'E', value: 0.007, precision: 0.0005});
    expect(at(parsed(saved), 'specs', 'woofer').Xmax_convention).toBeUndefined();
    const reopened = OpenISDDriverStandalone.fromOwdrText(saved, createEngine());
    assert.ok(!Array.isArray(reopened));
    expect(at(parsed(reopened.toOwdrText()), 'specs', 'woofer').Xmax_convention).toBeUndefined();
  });
});
