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
const DAYTON = JSON.parse(readFileSync(join(ROOT, 'packages/ui/public/drivers/dayton-audio/rss460-pr.json'), 'utf8')) as Record<string, any>;
const WOOFER = JSON.parse(readFileSync(join(ROOT, 'packages/ui/public/drivers/dayton-audio/hts545he-4.json'), 'utf8')) as Record<string, any>;
const PROJECT_FIXTURE = readFileSync(join(here, '..', 'fixtures', 'air-migration', 'saved-by-t375-sample_project_vented.owpr'), 'utf8');

describe('excursion convention schema version 7', () => {
  it('accepts entered, calculated, and not-available Xmax and Xlim conventions on driver and radiator specs', () => {
    const driver = structuredClone(WOOFER);
    const woofer = driver.specs.woofer;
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
      invalid.specs.woofer.Xmax_convention = {state: 'E', value};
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
    record.specs.woofer.Xmax_m = {state: 'E', value: 0.016};
    record.specs.woofer.Xmax_convention = {state: 'E', value: 'peak-to-peak'};
    record.specs.woofer.Xlim_m = {state: 'N'};
    record.specs.woofer.Xlim_convention = {state: 'E', value: 'one-way'};
    const loaded = OpenISDDriverStandalone.fromConformingRecord(record, createEngine());
    assert.ok(!Array.isArray(loaded));
    const saved = JSON.parse(loaded.toOwdrText());
    expect(saved.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(saved.specs.woofer.Xmax_m).toEqual(record.specs.woofer.Xmax_m);
    expect(saved.specs.woofer.Xmax_convention).toEqual(record.specs.woofer.Xmax_convention);
    expect(saved.specs.woofer.Xlim_m).toEqual(record.specs.woofer.Xlim_m);
    expect(saved.specs.woofer.Xlim_convention).toEqual(record.specs.woofer.Xlim_convention);
    const reloaded = OpenISDDriverStandalone.fromOwdrText(loaded.toOwdrText(), createEngine());
    assert.ok(!Array.isArray(reloaded));
    const afterReload = JSON.parse(reloaded.toOwdrText());
    expect(afterReload.specs.woofer.Xmax_convention).toEqual(record.specs.woofer.Xmax_convention);
    expect(afterReload.specs.woofer.Xlim_convention).toEqual(record.specs.woofer.Xlim_convention);
  });

  it('version 7 project save and load keeps explicit excursion conventions unchanged', () => {
    const compacted = compactedStoredText(JSON.stringify({id: 'p1', ...JSON.parse(PROJECT_FIXTURE)}));
    assert.ok(compacted);
    expect(JSON.parse(compacted).schemaVersion).toBe(7);
    const packageCompacted = packageCompactedStoredText(JSON.stringify({id: 'p1', ...JSON.parse(PROJECT_FIXTURE)}));
    assert.ok(packageCompacted);
    expect(JSON.parse(packageCompacted).schemaVersion).toBe(7);
    const projectFile = JSON.parse(PROJECT_FIXTURE) as Record<string, any>;
    projectFile.id = 'p1';
    const embedded = projectFile.saved.driverEmbedding.device;
    embedded.specs.woofer.Xmax_convention = {state: 'E', value: 'peak-to-peak'};
    embedded.specs.woofer.Xlim_convention = {state: 'N'};
    const upgraded = upgradeToCurrent(projectFile);
    assert.ok('value' in upgraded);
    const session = openISDProjectSessionJsonSchema.safeParse(upgraded.value);
    if (!session.success) throw new Error(session.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`).join('; '));
    const loaded = OpenISDProject.fromOwprText(JSON.stringify(projectFile), createEngine());
    if (Array.isArray(loaded)) throw new Error(loaded.join('; '));
    const saved = JSON.parse(loaded.toOwprText());
    expect(saved.schemaVersion).toBe(7);
    expect(saved.saved.driverEmbedding.device.specs.woofer.Xmax_convention).toEqual({state: 'E', value: 'peak-to-peak'});
    expect(saved.saved.driverEmbedding.device.specs.woofer.Xlim_convention).toEqual({state: 'N'});
    const reloaded = OpenISDProject.fromOwprText(loaded.toOwprText(), createEngine());
    assert.ok(!Array.isArray(reloaded));
    const afterReload = JSON.parse(reloaded.toOwprText());
    expect(afterReload.saved.driverEmbedding.device.specs.woofer.Xmax_convention).toEqual({state: 'E', value: 'peak-to-peak'});
  });

  it('migrated project keeps legacy origin through save and reopen', () => {
    const loaded = OpenISDProject.fromOwprText(PROJECT_FIXTURE, createEngine());
    assert.ok(!Array.isArray(loaded));
    const saved = loaded.toOwprText();
    const record = JSON.parse(saved);
    const section = record.saved.driverEmbedding.device.specs.woofer;
    expect(section.Xmax_convention).toEqual({state: 'L'});
    const reopened = OpenISDProject.fromOwprText(saved, createEngine());
    assert.ok(!Array.isArray(reopened));
    expect(JSON.parse(reopened.toOwprText()).saved.driverEmbedding.device.specs.woofer.Xmax_convention).toEqual({state: 'L'});
  });

  it('version 3 stored project compaction writes the upgraded version and legacy origin', () => {
    const stored = JSON.parse(readFileSync(join(ROOT, 'packages/persistence/test/fixtures/stored-v3-projects.json'), 'utf8')) as Record<string, any>;
    const text = stored.entries[0].text as string;
    const compacted = compactedStoredText(text);
    assert.ok(compacted);
    const output = JSON.parse(compacted) as Record<string, any>;
    expect(output.schemaVersion).toBe(7);
    expect(output.saved.driverEmbedding.device.specs.woofer.Xmax_convention).toEqual({state: 'L'});
  });

  it('compaction drops transient cursor drafts from both project layers during upgrade', () => {
    const project = JSON.parse(PROJECT_FIXTURE);
    const state = {...project.saved, cursorDraft: '125'};
    const compacted = compactedStoredText(JSON.stringify({...project, id: 'p1', saved: state, edited: state}));
    assert.ok(compacted);
    const output = JSON.parse(compacted);
    expect(output.schemaVersion).toBe(7);
    expect(output.saved).not.toHaveProperty('cursorDraft');
    expect(output.edited).not.toHaveProperty('cursorDraft');
  });

  it('typing over a migrated legacy value ends its marker, while save and reopen retain the change', () => {
    const old = structuredClone(WOOFER);
    old.schemaVersion = 6;
    old.specs.woofer.Xmax_m = {state: 'E', value: 0.00625, precision: 0.000125};
    delete old.specs.woofer.Xmax_convention;
    const upgraded = upgradeToCurrent(old);
    assert.ok('value' in upgraded);
    const loaded = OpenISDDriverStandalone.fromConformingRecord(upgraded.value, createEngine());
    assert.ok(!Array.isArray(loaded));
    expect(loaded.specs.Xmax_m.value).toBe(0.00625);
    expect(loaded.specs.Xmax_m.precision).toBe(0.000125);
    expect(JSON.parse(loaded.toOwdrText()).specs.woofer.Xmax_convention).toEqual({state: 'L'});
    loaded.specs.Xmax_m.set(0.007, 0.0005);
    const saved = loaded.toOwdrText();
    expect(JSON.parse(saved).specs.woofer.Xmax_m).toEqual({state: 'E', value: 0.007, precision: 0.0005});
    expect(JSON.parse(saved).specs.woofer.Xmax_convention).toBeUndefined();
    const reopened = OpenISDDriverStandalone.fromOwdrText(saved, createEngine());
    assert.ok(!Array.isArray(reopened));
    expect(JSON.parse(reopened.toOwdrText()).specs.woofer.Xmax_convention).toBeUndefined();
  });
});
