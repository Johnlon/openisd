/** `DriverEngine.solve` is a pure function of the entered values, their precisions and the air:
 *  a repeat of the same solve writes the same results without running the routes again. */
import {describe, expect, it, vi} from 'vitest';
import {DriverEngineImpl} from '../../engine/driver/DriverEngine.js';
import {ConsistencyCheck, DRIVER_RELATIONS, DRIVER_ROUTES, RouteGroup} from '../../engine/driver/routes/index.js';
import {OpenISDDriver} from '../../domain/driver/openISDDriver.js';
import {createEngine} from '../../engine/Engine.js';
import {REFERENCE_AIR} from '../fixtures/referenceAir.js';
import {FixedAir} from '../../engine/index.js';
import {driverParams, fakeSolverField} from './testSolver.js';

function engineWithCountedRoutes() {
  const routes = new RouteGroup(DRIVER_ROUTES);
  const run = vi.spyOn(routes, 'run');
  return {engine: new DriverEngineImpl(routes, new ConsistencyCheck(DRIVER_RELATIONS)), run};
}

const ENTERED = {Fs_hz: 45, Qes: 0.57, Qms: 3.56, Vas_m3: 0.00485, Re_ohm: 3.4, Sd_m2: 0.0094};

describe('DriverEngine.solve, repeated', () => {
  it('does not run the routes again for the same entered values, and writes the same results', () => {
    const {engine, run} = engineWithCountedRoutes();
    const first = driverParams(ENTERED);
    const firstIssues = engine.solve(first, REFERENCE_AIR);
    const ran = run.mock.calls.length;
    expect(ran).toBeGreaterThan(0);

    const second = driverParams(ENTERED);
    const secondIssues = engine.solve(second, REFERENCE_AIR);
    expect(run.mock.calls.length).toBe(ran);
    expect(secondIssues).toEqual(firstIssues);
    for (const key of ['Qts', 'Cms_m_per_N', 'Mms_kg', 'BL_Tm', 'EBP_hz', 'no'] as const) {
      expect(second[key].value).toBe(first[key].value);
      expect(second[key].precision).toBe(first[key].precision);
    }
  });

  it('solves again when an entered value, a precision or the air differs', () => {
    const {engine, run} = engineWithCountedRoutes();
    engine.solve(driverParams(ENTERED), REFERENCE_AIR);
    let ran = run.mock.calls.length;
    const again = (params: ReturnType<typeof driverParams>, air = REFERENCE_AIR) => {
      engine.solve(params, air);
      const more = run.mock.calls.length > ran;
      ran = run.mock.calls.length;
      return more;
    };
    expect(again(driverParams({...ENTERED, Fs_hz: 46}))).toBe(true);
    expect(again({...driverParams(ENTERED), Fs_hz: fakeSolverField(45, 0.25)})).toBe(true);
    expect(again(driverParams(ENTERED), new FixedAir({c: 350, rho: 1.1}))).toBe(true);
    const slower = driverParams({...ENTERED, Fs_hz: 46});
    expect(again(slower)).toBe(false);
    expect(slower.Qts.value).toBe(OpenISDDriverQts(46));
  });
});

/** Qts of the same driver at another Fs, through a fresh engine. */
function OpenISDDriverQts(Fs_hz: number): number | null {
  const d = OpenISDDriver.empty(createEngine());
  d.specs.Fs_hz.set(Fs_hz); d.specs.Qes.set(ENTERED.Qes); d.specs.Qms.set(ENTERED.Qms);
  return d.specs.Qts.value;
}
