/**
 * Six one-input paired fixtures. Each pair differs in one saved input of a sealed, vented or passive-radiator WinISD
 * project; the checks below say what must change and what must stay the same.
 */
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {WinIsdProjectConverter} from '../../domain/winIsdProjectConverter.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {WinISDDriver} from '../../winisd/winisdDriver.js';
import {winISDDriverToOpenISDDeviceJson} from '../../domain/winIsdDriverImport.js';

type Case = {
  id: string; topology: string; section: string; field: string;
  balanced: number; perturbed: number; unit: string; intent: string;
  scenarios: Record<'balanced' | 'perturbed', string>;
};

const here = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'paired-acoustic');
function isCases(value: unknown): value is Case[] {
  return Array.isArray(value) && value.every((item: unknown) => typeof item === 'object' && item !== null
    && ['id', 'topology', 'section', 'field', 'unit', 'intent'].every(key => typeof Reflect.get(item, key) === 'string')
    && typeof Reflect.get(item, 'balanced') === 'number' && typeof Reflect.get(item, 'perturbed') === 'number');
}
const manifest: unknown = JSON.parse(readFileSync(join(here, 'manifest.json'), 'utf8'));
if (!isCases(manifest)) throw new Error('manifest.json is not a list of cases');
const cases: Case[] = manifest;
const engine = createEngine();
const converter = new WinIsdProjectConverter(engine);
const fixture = (name: string) => readFileSync(join(here, name), 'utf8');

function ini(text: string) {
  const fields: Record<string, string> = {};
  let section = '';
  for (const line of text.trim().split(/\r?\n/)) {
    if (line.startsWith('[')) section = line.slice(1, -1);
    const split = line.indexOf('=');
    if (split >= 0) {
      const key = section + '.' + line.slice(0, split);
      assert.ok(!Object.hasOwn(fields, key), 'Duplicate field ' + key);
      fields[key] = line.slice(split + 1);
    }
  }
  return fields;
}

function near(actual: number | null, expected: number, tolerance: number, label: string) {
  assert.ok(actual !== null && Math.abs(actual - expected) <= tolerance,
    `${label}: actual ${actual}; expected ${expected} ± ${tolerance}`);
}

function run(item: Case, variant: 'balanced' | 'perturbed') {
  const name = item.id + '-' + variant;
  const input = fixture(name + '.wpr');
  const fields = ini(input);
  const wdr = fixture(name + '.wdr');
  const standaloneFields = ini(wdr);
  assert.deepEqual(standaloneFields, Object.fromEntries(
    Object.entries(fields).filter(([key]) => key.startsWith('Driver.'))));
  const device = winISDDriverToOpenISDDeviceJson(WinISDDriver.fromWdrIni(wdr));
  assert.equal(device.record.comment?.value, fields['Driver.Comment']);
  const {value: project, errors} = converter.winIsdProjectToOpenIsdProject(input);
  assert.ok(project, name + ': ' + JSON.stringify(errors));
  assert.ok(!errors.some(error => error.level === 'error'), JSON.stringify(errors));
  assert.equal(project.description.value, fields['ProjectInfo.Description']);
  assert.equal(project.driver.comment.value, fields['Driver.Comment']);
  const marker = `${item.id} ${variant}. Synthetic fixture. `;
  const scenario = item.scenarios[variant];
  const driverRole = item.id === 'DRV-RE' ? 'Coil resistance is the test input. '
    : 'Powered driver held constant across the pair. ';
  assert.notEqual(item.scenarios.balanced, item.scenarios.perturbed);
  assert.equal(fields['ProjectInfo.Description'], marker + scenario);
  assert.equal(fields['Driver.Comment'], marker + driverRole + scenario);

  if (item.topology === 'radiator') {
    const textComment = fields['PassiveRadiator.Comment'];
    assert.equal(textComment, marker + scenario);
    const radiator = project.box.passiveRadiator.radiator;
    // The import keeps the radiator's comment.
    assert.equal(radiator.comment.value, textComment);
  }
  const nativeText = project.toOwprText();
  const native = OpenISDProject.fromOwprText(nativeText, engine);
  assert.ok(!Array.isArray(native), JSON.stringify(native));
  assert.equal(native.description.value, fields['ProjectInfo.Description']);
  assert.equal(native.driver.comment.value, fields['Driver.Comment']);
  if (item.topology === 'radiator') {
    assert.equal(native.box.passiveRadiator.radiator.comment.value, fields['PassiveRadiator.Comment']);
  }
  const {values, issues} = native.sweep({fmin: 15, fmax: 240, N: 120});
  assert.ok(values, name + ': ' + JSON.stringify(issues));
  assert.equal(values.fs.length, 121);
  for (const trace of [values.tfMag, values.zmag, values.exc, values.rearPortGain,
    values.pv, values.prTfMag, values.excPR]) {
    if (trace === null) continue;
    assert.equal(trace.length, values.fs.length);
    assert.ok(trace.every(Number.isFinite));
  }
  assert.ok(values.fs.every(Number.isFinite));
  assert.equal(values.prTfMag === null, item.topology !== 'radiator');
  assert.equal(values.rearPortGain === null, item.topology !== 'vented');
  return {fields, project: native, values, warnings: errors, issues};
}

