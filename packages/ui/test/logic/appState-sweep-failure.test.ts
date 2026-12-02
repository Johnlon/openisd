/**
 * A sweep whose calculation throws leaves the charts empty with the reason shown, and the next
 * edit's sweep still runs: the charts are never left frozen on the last curves.
 */
import {describe, expect, it, vi} from 'vitest';
import {createEngine, type Engine} from '@openisd/design/engine';
import {createMemoryStorage} from '@openisd/persistence';
import {createAppState} from '../../src/logic/appState.js';
import {createPresentationState} from '../../src/logic/presentationState.js';
import {silentPerf} from '../fixtures/silentPerf.js';
import {appSettingsRepoOn} from '../fixtures/repoOn.js';

/** An engine whose sweep throws while `broken.on` is set. */
function breakableEngine(broken: {on: boolean}): Engine {
  const engine = createEngine();
  const simulation = new Proxy(engine.simulation, {
    get(target, property, receiver): unknown {
      if (property === 'sweep' && broken.on) return () => { throw new Error('engine fault probe-181818'); };
      return Reflect.get(target, property, receiver);
    },
  });
  return new Proxy(engine, {
    get(target, property, receiver): unknown {
      return property === 'simulation' ? simulation : Reflect.get(target, property, receiver);
    },
  });
}

function sized(appState: ReturnType<typeof createAppState>): void {
  const p = appState.newProject();
  const s = p.driver.specs;
  s.Fs_hz.set(37); s.Qts.set(0.378); s.Qes.set(0.40); s.Qms.set(7.0); s.Vas_m3.set(0.03);
  s.Sd_m2.set(0.0133); s.Re_ohm.set(5.6); s.Le_H.set(0.7e-3); s.Xmax_m.set(0.005); s.Pe_W.set(60); s.Znom_ohm.set(8);
  p.box.boxType.set('sealed');
  p.box.sealed.volume_m3.set(0.03);
}

describe('a sweep whose calculation throws', () => {
  it('shows no curves and says why, reports the fault, and the next edit draws curves again', async () => {
    const broken = {on: true};
    const faults: Error[] = [];
    const appState = createAppState({
      engine: breakableEngine(broken), appSettings: appSettingsRepoOn(createMemoryStorage()),
      presentation: createPresentationState(), perf: silentPerf(), reportFault: fault => { faults.push(fault); },
    });
    sized(appState);

    await vi.waitFor(() => expect(appState.allIssues.value.map(e => e.message))
      .toContain('The charts could not be calculated: engine fault probe-181818'), {timeout: 30_000});
    expect(appState.curvesData.value).toBeNull();
    expect(faults.map(f => f.message)).toEqual(['engine fault probe-181818']);

    broken.on = false;
    appState.requireFocusedProject().box.sealed.volume_m3.set(0.04);

    await vi.waitFor(() => expect(appState.curvesData.value).not.toBeNull(), {timeout: 30_000});
    expect(appState.allIssues.value.map(e => e.message)).not.toContain('The charts could not be calculated: engine fault probe-181818');
  });
});
