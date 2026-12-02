import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import type {AllpassFilter, LinkwitzFilter, ParametricEqFilter, PassFilter, PeakHighpassFilter, RaisedCosineFilter, ShelfFilter, StaticGainFilter} from '../../engine/types.js';
const engine = createEngine();

describe('Engine.updatePassFilter', () => {
  const base: PassFilter =
    {type: 'lowpass', enabled: true, family: 'butterworth', order: 2, fc: 50, Q: 0.707};

  it('keeps a fractional order and says the charts cannot be drawn', () => {
    const entered = engine.filters.editPass(base, {order: 2.6});
    expect(entered.order).toBe(2.6);
    expect(engine.filters.issue(entered)?.text).toMatch(/^Can't plot: /);
  });

  it('keeps zero order and says the charts cannot be drawn', () => {
    const entered = engine.filters.editPass(base, {order: 0});
    expect(entered.order).toBe(0);
    expect(engine.filters.issue(entered)?.text).toMatch(/^Can't plot: /);
  });

  it('keeps an out-of-range fc and reports the working value', () => {
    const entered = engine.filters.editPass(base, {fc: 999999});
    expect(entered.fc).toBe(999999);
    expect(engine.filters.issue(entered)?.text).toContain('uses 20000');
  });

  it('keeps an order above WinISD\'s 10 (WinISD\'s cap is a calculation bug, not a design limit)', () => {
    expect(engine.filters.editPass(base, {order: 15}).order).toBe(15);
  });

  it('Linkwitz-Riley keeps the written order and says the charts cannot be drawn; switching family rounds the order', () => {
    const lr: PassFilter = {...base, family: 'linkwitzRiley', order: 4};
    const order3 = engine.filters.editPass(lr, {order: 3});
    expect(order3.order).toBe(3);
    expect(engine.filters.issue(order3)?.text).toMatch(/^Can't plot: /);
    const order5 = engine.filters.editPass(lr, {order: 5});
    expect(order5.order).toBe(5);
    expect(engine.filters.issue(order5)?.text).toMatch(/^Can't plot: /);
    const order1 = engine.filters.editPass(lr, {order: 1});
    expect(order1.order).toBe(1);
    expect(engine.filters.issue(order1)?.text).toMatch(/^Can't plot: /);
    const order25 = engine.filters.editPass(lr, {order: 25});
    expect(order25.order).toBe(25);
    expect(engine.filters.issue(order25)?.text).toMatch(/^Can't plot: /);
    expect(engine.filters.editPass({...base, order: 3}, {family: 'linkwitzRiley'}).order).toBe(4);
  });

  it('the Order box: even steps from 2 for Linkwitz-Riley, fixed for User SOS, 1..20 otherwise', () => {
    const lr = engine.filters.passOrderEntry({...base, family: 'linkwitzRiley', order: 4});
    expect({limits: lr.limits, spin: lr.spin, editable: lr.editable}).toEqual({limits: {min: 2, max: 20}, spin: {kind: 'integer', step: 2}, editable: true});
    const sos = engine.filters.passOrderEntry({...base, family: 'sos'});
    expect(sos.editable).toBe(false);
    expect(sos.title).toMatch(/second-order section/);
    const bw = engine.filters.passOrderEntry(base);
    expect({limits: bw.limits, spin: bw.spin, editable: bw.editable}).toEqual({limits: {min: 1, max: 20}, spin: {kind: 'integer', step: 1}, editable: true});
  });

  it('keeps an order above the ceiling and says the charts cannot be drawn', () => {
    const entered = engine.filters.editPass(base, {order: 25});
    expect(entered.order).toBe(25);
    expect(engine.filters.issue(entered)?.text).toMatch(/^Can't plot: /);
  });

  it('User SOS never reads its order, so an order outside 1..20 blocks nothing', () => {
    for (const order of [0, 25, 2.6]) {
      const sos: PassFilter = {...base, family: 'sos', order};
      expect(engine.filters.issue(sos), `order ${order}`).toBeNull();
      expect(engine.filters.orderIssues([sos]), `order ${order}`).toEqual([]);
    }
  });

  it('leaves every other field untouched and keeps the variant', () => {
    const next = engine.filters.editPass(base, {fc: 100});
    expect(next.type).toBe('lowpass');
    expect(next.family).toBe('butterworth');
    expect(next.order).toBe(2);
    expect(next.Q).toBe(0.707);
    expect(next.enabled).toBe(true);
  });

  it('preserves the highpass variant too', () => {
    const hp: PassFilter =
      {type: 'highpass', enabled: true, family: 'bessel', order: 4, fc: 20, Q: 0.5};
    expect(engine.filters.editPass(hp, {order: 2.6}).type).toBe('highpass');
  });
});

describe('Engine.updateAllpassFilter', () => {
  const base: AllpassFilter = {type: 'allpass', enabled: true, order: 1, t: 0.001, Q: 0.707};

  it('keeps a fractional order and says the charts cannot be drawn', () => {
    const entered = engine.filters.editAllpass(base, {order: 2.6});
    expect(entered.order).toBe(2.6);
    expect(engine.filters.issue(entered)?.text).toMatch(/^Can't plot: /);
  });

  it('keeps zero order and says the charts cannot be drawn', () => {
    const entered = engine.filters.editAllpass(base, {order: 0});
    expect(entered.order).toBe(0);
    expect(engine.filters.issue(entered)?.text).toMatch(/^Can't plot: /);
  });

  it('keeps an out-of-range Q and reports the working value', () => {
    const entered = engine.filters.editAllpass(base, {Q: 5000});
    expect(entered.Q).toBe(5000);
    expect(engine.filters.issue(entered)?.text).toContain('uses 100');
  });

  it('leaves t untouched and keeps the variant', () => {
    const next = engine.filters.editAllpass(base, {Q: 1});
    expect(next.type).toBe('allpass');
    expect(next.t).toBe(0.001);
  });
});

describe('Engine.updateLinkwitzFilter', () => {
  const base: LinkwitzFilter =
    {type: 'linkwitz', enabled: true, f0: 50, Q0: 0.7, fp: 20, Qp: 0.5};

  it('keeps an out-of-range f0 and reports the working value', () => {
    const entered = engine.filters.editLinkwitz(base, {f0: 999999});
    expect(entered.f0).toBe(999999);
    expect(engine.filters.issue(entered)?.text).toContain('uses 20000');
  });

  it('keeps an out-of-range Q0 and reports the working value', () => {
    const entered = engine.filters.editLinkwitz(base, {Q0: 0.0001});
    expect(entered.Q0).toBe(0.0001);
    expect(engine.filters.issue(entered)?.text).toContain('uses 0.1');
  });

  it('leaves fp/Qp untouched and keeps the variant', () => {
    const next = engine.filters.editLinkwitz(base, {f0: 60});
    expect(next.type).toBe('linkwitz');
    expect(next.fp).toBe(20);
    expect(next.Qp).toBe(0.5);
  });
});

describe('Engine.updateParametricEqFilter', () => {
  const base: ParametricEqFilter = {type: 'peaking', enabled: true, fc: 30, Q: 2, gain: 6};

  it('keeps an out-of-range gain and reports the working value', () => {
    const entered = engine.filters.editParametricEq(base, {gain: 999});
    expect(entered.gain).toBe(999);
    expect(engine.filters.issue(entered)?.text).toContain('uses 60');
  });

  it('leaves fc/Q untouched and keeps the variant', () => {
    const next = engine.filters.editParametricEq(base, {gain: 3});
    expect(next.type).toBe('peaking');
    expect(next.fc).toBe(30);
    expect(next.Q).toBe(2);
  });
});

describe('Engine.updatePeakHighpassFilter', () => {
  const base: PeakHighpassFilter = {type: 'peakHighpass', enabled: true, fpk: 20, gainPk: 6};

  it('keeps an out-of-range fpk and reports the working value', () => {
    const entered = engine.filters.editPeakHighpass(base, {fpk: -5});
    expect(entered.fpk).toBe(-5);
    expect(engine.filters.issue(entered)?.text).toContain('uses 1');
  });

  it('leaves gainPk untouched and keeps the variant', () => {
    const next = engine.filters.editPeakHighpass(base, {fpk: 30});
    expect(next.type).toBe('peakHighpass');
    expect(next.gainPk).toBe(6);
  });
});

describe('Engine.updateStaticGainFilter', () => {
  const base: StaticGainFilter = {type: 'staticGain', enabled: true, gain: 0};

  it('keeps an out-of-range gain and reports the working value', () => {
    const entered = engine.filters.editStaticGain(base, {gain: -999});
    expect(entered.gain).toBe(-999);
    expect(engine.filters.issue(entered)?.text).toContain('uses -60');
  });

  it('keeps the variant', () => {
    expect(engine.filters.editStaticGain(base, {gain: 3}).type).toBe('staticGain');
  });
});

describe('Engine.updateRaisedCosineFilter', () => {
  const base: RaisedCosineFilter =
    {type: 'raisedCosine', enabled: true, fc: 100, bwOct: 0.333, gain: 6};

  it('keeps an out-of-range bwOct and reports the working value', () => {
    const entered = engine.filters.editRaisedCosine(base, {bwOct: 50});
    expect(entered.bwOct).toBe(50);
    expect(engine.filters.issue(entered)?.text).toContain('uses 10');
  });

  it('leaves fc/gain untouched and keeps the variant', () => {
    const next = engine.filters.editRaisedCosine(base, {bwOct: 0.5});
    expect(next.type).toBe('raisedCosine');
    expect(next.fc).toBe(100);
    expect(next.gain).toBe(6);
  });
});

describe('Engine.updateShelfFilter', () => {
  const base: ShelfFilter = {type: 'lowshelf', enabled: true, fc: 150, Q: Math.SQRT1_2, gain: 6};

  it('keeps an out-of-range fc and reports the working value', () => {
    const entered = engine.filters.editShelf(base, {fc: 999999});
    expect(entered.fc).toBe(999999);
    expect(engine.filters.issue(entered)?.text).toContain('uses 20000');
  });

  it('keeps an out-of-range gain and reports the working value', () => {
    const entered = engine.filters.editShelf(base, {gain: -999});
    expect(entered.gain).toBe(-999);
    expect(engine.filters.issue(entered)?.text).toContain('uses -60');
  });

  it('leaves Q untouched and preserves each variant', () => {
    const next = engine.filters.editShelf(base, {fc: 200});
    expect(next.type).toBe('lowshelf');
    expect(next.Q).toBe(Math.SQRT1_2);

    const hs: ShelfFilter = {type: 'highshelf', enabled: true, fc: 2000, Q: Math.SQRT1_2, gain: 6};
    expect(engine.filters.editShelf(hs, {fc: 2500}).type).toBe('highshelf');
  });
});
