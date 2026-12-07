/**
 * The driver's own figures, as the Driver Editor's bar words them: a blank figure the charts need is asked for once, in
 * the box a person types into, and the figures that follow from it carry nothing; an impossible value says what it is.
 */
import {describe, expect, it} from 'vitest';
import {driverFigureErrors} from '../../domain/index.js';
import {createEngine} from '../../engine/Engine.js';
import {driverFromSpec} from '../fixtures/recordBuilders.js';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';

const engine = createEngine();
const FULL = {Fs_hz: 45, Qes: 0.57, Qms: 3.56, Vas_m3: 0.00485, Sd_m2: 0.0094, Re_ohm: 3.4};
const {Vas_m3: _vas, ...WITHOUT_VAS} = FULL;

describe('OpenISDDriver.chartFiguresToEnter', () => {
  it('asks for Vas alone when Vas is blank and Fs, Qes, Qms, Re and Sd are entered', () => {
    const driver = driverFromSpec(engine, WITHOUT_VAS);
    expect(driver.chartFiguresToEnter()).toEqual([{field: 'Vas_m3', text: 'Vas is blank. Enter Vas to draw the charts.'}]);
  });

  it('asks for nothing once Vas is entered', () => {
    expect(driverFromSpec(engine, FULL).chartFiguresToEnter()).toEqual([]);
  });

  it('asks for nothing when Cms is entered instead, since Vas is then calculated', () => {
    const driver = driverFromSpec(engine, {...WITHOUT_VAS, Cms_m_per_N: 0.0004});
    expect(driver.chartFiguresToEnter()).toEqual([]);
  });
});

describe('driverFigureErrors', () => {
  it('says nothing for a driver whose figures are all legal or blank', () => {
    expect(driverFigureErrors(driverFromSpec(engine, WITHOUT_VAS))).toEqual([]);
  });

  it('words a zero Mms as the app does: its value, the rule and the fix', () => {
    const errors = driverFigureErrors(driverFromSpec(engine, {...WITHOUT_VAS, Mms_kg: 0}));
    expect(errors).toHaveLength(1);
    expect(errors[0]?.field).toBe('Mms_kg');
    expect(errors[0]?.text).toMatch(/^Mms must be greater than 0$/);
  });

  it.each([0, -0.001])('states an Mmd of %s kg once, in words, with no engine limit line', mass => {
    const errors = driverFigureErrors(driverFromSpec(engine, {...WITHOUT_VAS, Mmd_kg: mass, Sd_m2: 0.0005}), 'editor')
      .filter(error => error.field === 'Mmd_kg');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.text).toMatch(/^Mmd must be greater than 0/);
  });

  it('states an Mmd of 1 kg once', () => {
    const errors = driverFigureErrors(driverFromSpec(engine, {...WITHOUT_VAS, Mmd_kg: 1, Sd_m2: 0.0005}), 'editor')
      .filter(error => error.field === 'Mmd_kg');
    expect(errors).toHaveLength(1);
    expect(errors[0]?.text).toBe('Mmd must be at most 100 g');
  });

  it('marks a value outside the usual range for drivers, in a figure the charts use or not, and no other problem', () => {
    const bl = driverFigureErrors(driverFromSpec(engine, {...FULL, BL_Tm: 0.05}), 'editor');
    expect(bl).toEqual([{field: 'BL_Tm', text: 'BL is 0.05 Tm, below the usual range for loudspeaker drivers (0.1–50 Tm).', outsideUsualRange: true}]);
    const sd = driverFigureErrors(driverFromSpec(engine, {...FULL, Sd_m2: 3}), 'editor');
    expect(sd).toEqual([{field: 'Sd_m2', text: 'Sd is 30000 cm², above the usual range for loudspeaker drivers (0.1–3000 cm²).', outsideUsualRange: true}]);
    const mms = driverFigureErrors(driverFromSpec(engine, {...WITHOUT_VAS, Mms_kg: 0}), 'editor');
    expect(mms.map(error => error.outsideUsualRange)).toEqual([false]);
  });
});

describe('Basket Diameter outside its entry limits (TASK-2219)', () => {
  const basketAboveMaximum = 'Basket Diameter is 2380 mm. Basket Diameter is above its maximum — enter a value between 10.00 and 1000.00 mm.';

  it('reports 2380 mm, above the 1000 mm hard maximum, as the entry error, not the normal-range caution', () => {
    const driver = driverFromSpec(engine, {...FULL, Basket_m: 2.38});
    expect(driverFigureErrors(driver)).toEqual([{field: 'Basket_m', text: basketAboveMaximum}]);
  });

  it('gives 2380 mm no normal-range caution on the box, since the entry error already covers it', () => {
    expect(engine.driver.basketRangeWarning(2.38)).toBeNull();
    expect(engine.driver.basketRangeWarning(0.005)).toBeNull();
  });

  it('keeps the normal-range caution, and no error, for 750 mm (inside the hard limits, outside the normal band)', () => {
    const driver = driverFromSpec(engine, {...FULL, Basket_m: 0.75});
    expect(driverFigureErrors(driver)).toEqual([]);
    expect(engine.driver.basketRangeWarning(0.75)?.text)
      .toBe('Basket diameter 750.00 mm is outside the normal range (10.00 to 610.00 mm).');
  });

  it('lists 2380 mm in the project problems as one red entry error with the same sentence', () => {
    const project = ProjectBuilder.empty(engine);
    project.driver.specs.Basket_m.set(2.38);
    const basket = project.problems().filter(p => p.destinations.some(d => d.area === 'driver' && d.field === 'Basket_m'));
    expect(basket.map(p => ({severity: p.severity, text: p.text}))).toEqual([{severity: 'error', text: basketAboveMaximum}]);
  });
});
