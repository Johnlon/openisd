/**
 * A `.wpr` is read like a Windows profile file: section and key names match regardless of capital
 * letters. A file whose `Description=` is spelled `description=`, or whose `[ProjectInfo]` is
 * spelled `[projectinfo]`, opens with the same description as the unchanged file, and the
 * description survives open, save as `.wpr` and reopen. The same holds for `[Box]`, `[Driver]`
 * and `[PassiveRadiator]` names.
 */
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {WinIsdProjectConverter} from '../../domain/winIsdProjectConverter.js';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const engine = createEngine();
const converter = new WinIsdProjectConverter(engine);

const SEALED = readFileSync(join(FIXTURES, 'sealed-w5-dtvc20.wpr'), 'utf8')
  .replace(/^Description=.*$/m, 'Description=Bench cabinet');
const PASSIVE = readFileSync(join(FIXTURES, 'pr-w5-1.wpr'), 'utf8')
  .replace(/^Description=.*$/m, 'Description=Bench cabinet');

function opened(text: string): OpenISDProject {
  const {value, errors} = converter.winIsdProjectToOpenIsdProject(text);
  if (value === null) throw new Error('import returned problems: ' + JSON.stringify(errors));
  return value;
}

/** Open, save as `.wpr`, reopen: the project a user has after the round trip. */
function roundTripped(text: string): OpenISDProject {
  const {value} = converter.openIsdProjectToWinIsdProject(opened(text));
  return opened(value!.toWpr());
}

describe('the unchanged file', () => {
  it('opens with its description', () => expect(opened(SEALED).description.value).toBe('Bench cabinet'));
});

describe('a key name with other capital letters', () => {
  const text = SEALED.replace('Description=Bench cabinet', 'description=Bench cabinet');
  it('opens with the same description', () => expect(opened(text).description.value).toBe('Bench cabinet'));
  it('keeps the description through save and reopen', () =>
    expect(roundTripped(text).description.value).toBe('Bench cabinet'));
});

describe('a section name with other capital letters', () => {
  const text = SEALED.replace('[ProjectInfo]', '[projectinfo]');
  it('opens with the same description', () => expect(opened(text).description.value).toBe('Bench cabinet'));
  it('keeps the description through save and reopen', () =>
    expect(roundTripped(text).description.value).toBe('Bench cabinet'));
});

describe('other sections and keys with other capital letters', () => {
  const reference = opened(SEALED);
  it('[box] and its keys give the same volume', () => {
    const text = SEALED.replace('[Box]', '[BOX]').replace(/^Vr=/m, 'VR=');
    expect(opened(text).box.sealed.volume_m3.value).toBe(reference.box.sealed.volume_m3.value);
  });
  it('[driver] and its keys give the same driver', () => {
    const lowered = SEALED.replace(/\[Driver\]\r?\n([\s\S]*?)(?=\r?\n\[Box\])/, (_m, body: string) =>
      '[DRIVER]\r\n' + body.replace(/^([A-Za-z]+)=/gm, (_k, name: string) => name.toLowerCase() + '='));
    const p = opened(lowered);
    expect(p.driver.specs.Fs_hz.value).toBe(reference.driver.specs.Fs_hz.value);
    expect(p.driver.specs.Re_ohm.value).toBe(reference.driver.specs.Re_ohm.value);
    expect(p.driver.model.value).toBe(reference.driver.model.value);
  });
  it('[passiveradiator] and its keys give the same radiator', () => {
    const base = opened(PASSIVE);
    const text = PASSIVE.replace('[PassiveRadiator]', '[passiveradiator]').replace(/^Vas=/m, 'vas=').replace(/^Me=/m, 'me=');
    const p = opened(text);
    expect(p.box.passiveRadiator.radiator.spec.Vas_m3.value).toBe(base.box.passiveRadiator.radiator.spec.Vas_m3.value);
    expect(p.box.passiveRadiator.addedMass_kg.value).toBe(base.box.passiveRadiator.addedMass_kg.value);
  });
});
