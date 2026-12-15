import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {z} from 'zod';
import {seriesFor} from '../../chart/index.js';
import type {FrequencyGrid} from '../../domain/box/frequencyGrid.js';
import type {ExcursionConventionEntryJson} from '../../domain/openisdSchema.js';
import {upgradeToCurrent} from '../../domain/schemaVersion.js';
import {OpenISDPassiveRadiatorStandalone} from '../../domain/passiveRadiator/openISDPassiveRadiatorStandalone.js';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import {driverFromSpec, radiatorFromSpec} from '../fixtures/recordBuilders.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {WinIsdProjectConverter} from '../../domain/winIsdProjectConverter.js';
import {driverInfoRows} from '../../domain/driver/driverInfoRows.js';
import {createEngine, DEFAULT_ENV_DEFAULTS, DEFAULT_VENTED_DESIGN_LIMITS, type ExcursionDefault} from '../../engine/index.js';
import {standardizedOneWayExcursion} from '../../engine/excursionConvention.js';

describe('standardised one-way excursion', () => {
  it('halves a printed peak-to-peak limit', () => {
    assert.equal(standardizedOneWayExcursion(0.015, {state: 'E', value: 'peak-to-peak'}).value, 0.0075);
  });
  it('keeps a printed one-way limit', () => {
    assert.equal(standardizedOneWayExcursion(0.0075, {state: 'E', value: 'one-way'}).value, 0.0075);
  });
  it('keeps legacy-origin values unchanged', () => {
    assert.equal(standardizedOneWayExcursion(0.00925, {state: 'L'}).value, 0.00925);
  });
  it('keeps unknown values as stated and identifies their box', () => {
    const result = standardizedOneWayExcursion(0.015, {state: 'N'}, 'Xmax');
    assert.equal(result.value, 0.015);
    assert.equal(result.problem, 'Xmax convention is unknown.');
  });
});

const engine = createEngine();
function engineWithExcursionDefault(defaultExcursionConvention: () => ExcursionDefault) {
  return createEngine({
    ventedLimits: () => DEFAULT_VENTED_DESIGN_LIMITS,
    envDefaults: () => DEFAULT_ENV_DEFAULTS,
    defaultExcursionConvention,
  });
}
const grid: Required<FrequencyGrid> = {fmin: 10, fmax: 2000, N: 200};
const savedProject = readFileSync(new URL('../fixtures/air-migration/saved-by-t375-sample_project_vented.owpr', import.meta.url), 'utf8');
const projectLayer = z.looseObject({
  driverEmbedding: z.looseObject({
    device: z.looseObject({specs: z.looseObject({woofer: z.record(z.string(), z.unknown())})}),
  }),
});
const projectFixture = z.looseObject({saved: projectLayer});

function loadProject(printed: number, convention?: ExcursionConventionEntryJson, projectEngine = engine) {
  const oldFile: unknown = JSON.parse(savedProject);
  const upgraded = upgradeToCurrent(oldFile);
  assert.ok('value' in upgraded);
  const file = projectFixture.parse(convention === undefined ? oldFile : upgraded.value);
  const woofer = file.saved.driverEmbedding.device.specs.woofer;
  woofer.Xmax_m = {state: 'E', value: printed};
  woofer.Xmax_convention = convention;
  delete woofer.Vd_m3;
  delete woofer.Pe_W;
  const project = OpenISDProject.fromOwprText(JSON.stringify(file), projectEngine);
  assert.ok(!Array.isArray(project), JSON.stringify(project));
  return project;
}

function excursionChart(project: OpenISDProject) {
  const sweep = project.sweep(grid).values;
  assert.ok(sweep);
  const chart = seriesFor(engine, 'Excursion', project.driver.specs.sweepDriverIn(project.air),
    project.box.boxType.value, grid, sweep, undefined);
  const line = chart.series.find(series => series.name === 'Xmax');
  assert.ok(line);
  return {...chart, line};
}

