/**
 * The `Comment=` line of a `.wpr`'s `[PassiveRadiator]` section survives open, save as `.wpr` and
 * reopen, as the driver's `Comment=` already does.
 */
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {WinIsdProjectConverter} from '../../domain/winIsdProjectConverter.js';
import {WinISDProject} from '../../winisd/winisdProject.js';

const FIXTURE = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'pr-mass-balanced.wpr'), 'utf8');
const converter = new WinIsdProjectConverter(createEngine());

const COMMENT = 'PR-MASS balanced. Synthetic fixture. No added radiator mass (Me = 0 kg). The 30.96 Hz saved tuning agrees with the radiator and 15 L box. This is the reference radiator transfer sweep.';

function opened(text: string): OpenISDProject {
  const {value, errors} = converter.winIsdProjectToOpenIsdProject(text);
  if (value === null) throw new Error('import returned problems: ' + JSON.stringify(errors));
  return value;
}

function saved(project: OpenISDProject): string {
  const {value} = converter.openIsdProjectToWinIsdProject(project);
  return value!.toWpr();
}

describe('[PassiveRadiator] Comment', () => {
  it('the fixture states the comment', () =>
    expect(WinISDProject.fromWprIni(FIXTURE).value('PassiveRadiator', 'Comment')).toBe(COMMENT));

  it('is on the opened project\'s radiator', () =>
    expect(opened(FIXTURE).box.passiveRadiator.radiator.comment.value).toBe(COMMENT));

  it('is written by save as .wpr', () =>
    expect(WinISDProject.fromWprIni(saved(opened(FIXTURE))).value('PassiveRadiator', 'Comment')).toBe(COMMENT));

  it('survives open, save and reopen', () =>
    expect(opened(saved(opened(FIXTURE))).box.passiveRadiator.radiator.comment.value).toBe(COMMENT));

  it('keeps a comment of several lines', () => {
    const project = opened(FIXTURE);
    project.box.passiveRadiator.radiator.comment.set('first line\nsecond line');
    expect(opened(saved(project)).box.passiveRadiator.radiator.comment.value).toBe('first line\nsecond line');
  });

  it('a file with no radiator comment gets none written', () => {
    const lines = FIXTURE.split(/\r?\n/);
    const radiatorStart = lines.indexOf('[PassiveRadiator]');
    const withoutComment = [...lines.slice(0, radiatorStart + 1), ...lines.slice(radiatorStart + 1).filter(l => !l.startsWith('Comment='))].join('\r\n');
    expect(WinISDProject.fromWprIni(saved(opened(withoutComment))).value('PassiveRadiator', 'Comment')).toBeUndefined();
  });
});
