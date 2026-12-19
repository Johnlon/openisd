/** `OpenISDProject.bulkUpdate`: writes inside it are stored at once; the project is solved once, when it ends. */
import {describe, expect, it, vi} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {OpenISDDriver} from '../../domain/driver/openISDDriver.js';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';

function w5(): OpenISDDriver {
  const d = OpenISDDriver.empty(createEngine());
  d.specs.Fs_hz.set(45);
  d.specs.Qes.set(0.57);
  d.specs.Qms.set(3.56);
  d.specs.Vas_m3.set(0.00485);
  d.specs.Re_ohm.set(3.4);
  d.specs.Sd_m2.set(0.0094);
  d.specs.Xmax_m.set(0.00925);
  return d;
}

function project(engine = createEngine(), driver = w5()) {
  return {engine, p: new ProjectBuilder(driver, engine).vented().volume_m3(0.02).build()};
}

describe('OpenISDProject.bulkUpdate', () => {
  it('solves the driver once for several writes', () => {
    const {engine, p} = project();
    const solve = vi.spyOn(engine.driver, 'solve');
    p.bulkUpdate(() => {
      p.box.vented.volume_m3.set(0.03);
      p.box.vented.tuning_goal_hz.set(33);
      p.Rs_ohm.set(0.5);
    });
    expect(solve).toHaveBeenCalledTimes(1);
  });

  it('ends in the same state as the same writes made one at a time', () => {
    const driver = w5();
    const a = project(createEngine(), driver).p;
    const b = project(createEngine(), driver).p;
    const writes = (p: typeof a) => {
      p.box.vented.volume_m3.set(0.03);
      p.box.vented.tuning_goal_hz.set(33);
      p.Rs_ohm.set(0.5);
    };
    writes(a);
    b.bulkUpdate(() => writes(b));
    // Each project has its own random ids (project, placeholder radiator) and time stamps; everything else is compared.
    const design = (p: typeof a) => {
      const {id, meta, ...rest} = JSON.parse(p.toOwprText().replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, 'id'));
      void id; void meta;
      return rest;
    };
    a.save(); b.save();
    expect(design(b)).toEqual(design(a));
    expect(b.box.vented.vent.length_m.value).toBe(a.box.vented.vent.length_m.value);
    expect(b.driver.specs.Qts.value).toBe(a.driver.specs.Qts.value);
  });

  it('shows an entered value at once inside the update, and solves when a nested update ends the outer one', () => {
    const {engine, p} = project();
    const solve = vi.spyOn(engine.driver, 'solve');
    p.bulkUpdate(() => {
      p.bulkUpdate(() => p.box.vented.volume_m3.set(0.03));
      expect(p.box.vented.volume_m3.value).toBe(0.03);
      expect(solve).not.toHaveBeenCalled();
    });
    expect(solve).toHaveBeenCalledTimes(1);
  });

  it('notifies a listener once', () => {
    const {p} = project();
    const heard = vi.fn();
    p.subscribe(heard);
    p.bulkUpdate(() => {
      p.box.vented.volume_m3.set(0.03);
      p.Rs_ohm.set(0.5);
    });
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