describe('Xmax in a loaded project', () => {
  it('draws the same 7.5 mm limit for 15 mm peak-to-peak and 7.5 mm one-way', () => {
    const peakToPeak = loadProject(0.015, {state: 'E', value: 'peak-to-peak'});
    const oneWay = loadProject(0.0075, {state: 'E', value: 'one-way'});
    assert.deepEqual([...new Set(excursionChart(peakToPeak).line.ys)], [7.5]);
    assert.deepEqual(excursionChart(peakToPeak), excursionChart(oneWay));
    assert.equal(peakToPeak.driver.specs.Xmax_m.value, 0.015);
  });

  it('uses the same excursion in the driver solve and both SPL limits', () => {
    const peakToPeak = loadProject(0.015, {state: 'C', value: 'peak-to-peak'});
    const oneWay = loadProject(0.0075, {state: 'E', value: 'one-way'});
    assert.equal(peakToPeak.driver.specs.Vd_m3.value, oneWay.driver.specs.Vd_m3.value);
    peakToPeak.powerDrive_W.set(1000);
    oneWay.powerDrive_W.set(1000);
    const a = peakToPeak.sweep(grid).values;
    const b = oneWay.sweep(grid).values;
    assert.ok(a && b && a.xlimited.some(Boolean));
    assert.deepEqual(a.splXlimCurve, b.splXlimCurve);
    const max = oneWay.maxCurves(grid).values;
    assert.ok(max);
    assert.deepEqual(peakToPeak.maxCurves(grid).values, max);
  });

  it('omits the convention when the override is cleared and follows Options after reload', () => {
    const appEngine = engineWithExcursionDefault(() => 'peak-to-peak');
    const project = loadProject(0.015, {state: 'E', value: 'one-way'}, appEngine);
    assert.equal(project.driver.specs.excursionLimit('Xmax').value, 0.015);
    project.driver.specs.setExcursionConvention('Xmax', null);
    project.save();

    const raw = projectFixture.parse(JSON.parse(project.toOwprText()));
    const woofer = raw.saved.driverEmbedding.device.specs.woofer;
    assert.ok(!Object.hasOwn(woofer, 'Xmax_convention'));
    const reopened = OpenISDProject.fromOwprText(project.toOwprText(), appEngine);
    assert.ok(!Array.isArray(reopened), JSON.stringify(reopened));
    assert.equal(reopened.driver.specs.Xmax_m.value, 0.015);
    assert.equal(reopened.driver.specs.excursionLimit('Xmax').value, 0.0075);
  });

  it('draws a migrated old file at its original one-way limit', () => {
    const legacy = loadProject(0.00925);
    const oneWay = loadProject(0.00925, {state: 'E', value: 'one-way'});
    const saved = projectFixture.parse(JSON.parse(legacy.toOwprText()));
    assert.deepEqual(saved.saved.driverEmbedding.device.specs.woofer.Xmax_convention, {state: 'L'});
    assert.deepEqual([...new Set(excursionChart(legacy).line.ys)], [9.25]);
    assert.deepEqual(excursionChart(legacy), excursionChart(oneWay));
    assert.ok(!legacy.problems().some(problem => problem.text.includes('Xmax convention')));
  });

  it('draws the stated value and reports the unknown Xmax convention once', () => {
    const project = loadProject(0.015, {state: 'N'});
    assert.deepEqual([...new Set(excursionChart(project).line.ys)], [15]);
    const notes = project.problems().filter(problem => problem.text.includes('Xmax convention'));
    assert.deepEqual(notes.map(({text, severity, destinations}) => ({text, severity, destinations})), [
      {text: 'Driver Xmax convention is unknown.', severity: 'note', destinations: [{area: 'driver', field: 'Xmax_m'}]},
    ]);
  });

  it('recomputes the project and its curves when the default changes without storing an override', () => {
    let fallback: ExcursionDefault = 'one-way';
    const appEngine = engineWithExcursionDefault(() => fallback);
    const project = loadProject(0.015, {state: 'N'}, appEngine);
    const oneWayVd = project.driver.specs.Vd_m3.value;
    assert.ok(oneWayVd !== null && oneWayVd > 0);
    assert.deepEqual([...new Set(excursionChart(project).line.ys)], [15]);
    assert.ok(!project.problems().some(problem => problem.text.includes('Xmax convention')));

    fallback = 'peak-to-peak';
    project.appSettingsChanged();
    const reference = loadProject(0.0075, {state: 'E', value: 'one-way'}, appEngine);
    const legacy = loadProject(0.0075, undefined, appEngine);
    assert.equal(project.driver.specs.Vd_m3.value, oneWayVd / 2);
    assert.equal(project.driver.specs.SPLmaxLF_dB.value, reference.driver.specs.SPLmaxLF_dB.value);
    assert.deepEqual(excursionChart(project), excursionChart(reference));
    assert.deepEqual(excursionChart(project), excursionChart(legacy));
    assert.deepEqual(project.maxCurves(grid).values, reference.maxCurves(grid).values);
    assert.deepEqual(driverInfoRows(project.driver, fallback).find(row => row.key === 'Xmax_m')?.excursion,
      {name: 'Xmax', type: 'Peak-to-peak', provenance: 'C', warning: 'Xmax uses the app default.', oneWay: '7.50'});
    assert.equal(project.driver.specs.Xmax_m.value, 0.015);
    assert.deepEqual(project.driver.specs.excursionConvention('Xmax'), {state: 'N'});

    fallback = 'not-stated';
    project.appSettingsChanged();
    assert.deepEqual([...new Set(excursionChart(project).line.ys)], [15]);
    assert.ok(project.problems().some(problem => problem.text === 'Driver Xmax convention is unknown.'));
  });

  it('keeps Xmax derived from the coil and gap at its full one-way value', () => {
    const appEngine = engineWithExcursionDefault(() => 'peak-to-peak');
    const driver = driverFromSpec(appEngine, {Hc_m: 0.012, Hg_m: 0.004, Sd_m2: 0.02});
    assert.equal(driver.specs.Xmax_m.calculated, true);
    assert.equal(driver.specs.excursionLimit('Xmax').value, 0.004);
    assert.equal(driver.specs.solverParams().Xmax_m.value, 0.004);
  });
});

