import {describe, expect, it} from 'vitest';
import {simpleField} from '../../domain/cell.js';
import {AppContext} from '../../domain/driver/driverContext.js';
import {OpenISDDriver} from '../../domain/driver/openISDDriver.js';
import {OpenIsdDriverSpec} from '../../domain/driver/openIsdDriverSpec.js';
import type {DriverDeviceJson} from '../../domain/openisdSchema.js';
import {createEngine} from '../../engine/Engine.js';

const engine = createEngine();

/** A spec window straight over `record`, with no resolve run on it. */
function specOver(record: DriverDeviceJson): OpenIsdDriverSpec {
  let current = record;
  const slot = simpleField(() => current, next => { current = next; });
  return new OpenIsdDriverSpec(slot, 'woofer', engine.driver, engine.issues, AppContext.of(engine));
}

function blankRecord(): DriverDeviceJson {
  return OpenISDDriver.empty(engine).toOpenIsdDeviceJson();
}

describe('OpenIsdDriverSpec — reads of a record no resolve has touched', () => {
  it('a calculated wiring reads as calculated, by name', () => {
    const record = blankRecord();
    record.specs.woofer.VCCon = {state: 'C', value: 'parallel'};
    const spec = specOver(record);
    expect(spec.VCCon.value).toBe('parallel');
    expect(spec.VCCon.entered).toBe(false);
    expect(spec.VCCon.calculated).toBe(true);
  });

  it('an unstated coil count is taken as one coil in the terminal Re', () => {
    const record = blankRecord();
    delete record.specs.woofer.numVC;
    const spec = specOver(record);
    expect(spec.numVC.value).toBeNull();
    spec.Re_ohm.set(6);
    expect(spec.solverParams().Re_terminal_ohm.value).toBe(6);
  });
});

describe('OpenIsdDriverSpec.resolve — Re has no usual-range bounds', () => {
  it('puts no usual-range mark on the driver\'s Re, however large or small', () => {
    const driver = OpenISDDriver.empty(engine);
    for (const value of [0.01, 1_000_000]) {
      driver.specs.Re_ohm.set(value);
      expect(driver.specs.Re_ohm.dq.some(issue => issue.kind === 'out-of-range')).toBe(false);
    }
  });
});
