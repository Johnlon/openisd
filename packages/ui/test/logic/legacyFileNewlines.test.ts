import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {it} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import {createFileStorage, createMemoryStorage} from '@openisd/persistence';
import {DriverFileFormat, ProjectFileFormat} from '../../src/fileFormat.js';
import {decodeDriverFileBytes} from '../../src/logic/driverFileText.js';
import {DesignFiles, driverToWdrBytes} from '../../src/logic/fileImportExport.js';
import {exportedFilesOn, projectRepoOn} from '../fixtures/repoOn.js';

const engine = createEngine();
const files = new DesignFiles(engine,
  projectRepoOn(engine, createFileStorage(), createMemoryStorage(), 'http://localhost'),
  exportedFilesOn());
const note = 'Measured at 20 C\nRepeat at 25 C';
const fixture = new URL('../../../design/test/winisd/fixtures/sealed-w5-dtvc20.wpr', import.meta.url);
const precisionDevices = new URL('../../../../drivers/winisdpro/Precision Devices P15-300.wdr', import.meta.url);

function projectWithNotes() {
  const {text} = decodeDriverFileBytes(readFileSync(fixture), ProjectFileFormat.Wpr);
  const {value: project, errors} = files.projectFromText(text, ProjectFileFormat.Wpr);
  assert.ok(project, JSON.stringify(errors));
  project.description.set(note);
  project.driver.comment.set(note);
  project.nDrivers.set(2);
  return project;
}

/** Latin-1 gives each byte its own code point so comparisons include the exact on-disk bytes. */
function fieldLine(bytes: Uint8Array, key: string): string {
  const line = Buffer.from(bytes).toString('latin1').split(/\r?\n/).find(row => row.startsWith(key + '='));
  assert.ok(line, `missing ${key} line`);
  return line;
}

it('reopens both lines of a .wpr description and stores them in one INI field', () => {
  const format = ProjectFileFormat.Wpr;
  const {value: bytes, errors} = files.projectToWprBytes(projectWithNotes());
  assert.ok(bytes, JSON.stringify(errors));
  const {value: reopened} = files.projectFromText(decodeDriverFileBytes(bytes, format).text, format);
  assert.ok(reopened);
  assert.equal(reopened.description.value, note);
  assert.equal(fieldLine(bytes, 'Description'), 'Description=Measured at 20 C\xa4Repeat at 25 C');
});

it('writes a single A4 byte for a line break in a .wdr comment', () => {
  const {value: bytes, errors} = driverToWdrBytes(projectWithNotes().driver);
  assert.ok(bytes, JSON.stringify(errors));
  assert.equal(fieldLine(bytes, 'Comment'), 'Comment=Measured at 20 C\xa4Repeat at 25 C');
});

it('writes a single A4 byte for a line break in the driver embedded in a .wpr', () => {
  const format = ProjectFileFormat.Wpr;
  const {value: bytes, errors} = files.projectToWprBytes(projectWithNotes());
  assert.ok(bytes, JSON.stringify(errors));
  assert.equal(fieldLine(bytes, 'Comment'), 'Comment=Measured at 20 C\xa4Repeat at 25 C');
  const {value: reopened} = files.projectFromText(decodeDriverFileBytes(bytes, format).text, format);
  assert.ok(reopened);
  assert.equal(reopened.driver.comment.value, note);
});

it('opens the Precision Devices P15-300 comment and saves the original comment bytes', () => {
  const format = DriverFileFormat.Wdr;
  const original = readFileSync(precisionDevices);
  const originalLine = fieldLine(original, 'Comment');
  assert.ok(originalLine.includes('Cornwall\xa4TR15'));
  const {value: driver, errors} = files.driverFromText(decodeDriverFileBytes(original, format).text, format);
  assert.ok(driver, JSON.stringify(errors));
  assert.equal(driver.comment.value, originalLine.slice('Comment='.length).replaceAll('\xa4', '\n'));
  const {value: bytes, errors: exportErrors} = driverToWdrBytes(driver);
  assert.ok(bytes, JSON.stringify(exportErrors));
  assert.equal(fieldLine(bytes, 'Comment'), originalLine);
});

it('keeps multiline notes and the full serialized .owpr stable across open and save', () => {
  const format = ProjectFileFormat.Owpr;
  const text = files.projectToOwprText(projectWithNotes());
  const bytes = new TextEncoder().encode(text);
  const {value: reopened, errors} = files.projectFromText(decodeDriverFileBytes(bytes, format).text, format);
  assert.ok(reopened, JSON.stringify(errors));
  assert.equal(reopened.description.value, note);
  assert.equal(reopened.driver.comment.value, note);
  assert.equal(reopened.nDrivers.value, 2);
  assert.equal(files.projectToOwprText(reopened), text);
});

it('keeps a multiline comment and the full serialized .owdr stable across open and save', () => {
  const format = DriverFileFormat.Owdr;
  const bytes = files.driverToOwdrBytes(projectWithNotes().driver);
  const {value: driver, errors} = files.driverFromText(decodeDriverFileBytes(bytes, format).text, format);
  assert.ok(driver, JSON.stringify(errors));
  assert.equal(driver.comment.value, note);
  assert.deepEqual(files.driverToOwdrBytes(driver), bytes);
});