it('upgrades both version 6 project layers with only the version and legacy markers changed', () => {
  const fixture = projectFixture.parse(JSON.parse(savedProject));
  const source = upgradeToCurrent({id: 'p1', ...fixture}, 6);
  assert.ok('value' in source);
  const version6 = projectFixture.parse(source.value);
  const old = {...version6, edited: structuredClone(version6.saved)};
  old.edited.driverEmbedding.device.specs.woofer.Xlim_m = {state: 'E', value: 0.019, precision: 0.001};
  const expected = {...structuredClone(old), schemaVersion: 7};
  expected.saved.driverEmbedding.device.specs.woofer.Xmax_convention = {state: 'L'};
  expected.edited.driverEmbedding.device.specs.woofer.Xmax_convention = {state: 'L'};
  expected.edited.driverEmbedding.device.specs.woofer.Xlim_convention = {state: 'L'};
  assert.deepEqual(upgradeToCurrent(old), {value: expected});
});

describe('the picked passive radiator limit', () => {
  it('uses the fallback for unstated radiator limits and keeps calculated starting travel one-way', () => {
    const appEngine = engineWithExcursionDefault(() => 'peak-to-peak');
    const radiator = radiatorFromSpec(appEngine, {Sd_m2: 0.01, Xmax_m: 0.016, Xlim_m: 0.02});
    radiator.spec.setExcursionConvention('Xmax', null);
    radiator.spec.setExcursionConvention('Xlim', null);
    assert.equal(radiator.spec.excursionLimit('Xmax', appEngine.pr).value, 0.008);
    assert.equal(radiator.spec.excursionLimit('Xlim', appEngine.pr).value, 0.01);
    assert.equal(radiator.spec.displacement(appEngine.pr), 0.01 * 0.008);
    radiator.spec.setStartingXmax(0.016);
    assert.equal(radiator.spec.displacement(appEngine.pr), 0.01 * 0.016);
  });

  it('copies the printed Xlim and uses its one-way value for displacement, the chart and advice', () => {
    const base = radiatorFromSpec(engine, {Fs_hz: 30, Qms: 3.33, Vas_m3: 0.00481, Sd_m2: 0.0095, Xlim_m: 0.016});
    const record = base.clonePassiveRadiator();
    const figures = record.specs['passive-radiator'];
    const radiator = OpenISDPassiveRadiatorStandalone.fromConformingRecord({
      ...record, specs: {'passive-radiator': {...figures, Xlim_convention: {state: 'E', value: 'peak-to-peak'}}},
    });
    assert.ok(!Array.isArray(radiator));
    const driver = driverFromSpec(engine, {Fs_hz: 45, Qes: 0.57, Qms: 3.56, Vas_m3: 0.00485,
      Re_ohm: 3.4, Sd_m2: 0.0094, Xmax_m: 0.0075});
    const project = new ProjectBuilder(driver, engine).passiveRadiator().volume_m3(0.01).radiator(radiator).build();
    project.powerDrive_W.set(10);
    const spec = project.box.passiveRadiator.radiator.spec;
    assert.equal(spec.Xmax_m.value, 0.016);
    assert.equal(spec.displacement(engine.pr), 0.0095 * 0.008);
    const sweep = project.sweep(grid).values;
    assert.ok(sweep);
    const plot = {...grid, prXmax: project.passiveRadiatorOneWayXmax_m ?? undefined};
    const chart = seriesFor(engine, 'PRExcursion', project.driver.specs.sweepDriverIn(project.air),
      project.box.boxType.value, plot, sweep, undefined);
    const line = chart.series.find(series => series.name === 'PR Xmax');
    assert.ok(line);
    assert.deepEqual([...new Set(line.ys)], [8]);
    const exported = new WinIsdProjectConverter(engine).openIsdProjectToWinIsdProject(project);
    assert.ok(exported.value, JSON.stringify(exported.errors));
    assert.equal(exported.value.number('PassiveRadiator', 'Xmax'), 0.008);
    const oneWay = OpenISDPassiveRadiatorStandalone.fromConformingRecord({
      ...record, specs: {'passive-radiator': {...figures, Xmax_m: {state: 'E', value: 0.008},
        Xmax_convention: {state: 'E', value: 'one-way'}}},
    });
    assert.ok(!Array.isArray(oneWay));
    const advice = project.passiveRadiatorExcursionAdvice();
    assert.ok(advice);
    project.box.passiveRadiator.configurePR(oneWay);
    assert.deepEqual(project.passiveRadiatorExcursionAdvice(), advice);
  });
});
