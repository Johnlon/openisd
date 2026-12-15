/**
 * The store's sweep runs over the global plot range (`presentationState.sweepRange`) — the
 * same range `syncedP` hands the chart's X axis. Two readers of one fact: a 1 Hz plot start
 * that widened the axis but left the curves starting at 10 Hz (the charts were completely
 * blank below 10 Hz) was the store sweeping a fixed 10 Hz–20 kHz grid of its own.
 */
import {afterEach, beforeEach, describe, it, vi} from 'vitest';
import assert from 'node:assert/strict';
import {createAppStateFixture} from '../fixtures/appStateFixture.js';
import type {AppState} from '../../src/logic/appState.js';
import type {PresentationState} from '../../src/logic/presentationState.js';

let appState: AppState;
let presentationState: PresentationState;

beforeEach(() => {
  const fixture = createAppStateFixture();
  appState = fixture.appState;
  presentationState = fixture.presentation;
});

// Fake timers, so the sweep's settle run (`SweepScheduler`, 150 ms after the last edit) is stepped
// through, never slept through: no wall-clock wait, so no flake on a loaded machine.
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** Past the sweep's settle run, which brings the max curves and their issues up to date after a burst of edits. */
async function awaitSweepThrottle(): Promise<void> {
  await vi.advanceTimersByTimeAsync(200);
}

function aSimulatableSealedProject(): void {
  appState.newProject();
  const p = appState.requireFocusedProject();
  p.driver.specs.Fs_hz.set(45);
  p.driver.specs.Qts.set(0.49);
  p.driver.specs.Qes.set(0.57);
  p.driver.specs.Qms.set(3.56);
  p.driver.specs.Vas_m3.set(0.00485);
  p.driver.specs.Sd_m2.set(0.0094);
  p.driver.specs.Re_ohm.set(3.4);
  p.driver.specs.Le_H.set(0.34e-3);
  p.driver.specs.Xmax_m.set(0.00925);
  p.driver.specs.Pe_W.set(80);
  p.driver.specs.Znom_ohm.set(4);
  p.box.sealed.volume_m3.set(0.00448);
}

describe('the store sweeps the range the chart axis shows', () => {
  it('a 1 Hz plot start sweeps from 1 Hz, for the curves and the max curves alike', async () => {
    aSimulatableSealedProject();
    presentationState.sweepRange = {min: 1, max: 5000};
    await awaitSweepThrottle();

    assert.equal(appState.syncedP.value.fmin, 1);
    assert.equal(appState.syncedP.value.fmax, 5000);
    const sw = appState.curvesData.value;
    const mx = appState.maxData.value;
    assert.ok(sw && mx, 'a sized sealed box with a complete driver must produce curves');
    assert.ok(Math.abs(sw.fs[0] - 1) < 1e-9, `curves must start at the plot start, got ${sw.fs[0]} Hz`);
    assert.ok(Math.abs(sw.fs[sw.fs.length - 1] - 5000) < 1e-6, `curves must end at the plot end, got ${sw.fs[sw.fs.length - 1]} Hz`);
    assert.ok(Math.abs(mx.fs[0] - 1) < 1e-9, `max curves must start at the plot start, got ${mx.fs[0]} Hz`);
  });

  // Options, the X-axis drag and its reset change the range with no edit to the project.
  it('changing the range after the edits have settled sweeps the new range at once, without waiting for the next edit', async () => {
    aSimulatableSealedProject();
    await awaitSweepThrottle();
    assert.ok(Math.abs((appState.curvesData.value?.fs[0] ?? 0) - 10) < 1e-9, 'the curves start on the default range');

    presentationState.sweepRange = {min: 1, max: 5000};
    await awaitSweepThrottle();

    const sw = appState.curvesData.value;
    const mx = appState.maxData.value;
    assert.ok(sw && mx, 'a sized sealed box with a complete driver must produce curves');
    assert.ok(Math.abs(sw.fs[0] - 1) < 1e-9, `curves must start at the new plot start, got ${sw.fs[0]} Hz`);
    assert.ok(Math.abs(sw.fs[sw.fs.length - 1] - 5000) < 1e-6, `curves must end at the new plot end, got ${sw.fs[sw.fs.length - 1]} Hz`);
    assert.ok(Math.abs(mx.fs[0] - 1) < 1e-9, `max curves must start at the new plot start, got ${mx.fs[0]} Hz`);
  });

  it('the default global range sweeps WinISD\'s 10 Hz–20 kHz window', async () => {
    presentationState.sweepRange = {min: 10, max: 20000};
    aSimulatableSealedProject();
    await awaitSweepThrottle();

    const sw = appState.curvesData.value;
    assert.ok(sw, 'a sized sealed box with a complete driver must produce curves');
    assert.ok(Math.abs(sw.fs[0] - 10) < 1e-9, `got ${sw.fs[0]} Hz`);
    assert.ok(Math.abs(sw.fs[sw.fs.length - 1] - 20000) < 1e-6, `got ${sw.fs[sw.fs.length - 1]} Hz`);
  });
});

describe('switching to another project while edits are still settling', () => {
  // A step taken mid-burst skips the max curves and keeps the last ones, which were the other project's.
  it('shows the newly focused project\'s own max curves, never the ones worked out for the project just left', async () => {
    aSimulatableSealedProject();
    aSimulatableSealedProject();
    const [a, b] = appState.openProjects();
    assert.ok(a && b);
    b.box.sealed.volume_m3.set(0.02);
    b.driver.specs.Pe_W.set(20);
    appState.focusProject(0);
    await awaitSweepThrottle();
    const grid = {fmin: appState.syncedP.value.fmin, fmax: appState.syncedP.value.fmax};
    assert.deepEqual(appState.maxData.value, a.maxCurves(grid).values, 'the first project shows its own max curves');

    a.box.sealed.volume_m3.set(0.005);
    await vi.advanceTimersByTimeAsync(40);
    appState.focusProject(1);
    await vi.advanceTimersByTimeAsync(40);

    assert.deepEqual(appState.curvesData.value, b.sweep(grid).values, 'the curves are the newly focused project\'s');
    assert.deepEqual(appState.maxData.value, b.maxCurves(grid).values);
    assert.notDeepEqual(b.maxCurves(grid).values, a.maxCurves(grid).values, 'the two projects have different max curves');
  });
});
