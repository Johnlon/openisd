import {describe, expect, it} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import {radiatorFromSpec} from '../fixtures/recordBuilders.js';
import {ProjectBuilder} from '../../domain/openisdTransforms.js';
import {OpenISDPassiveRadiatorStandalone} from '../../domain/passiveRadiator/openISDPassiveRadiatorStandalone.js';
import {fixedAppContext, fixtureEngine, specSection, prSpecSection, driverFrom, driverJson} from '../fixtures/domainBuilders.js';

describe('the passive radiator a box holds', () => {
  const prJson = () => driverJson({
    brand: 'SB Acoustics', model: 'SB23PACS', section: 'passive-radiator',
    spec: prSpecSection({ Fs_hz: 1 / (2 * Math.PI * Math.sqrt(0.09 * 0.0009)), Sd_m2: 0.025, Cms_m_per_N: 0.0009, Mmd_kg: 0.09, Rms_Ns_per_m: 1.5, Xmax_m: 0.015 }),
  });
  const project = () => new ProjectBuilder(driverFrom({
    brand: 'Dayton', model: 'RS225', section: 'woofer',
    spec: specSection({ Fs_hz: 30, Qts: 0.4, Sd_m2: 0.02, Cms_m_per_N: 0.0005, Mmd_kg: 0.05, Rms_Ns_per_m: 2, Xmax_m: 0.008 }),
  }), createEngine()).sealed().volume_m3(0.03).build();

  it('holds a seeded dummy radiator from the start, and edits land', () => {
    const p = project();
    const r = p.box.passiveRadiator.radiator;

    expect(r.brand.value).toBe('Placeholder');
    expect(r.model.value).toBe('Dummy PR');
    expect(r.spec.Qms.value).toBe(5);
    r.brand.set('SB');
    expect(p.box.passiveRadiator.radiator.brand.value).toBe('SB');

    expect(r.spec.Fs_hz.value).toBeCloseTo(31.8309886, 6);
    r.spec.Fs_hz.set(12);
    expect(p.box.passiveRadiator.radiator.spec.Fs_hz.value).toBe(12);

    expect(r.dataSource('manufacturer_datasheet')).toBeNull();
  });

  it('replaces the radiator record when the edited radiator has no comment', () => {
    const box = project().box.passiveRadiator;
    box.radiator.comment.set('Original radiator note');
    box.count.set(2);
    box.addedMass_kg.set(0.05);
    const replacement = OpenISDPassiveRadiatorStandalone.empty(fixedAppContext('replacement'));
    replacement.model.set('Replacement radiator');
    expect(replacement.clonePassiveRadiator()).not.toHaveProperty('comment');

    box.holdEditedPR(replacement);

    expect(box.radiator.model.value).toBe('Replacement radiator');
    expect(box.radiator.comment.value).toBe(replacement.comment.value);
    expect(box.count.value).toBe(2);
    expect(box.addedMass_kg.value).toBe(0.05);
  });

  it('a box switched to passive radiator solves its blank radiator rather than skipping it', () => {
    const p = project();
    p.box.boxType.set('box-passive-radiator');
    // The switch gave the box a chart-ready radiator (`applyStartingValues`); blank it again,
    // since this test is about a radiator with nothing stated.
    p.box.passiveRadiator.radiator.spec.Sd_m2.clear();
    p.box.passiveRadiator.radiator.spec.Cms_m_per_N.clear();
    p.box.passiveRadiator.radiator.spec.Mms_kg.clear();
    p.box.passiveRadiator.volume_m3.set(0.03);
    p.box.passiveRadiator.addedMass_kg.set(0);

    expect(p.box.passiveRadiator.systemTuning_hz.value).toBe(null);
    expect(p.box.passiveRadiator.systemTuning_hz.dq.length).toBeGreaterThan(0);
  });

  it('clearing the entered tuning goal keeps the added mass at its value, entered; tuning calculated', () => {
    const p = project();
    p.box.boxType.set('box-passive-radiator');
    const pr = p.box.passiveRadiator;
    pr.tuning_goal_hz.set(25);
    expect(pr.tuning_goal_hz.entered).toBe(true);
    const mass = pr.addedMass_kg.value;
    expect(mass).not.toBe(null);

    pr.tuning_goal_hz.clear();

    expect(pr.addedMass_kg.entered).toBe(true);
    expect(pr.addedMass_kg.value).toBe(mass);
    expect(pr.tuning_goal_hz.entered).toBe(false);
    expect(pr.tuning_goal_hz.value).not.toBe(null);
  });

  it('clearing the entered added mass keeps the tuning at its value, entered; the mass is calculated', () => {
    const p = project();
    p.box.boxType.set('box-passive-radiator');
    const pr = p.box.passiveRadiator;
    pr.addedMass_kg.set(0.05);
    expect(pr.addedMass_kg.entered).toBe(true);
    const tuning = pr.tuning_goal_hz.value;
    expect(tuning).not.toBe(null);

    pr.addedMass_kg.clear();

    expect(pr.tuning_goal_hz.entered).toBe(true);
    expect(pr.tuning_goal_hz.value).toBe(tuning);
    expect(pr.addedMass_kg.entered).toBe(false);
    expect(pr.addedMass_kg.value).not.toBe(null);
  });

  it('brand/model metadata is never solver-derived — setCalculated()/setDq() are no-ops, as for a radiator T/S spec', () => {
    const p = project();
    const library = OpenISDPassiveRadiatorStandalone.fromConformingRecord(prJson());
    if (Array.isArray(library)) throw new Error(`fixture radiator is invalid: ${library.join(', ')}`);
    p.box.passiveRadiator.configurePR(library);

    expect(p.box.passiveRadiator.radiator.brand.value).toBe('SB Acoustics');
    expect(p.box.passiveRadiator.radiator.brand.entered).toBe(true);
    expect(p.box.passiveRadiator.radiator.brand.dq).toEqual([]);
    // A radiator's brand is a catalogue fact: no solver write exists on it.
    expect('setCalculated' in p.box.passiveRadiator.radiator.brand).toBe(false);
    expect('setDq' in p.box.passiveRadiator.radiator.brand).toBe(false);

    expect('clear' in p.box.passiveRadiator.radiator.brand).toBe(false);
    p.box.passiveRadiator.radiator.brand.set('');
    expect(p.box.passiveRadiator.radiator.brand.value).toBe('');
  });

  it('copies the chosen radiator IN, so later edits do not touch the library entry', () => {
    const p = project();
    const library = OpenISDPassiveRadiatorStandalone.fromConformingRecord(prJson());
    if (Array.isArray(library)) throw new Error(`fixture radiator is invalid: ${library.join(', ')}`);
    p.box.passiveRadiator.radiator.update(library);

    expect(p.box.passiveRadiator.radiator.brand.value).toBe('SB Acoustics');

    p.box.passiveRadiator.radiator.spec.Sd_m2.set(0.031);
    expect(p.box.passiveRadiator.radiator.spec.Sd_m2.value).toBe(0.031);
    expect(library.spec.Sd_m2.value).toBe(0.025);
  });

  it('a radiator T/S field takes a calculated value: setCalculated() stores it as calculated, not entered', () => {
    const p = project();
    const library = OpenISDPassiveRadiatorStandalone.fromConformingRecord(prJson());
    if (Array.isArray(library)) throw new Error(`fixture radiator is invalid: ${library.join(', ')}`);
    p.box.passiveRadiator.radiator.update(library);

    const Fs = p.box.passiveRadiator.radiator.spec.Fs_hz;
    Fs.clear();
    Fs.setCalculated(99);
    expect(Fs.value).toBe(99);
    expect(Fs.calculated).toBe(true);
    expect(Fs.entered).toBe(false);
  });

  it('detaches the box radiator into a standalone the library can hold, sharing no storage', () => {
    const p = new ProjectBuilder(driverFrom({
      brand: 'Dayton', model: 'RS225', section: 'woofer',
      spec: specSection({ Fs_hz: 30, Qts: 0.4, Sd_m2: 0.02, Cms_m_per_N: 0.0005, Mmd_kg: 0.05, Rms_Ns_per_m: 2, Xmax_m: 0.008 }),
    }), createEngine()).sealed().volume_m3(0.03).build();
    const chosen = OpenISDPassiveRadiatorStandalone.fromConformingRecord(prJson());
    if (Array.isArray(chosen)) throw new Error(`fixture radiator is invalid: ${chosen.join(', ')}`);
    p.box.passiveRadiator.configurePR(chosen);
    p.box.passiveRadiator.radiator.spec.Sd_m2.set(0.031);

    const saved = p.box.passiveRadiator.radiator.detach();

    expect(saved.brand.value).toBe('SB Acoustics');
    expect(saved.spec.Sd_m2.value).toBe(0.031);

    // Storage is not shared in either direction.
    p.box.passiveRadiator.radiator.spec.Sd_m2.set(0.099);
    expect(saved.spec.Sd_m2.value).toBe(0.031);
    saved.spec.Sd_m2.set(0.011);
    expect(p.box.passiveRadiator.radiator.spec.Sd_m2.value).toBe(0.099);
  });

  it('detaches an independent copy of the dummy radiator a box starts with', () => {
    const p = new ProjectBuilder(driverFrom({
      brand: 'Dayton', model: 'RS225', section: 'woofer',
      spec: specSection({ Fs_hz: 30, Qts: 0.4, Sd_m2: 0.02, Cms_m_per_N: 0.0005, Mmd_kg: 0.05, Rms_Ns_per_m: 2, Xmax_m: 0.008 }),
    }), createEngine()).sealed().volume_m3(0.03).build();

    const detached = p.box.passiveRadiator.radiator.detach();
    expect(detached.brand.value).toBe('Placeholder');
    expect(detached.model.value).toBe('Dummy PR');
    detached.model.set('Changed copy');
    expect(p.box.passiveRadiator.radiator.model.value).toBe('Dummy PR');
  });

  it('the blank radiator a box starts with has its own identity', () => {
    const p = new ProjectBuilder(driverFrom({
      brand: 'Dayton', model: 'RS225', section: 'woofer',
      spec: specSection({ Fs_hz: 30, Qts: 0.4, Sd_m2: 0.02, Cms_m_per_N: 0.0005, Mmd_kg: 0.05, Rms_Ns_per_m: 2, Xmax_m: 0.008 }),
    }), createEngine()).sealed().volume_m3(0.03).build();

    expect(p.box.passiveRadiator.radiator.uuid()).toMatch(/\S/);
  });

  it('reports a driver-shaped record as no radiator, instead of throwing, so a picker can show it', () => {
    const driverShaped = driverJson({
      brand: 'Dayton', model: 'RS225', section: 'woofer',
      spec: specSection({ Fs_hz: 30, Qts: 0.4, Sd_m2: 0.02, Cms_m_per_N: 0.0005, Mmd_kg: 0.05, Rms_Ns_per_m: 2, Xmax_m: 0.008 }),
    });

    const result = OpenISDPassiveRadiatorStandalone.fromConformingRecord(driverShaped);

    expect(Array.isArray(result)).toBe(true);
    expect(result).toContain('no passive-radiator section — this record is a driver, not a radiator');
  });

  it('a radiator states its record identity, the way a driver does — the bundled index and favourites key on it', () => {
    const blank = OpenISDPassiveRadiatorStandalone.empty();
    expect(blank.uuid()).toBe(blank.clonePassiveRadiator().uuid.value);
    expect(blank.uuid()).toMatch(/^[0-9a-f-]{36}$/);

    const p = project();
    p.box.passiveRadiator.configurePR(blank);
    expect(p.box.passiveRadiator.radiator.uuid()).toBe(blank.uuid());
  });

  it('a radiator answers its catalogue links by role, the way a driver does — null when the record carries none', () => {
    const blank = OpenISDPassiveRadiatorStandalone.empty();
    expect(blank.dataSource('manufacturer_datasheet')).toBeNull();
    expect(blank.dataSource('manufacturer_product_page')).toBeNull();
    expect(blank.dataSource('manufacturer_listing_page')).toBeNull();

    const json = blank.clonePassiveRadiator();
    json.data_sources = { value: { manufacturer_product_page: 'https://example.test/pr' } };
    const withLink = OpenISDPassiveRadiatorStandalone.wrap(json);
    expect(withLink.dataSource('manufacturer_product_page')).toBe('https://example.test/pr');
    expect(withLink.dataSource('manufacturer_datasheet')).toBeNull();
  });

  it('stamps added/providedBy the same way a blank driver does', () => {
    const appContext = fixedAppContext('id', '2026-03-04T00:00:00.000Z', 'johnl');
    const blank = OpenISDPassiveRadiatorStandalone.empty(appContext);

    expect(blank.added.value).toBe('20260304');
    expect(blank.providedBy.value).toBe('johnl');
  });

  it('makes a blank radiator an editor can fill in, and a box can adopt', () => {
    const blank = OpenISDPassiveRadiatorStandalone.empty();

    expect(blank.model.value).toBe('');
    expect(blank.spec.Fs_hz.value).toBe(null);

    const p = project();
    p.box.passiveRadiator.configurePR(blank);
    p.box.passiveRadiator.radiator.spec.Fs_hz.set(12);

    expect(p.box.passiveRadiator.radiator.spec.Fs_hz.value).toBe(12);
  });

  it('addedMassForTuning_kg answers not-available before a radiator is chosen — nothing to solve from', () => {
    const p = project();
    expect(p.box.passiveRadiator.addedMassForTuning_kg(15).value).toBe(null);
    expect(p.box.passiveRadiator.addedMassForTuning_kg(15).value).toBeNull();
  });

  it.each(['Sd_m2', 'Cms_m_per_N'] as const)('a radiator %s of 0 is kept with the warning and addedMassForTuning_kg is finite, from the reference figure', (field) => {
    const p = project();
    const library = OpenISDPassiveRadiatorStandalone.fromConformingRecord(prJson());
    if (Array.isArray(library)) throw new Error(`fixture radiator is invalid: ${library.join(', ')}`);
    p.box.passiveRadiator.radiator.update(library);
    p.box.boxType.set('box-passive-radiator');
    p.box.passiveRadiator.volume_m3.set(0.03);
    p.box.passiveRadiator.addedMass_kg.set(0);
    expect(p.box.passiveRadiator.addedMassForTuning_kg(15).value).not.toBeNull();
    p.box.passiveRadiator.radiator.spec[field].set(0);

    const answer = p.box.passiveRadiator.addedMassForTuning_kg(15);
    expect(p.box.passiveRadiator.radiator.spec[field].value).toBe(0);
    expect(p.box.passiveRadiator.radiator.spec[field].dq).toContainEqual(expect.objectContaining({kind: 'invalid-value', value: 0}));
    const mechanics = p.box.passiveRadiator.chartMechanics();
    if (field === 'Sd_m2') {
      // No other figure gives the area, and none is invented: nothing is calculated from it and the charts are refused.
      expect(answer.value === null || Number.isFinite(answer.value)).toBe(true);
      expect(mechanics.Sd_m2).toBeNull();
      expect(mechanics.warning).toBeNull();
      expect(mechanics.refusal).toBe("Can't draw: Passive radiator Sd is 0 or less. It must be greater than 0. Change it to a number above 0.");
    } else {
      expect(Number.isFinite(answer.value)).toBe(true);
      expect(mechanics.refusal).toBeNull();
      expect(mechanics.warning).toMatch(/^Passive radiator Cms is 0 mm\/N\. The dashed curve is for the radiator's other figures\. Change it to a number above 0\.$/);
    }
  });

  // Regression for bugs/archive/BUG_20261003*.md
  it('naturalTuning_hz is the radiator tuning with no added mass and follows a hand edit of Fs; addedMassForTuning_kg follows it too', () => {
    const p = project();
    p.box.passiveRadiator.configurePR(radiatorFromSpec(createEngine(), {Fs_hz: 30, Qms: 3.3, Vas_m3: 0.0048, Sd_m2: 0.0095}));
    p.box.boxType.set('box-passive-radiator');
    p.box.passiveRadiator.volume_m3.set(0.03);
    p.box.passiveRadiator.addedMass_kg.set(0);
    const spec = p.box.passiveRadiator.radiator.spec;
    // With no added mass, the tuning the box produces (systemTuning_hz) is the radiator's natural tuning.
    expect(p.box.passiveRadiator.naturalTuning_hz.value).toBeCloseTo(p.box.passiveRadiator.systemTuning_hz.value!, 9);
    const massBefore = p.box.passiveRadiator.addedMassForTuning_kg(15).value;
    const naturalBefore = p.box.passiveRadiator.naturalTuning_hz.value;
    spec.Fs_hz.set(20);
    expect(p.box.passiveRadiator.naturalTuning_hz.value).toBeCloseTo(p.box.passiveRadiator.systemTuning_hz.value!, 9);
    expect(p.box.passiveRadiator.naturalTuning_hz.value).not.toBe(naturalBefore);
    expect(p.box.passiveRadiator.addedMassForTuning_kg(15).value).not.toBe(massBefore);
  });

  it('answers the mass to ADD for a target tuning, not the total moving mass', () => {
    // BUG_20260908_addedMassForTuning_returns_total_mass_not_added_mass: the engine's
    // `prMassForFp` inverts `prTuning`, whose input is (Mmd + Madd) — so it returns the TOTAL.
    // What the user must put ON the cone is that total less the radiator's own moving mass.
    const p = project();
    const library = OpenISDPassiveRadiatorStandalone.fromConformingRecord(prJson());
    if (Array.isArray(library)) throw new Error(`fixture radiator is invalid: ${library.join(', ')}`);
    p.box.passiveRadiator.radiator.update(library);
    // The fixture project is sealed-built, so the PR box's own volume starts at 0 and every
    // passive-radiator calculation reports null until it is set. `systemTuning_hz` is an output
    // the project cascade only solves for the ACTIVE box type (S2-7d2).
    p.box.boxType.set('box-passive-radiator');
    p.box.passiveRadiator.volume_m3.set(0.03);
    p.box.passiveRadiator.addedMass_kg.set(0);

    const added = p.box.passiveRadiator.addedMassForTuning_kg(15);

    // Applying the answer must actually produce the target — the property that makes it the
    // right quantity, checked through the box's own forward calculation rather than a literal.
    p.box.passiveRadiator.addedMass_kg.set(added.value!);
    expect(p.box.passiveRadiator.systemTuning_hz.value).toBeCloseTo(15, 6);
  });

  it('reports impossible calculated mass for an unreachable tuning target and shows dq on the related fields', () => {
    // The highest tuning reachable is the one produced with NO added mass; above that the
    // arithmetic asks for negative mass, and mass cannot come off a cone carrying none.
    const p = project();
    const library = OpenISDPassiveRadiatorStandalone.fromConformingRecord(prJson());
    if (Array.isArray(library)) throw new Error(`fixture radiator is invalid: ${library.join(', ')}`);
    p.box.passiveRadiator.radiator.update(library);
    p.box.boxType.set('box-passive-radiator');
    p.box.passiveRadiator.volume_m3.set(0.03);
    p.box.passiveRadiator.addedMass_kg.set(0);

    const ceiling = p.box.passiveRadiator.systemTuning_hz.value!;

    expect(p.box.passiveRadiator.addedMassForTuning_kg(ceiling * 1.5).value).toBeLessThan(0);
    // At the ceiling itself the answer is zero added mass, not null — reachable, just barely.
    expect(p.box.passiveRadiator.addedMassForTuning_kg(ceiling).value).toBeCloseTo(0, 9);

    p.box.passiveRadiator.tuning_goal_hz.set(ceiling * 1.5);
    p.recalc();

    expect(p.box.passiveRadiator.addedMass_kg.value).toBeNull();
    expect(p.box.passiveRadiator.addedMass_kg.dq.some(issue => issue.kind === 'target-unreachable')).toBe(true);

    p.box.passiveRadiator.tuning_goal_hz.set(ceiling);
    p.recalc();

    expect(p.box.passiveRadiator.addedMass_kg.value).toBeCloseTo(0, 9);
    expect(p.box.passiveRadiator.addedMass_kg.dq.some(issue => issue.kind === 'target-unreachable')).toBe(false);
  });

  it('carries the dq on EVERY passive-radiator input and output when the target is unreachable', () => {
    // The unreachable-target DQ is not a property of the bad calculated mass alone — the user
    // sees the ⚠ on the target they typed AND on every derived output, so the field that is the
    // real problem (the entered tuning) and the fields that merely show its consequence all flag.
    const p = project();
    const library = OpenISDPassiveRadiatorStandalone.fromConformingRecord(prJson());
    if (Array.isArray(library)) throw new Error(`fixture radiator is invalid: ${library.join(', ')}`);
    p.box.passiveRadiator.radiator.update(library);
    p.box.boxType.set('box-passive-radiator');
    p.box.passiveRadiator.volume_m3.set(0.03);
    p.box.passiveRadiator.addedMass_kg.set(0);

    const ceiling = p.box.passiveRadiator.systemTuning_hz.value!;
    p.box.passiveRadiator.tuning_goal_hz.set(ceiling * 1.5);
    p.recalc();

    const DQ = [fixtureEngine.issues.targetUnreachable('addedMass_kg', ceiling)];
    expect(p.box.passiveRadiator.tuning_goal_hz.entered).toBe(true);                 // the input
    expect(p.box.passiveRadiator.tuning_goal_hz.dq).toEqual(DQ);
    expect(p.box.passiveRadiator.addedMass_kg.dq).toEqual(DQ);
    expect(p.box.passiveRadiator.systemTuning_hz.dq).toEqual(DQ);
    expect(p.box.passiveRadiator.resonanceWithAddedMass_hz.dq).toEqual(DQ);
  });

  it('reports no resonance-with-added-mass until a radiator is chosen', () => {
    expect(project().box.passiveRadiator.resonanceWithAddedMass_hz.value).toBeNull();
  });

  it('resonates at the radiator own Fs when no mass has been added', () => {
    const p = project();
    const library = OpenISDPassiveRadiatorStandalone.fromConformingRecord(prJson());
    if (Array.isArray(library)) throw new Error(`fixture radiator is invalid: ${library.join(', ')}`);
    p.box.passiveRadiator.radiator.update(library);
    p.box.boxType.set('box-passive-radiator');
    p.box.passiveRadiator.addedMass_kg.set(0);

    // Mms 0.09 kg on Cms 0.0009 m/N: 1/(2π·√(0.09·0.0009)) = 17.6838… Hz.
    expect(p.box.passiveRadiator.resonanceWithAddedMass_hz.value).toBeCloseTo(17.6838, 3);
  });

  it('falls as tuning mass goes onto the cone', () => {
    const p = project();
    const library = OpenISDPassiveRadiatorStandalone.fromConformingRecord(prJson());
    if (Array.isArray(library)) throw new Error(`fixture radiator is invalid: ${library.join(', ')}`);
    p.box.passiveRadiator.radiator.update(library);
    p.box.boxType.set('box-passive-radiator');
    p.box.passiveRadiator.addedMass_kg.set(0.111111);

    // (0.09 + 0.111111) kg on the same compliance: 1/(2π·√(0.201111·0.0009)) = 11.8298… Hz.
    expect(p.box.passiveRadiator.resonanceWithAddedMass_hz.value).toBeCloseTo(11.8299, 3);
  });

  it('leaves an unknown Qms blank on a radiator that keeps the placeholder brand but is not the dummy', () => {
    const p = project();
    p.box.boxType.set('box-passive-radiator');
    const r = p.box.passiveRadiator.radiator;
    r.model.set('Custom PR');
    r.spec.Qms.clear();
    p.box.applyStartingValues();
    expect(r.model.value).toBe('Custom PR');
    expect(r.spec.Qms.value).toBe(null);
  });

  it('leaves an unknown Qms blank on a radiator of another brand', () => {
    const p = project();
    p.box.boxType.set('box-passive-radiator');
    const r = p.box.passiveRadiator.radiator;
    r.brand.set('SB');
    r.spec.Qms.clear();
    p.box.applyStartingValues();
    expect(r.spec.Qms.value).toBe(null);
  });
});
