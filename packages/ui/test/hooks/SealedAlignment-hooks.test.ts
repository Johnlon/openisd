import {describe, expect, it} from 'vitest';
import {computed, ref, shallowRef} from 'vue';
import {createEngine} from '@openisd/design/engine';
import {ProjectBuilder} from '@openisd/design';
import {SealedAlignmentEditor} from '../../src/hooks/SealedAlignment-hooks.js';
import {VentedAlignmentEditor} from '../../src/hooks/VentedAlignment-hooks.js';
import {recordingTelemetryUi} from '../fixtures/recordingTelemetryUi.js';

function completeProject() {
  const engine = createEngine();
  const project = ProjectBuilder.empty(engine);
  project.driver.specs.Fs_hz.set(40);
  project.driver.specs.Qts.set(0.38);
  project.driver.specs.Qes.set(0.45);
  project.driver.specs.Vas_m3.set(0.03);
  project.box.sealed.volume_m3.set(0.012);
  return {engine, project};
}

describe('SealedAlignmentEditor', () => {
  it('applies an impossible volume as entered and flags it in the project', () => {
    const {engine, project} = completeProject();
    const editor = new SealedAlignmentEditor(computed(() => project), ref(0), engine.sealed, engine.driver, recordingTelemetryUi().telemetryUi.featureUse);
    editor.openEditor();
    editor.volume_m3.value = 0;
    editor.accept();
    expect(project.box.sealed.volume_m3.value).toBe(0);
    expect(project.problems().some(problem => problem.destinations.some(d => d.field === 'volume'))).toBe(true);
  });

  it('keeps alignment edits in draft state until Accept', () => {
    const {engine, project} = completeProject();
    const projectRef = shallowRef(project);
    const editor = new SealedAlignmentEditor(computed(() => projectRef.value), ref(0), engine.sealed, engine.driver, recordingTelemetryUi().telemetryUi.featureUse);

    editor.openEditor();
    editor.selectQtc(0.707);
    expect(editor.volume_m3.value).toBeGreaterThan(0);
    expect(project.box.sealed.volume_m3.value).toBe(0.012);

    editor.cancel();
    expect(project.box.sealed.volume_m3.value).toBe(0.012);
  });

  it('accepts an edited volume and reports the closest WinISD option', () => {
    const {engine, project} = completeProject();
    const projectRef = shallowRef(project);
    const editor = new SealedAlignmentEditor(computed(() => projectRef.value), ref(0), engine.sealed, engine.driver, recordingTelemetryUi().telemetryUi.featureUse);

    editor.openEditor();
    editor.volume_m3.value = 0.012;
    expect(editor.selectedOption.value?.value).toBeCloseTo(0.707, 2);
    editor.accept();

    expect(project.box.sealed.volume_m3.value).toBeCloseTo(0.012, 9);
  });

  it('accepting a picked Qtc keeps the volume as the box\'s entered volume; Qtc is calculated and the volume stays when the driver changes', () => {
    const {engine, project} = completeProject();
    const projectRef = shallowRef(project);
    const editor = new SealedAlignmentEditor(computed(() => projectRef.value), ref(0), engine.sealed, engine.driver, recordingTelemetryUi().telemetryUi.featureUse);

    editor.openEditor();
    editor.selectQtc(0.707);
    editor.accept();

    const vb = editor.volume_m3.value ?? NaN;
    expect(project.box.sealed.volume_m3.entered).toBe(true);
    expect(project.box.sealed.volume_m3.value).toBeCloseTo(vb, 9);
    expect(project.box.sealed.q_tc.entered).toBe(false);
    const qtcBefore = project.box.sealed.q_tc.value;

    project.driver.specs.Qts.set(0.5);
    expect(project.box.sealed.volume_m3.value).toBeCloseTo(vb, 9);
    expect(project.box.sealed.q_tc.value).not.toBeCloseTo(qtcBefore ?? NaN, 3);
  });

  it('a volume typed after the pick is kept as the entered volume instead', () => {
    const {engine, project} = completeProject();
    const projectRef = shallowRef(project);
    const editor = new SealedAlignmentEditor(computed(() => projectRef.value), ref(0), engine.sealed, engine.driver, recordingTelemetryUi().telemetryUi.featureUse);

    editor.openEditor();
    editor.selectQtc(0.707);
    editor.volume_m3.value = 0.02;
    editor.accept();

    expect(project.box.sealed.volume_m3.entered).toBe(true);
    expect(project.box.sealed.volume_m3.value).toBe(0.02);
    expect(project.box.sealed.q_tc.entered).toBe(false);
  });

  it('uses the chart circuit for the picked Qtc when stated driver values disagree with it', () => {
    const {engine, project} = completeProject();
    project.driver.specs.Re_ohm.set(3.4);
    project.driver.specs.Sd_m2.set(0.0094);
    project.driver.specs.Mms_kg.set(0.033);
    project.driver.specs.Cms_m_per_N.set(0.0004);
    project.driver.specs.BL_Tm.set(7.17);
    expect(project.driver.chartResonanceFigures(project.air)?.Fs_hz).toBeCloseTo(40, 10);

    const editor = new SealedAlignmentEditor(computed(() => project), ref(0), engine.sealed, engine.driver,
      recordingTelemetryUi().telemetryUi.featureUse);
    editor.openEditor();
    editor.selectQtc(0.707);
    expect(editor.qtc.value).toBeCloseTo(0.707, 4);
    editor.accept();
    expect(project.box.sealed.q_tc.value).toBeCloseTo(0.707, 4);
  });
});

describe('alignment editors: usage counts', () => {
  it('counts the sealed and the vented alignment editor opened', () => {
    const {engine, project} = completeProject();
    const {telemetryUi, events} = recordingTelemetryUi();
    new SealedAlignmentEditor(computed(() => project), ref(0), engine.sealed, engine.driver, telemetryUi.featureUse).openEditor();
    expect(events).toEqual([{kind: 'feature', name: 'alignment'}]);

    const vented = recordingTelemetryUi();
    new VentedAlignmentEditor(computed(() => project), ref(0), engine.driver, vented.telemetryUi.featureUse).openEditor();
    expect(vented.events).toEqual([{kind: 'feature', name: 'alignment'}]);
  });
});