const delta = (left: number[], right: number[]) =>
  Math.max(...left.map((value, index) => Math.abs(value - right[index])));

function checkPair(item: Case) {
  const control = run(item, 'balanced');
  const changed = run(item, 'perturbed');
  const key = item.section + '.' + item.field;
  const differences = Object.keys(control.fields).filter(field =>
    !['ProjectInfo.Description', 'Driver.Comment', 'PassiveRadiator.Comment'].includes(field)
      && control.fields[field] !== changed.fields[field]);
  assert.deepEqual(Object.keys(control.fields), Object.keys(changed.fields));
  assert.deepEqual(differences, [key]);
  assert.equal(Number(control.fields[key]), item.balanced);
  assert.equal(Number(changed.fields[key]), item.perturbed);

  const before = control.project;
  const after = changed.project;
  const responseDelta = delta(control.values.tfMag, changed.values.tfMag);
  const impedanceDelta = delta(control.values.zmag, changed.values.zmag);
  let physics = {};
  switch (item.id) {
    case 'DRV-RE': {
      const qes = (fields: Record<string, string>) => {
        const get = (name: string) => Number(fields['Driver.' + name]);
        return 2 * Math.PI * get('Fs') * get('Mms') * get('Re') / get('BL') ** 2;
      };
      const qSaved = Number(control.fields['Driver.Qes']);
      near(qes(control.fields), qSaved, 1e-8, 'baseline Qes');
      near(qes(changed.fields), qSaved * 1.5, 1e-8, 'perturbed implied Qes');
      near(before.driver.specs.Re_ohm.value, item.balanced, 1e-12, 'control Re ohm');
      near(after.driver.specs.Re_ohm.value, item.perturbed, 1e-12, 'changed Re ohm');
      near(after.driver.specs.Qes.value, qSaved, 1e-12, 'saved Qes retained');
      const inferredMotorRatio = (fields: Record<string, string>) =>
        1 / (2 * Math.PI * Number(fields['Driver.Fs']) * Number(fields['Driver.Qes']) * Number(fields['Driver.Cms']));
      near(inferredMotorRatio(changed.fields), inferredMotorRatio(control.fields), 1e-12, 'Qes-derived BL squared/Re');
      near(responseDelta, 0, 1e-10, 'normalized transfer unchanged');
      assert.ok(impedanceDelta > 1);
      physics = {qSaved, impliedQes: qes(changed.fields)};
      break;
    }
    case 'BOX-VOL': {
      const fs = Number(control.fields['Driver.Fs']);
      const vas = Number(control.fields['Driver.Vas']);
      const resonance = (volume: number) => fs * Math.sqrt(1 + vas / volume);
      near(before.box.sealed.resonance_hz.value, resonance(item.balanced), 0.03, 'control Fc Hz');
      near(after.box.sealed.resonance_hz.value, resonance(item.perturbed), 0.03, 'changed Fc Hz');
      assert.ok(responseDelta > 1);
      physics = {controlHz: before.box.sealed.resonance_hz.value, changedHz: after.box.sealed.resonance_hz.value};
      break;
    }
    case 'PORT-LEN':
    case 'PORT-DIA': {
      const cb = before.box.vented;
      const ca = after.box.vented;
      const get = (field: string) => Number(control.fields[field]);
      const c = before.envC_m_per_s.value!;
      const diameter = get('VentRear.dia1');
      const correction = get('VentRear.endcorrection');
      const volume = get('Box.Vr');
      const fb = get('Box.Fr');
      assert.equal(control.fields['SimulatorOptions.TLPorts'], '0');
      assert.equal(changed.fields['SimulatorOptions.TLPorts'], '0');
      const length = (d: number) => (Math.PI * d ** 2 / 4) / volume * (c / (2 * Math.PI * fb)) ** 2 - correction * d;
      near(cb.vent.length_m.value, length(diameter), 0.0001, 'control port length m');
      if (item.id === 'PORT-LEN') {
        near(ca.vent.length_m.value, cb.vent.length_m.value!, 1e-10, 'redundant length');
        near(responseDelta, 0, 1e-10, 'response unchanged');
        near(impedanceDelta, 0, 1e-10, 'impedance unchanged');
        near(delta(control.values.pv, changed.values.pv), 0, 1e-10, 'velocity unchanged');
        const impliedHz = c / (2 * Math.PI) * Math.sqrt((Math.PI * diameter ** 2 / 4)
          / (volume * (item.perturbed + correction * diameter)));
        assert.ok(impliedHz < fb);
        physics = {impliedHz, statedHz: fb, importedLengthM: ca.vent.length_m.value};
      } else {
        near(ca.vent.length_m.value, length(item.perturbed), 0.0001, 'changed port length m');
        assert.ok(ca.vent.length_m.value! > cb.vent.length_m.value!);
        const velocityDelta = delta(control.values.pv, changed.values.pv);
        assert.ok(velocityDelta > 0.1);
        const nearest = control.values.fs.reduce((best, frequency, index) =>
          Math.abs(frequency - fb) < Math.abs(control.values.fs[best] - fb) ? index : best, 0);
        const controlVelocity = control.values.pv[nearest];
        const changedVelocity = changed.values.pv[nearest];
        assert.ok(changedVelocity < controlVelocity);
        near(responseDelta, 0, 1e-10, 'lumped-port transfer unchanged');
        near(impedanceDelta, 0, 1e-10, 'lumped-port impedance unchanged');
        physics = {controlLengthM: cb.vent.length_m.value, changedLengthM: ca.vent.length_m.value, velocityDelta,
          nearTuning: {frequencyHz: control.values.fs[nearest], controlVelocity, changedVelocity}};
      }
      break;
    }
    case 'PR-MASS':
    case 'PR-FR': {
      const get = (field: string) => Number(control.fields[field]);
      const fs = get('PassiveRadiator.Fs');
      const vas = get('PassiveRadiator.Vas');
      const sd = get('PassiveRadiator.Sd');
      const c = before.envC_m_per_s.value!;
      const rho = before.envRoo_kg_per_m3.value!;
      const mass = rho * c ** 2 * sd ** 2 / (vas * (2 * Math.PI * fs) ** 2);
      const bare = fs * Math.sqrt(1 + vas / get('Box.Vr'));
      const pb = before.box.passiveRadiator;
      const pa = after.box.passiveRadiator;
      near(pb.systemTuning_hz.value, bare, 0.02, 'control PR tuning Hz');
      near(pb.addedMass_kg.value, 0, 1e-12, 'control PR mass kg');
      const prDelta = delta(control.values.prTfMag!, changed.values.prTfMag!);
      if (item.id === 'PR-MASS') {
        near(pa.systemTuning_hz.value, bare * Math.sqrt(mass / (mass + item.perturbed)), 0.02, 'added-mass tuning Hz');
        near(pa.addedMass_kg.value, item.perturbed, 1e-12, 'changed PR mass kg');
        assert.ok(prDelta > 1);
      } else {
        near(pa.systemTuning_hz.value, pb.systemTuning_hz.value!, 1e-10, 'redundant PR tuning');
        near(prDelta, 0, 1e-10, 'radiator response unchanged');
      }
      physics = {controlHz: pb.systemTuning_hz.value, changedHz: pa.systemTuning_hz.value, prDelta};
      break;
    }
    default:
      throw new Error('Unhandled case: ' + item.id);
  }
  return physics;
}

describe('paired acoustic fixtures: one saved input changed at a time', () => {
  it('has the six pairs', () => assert.equal(cases.length, 6));
  for (const item of cases) it(`${item.id}: ${item.intent}`, () => { checkPair(item); });
});
