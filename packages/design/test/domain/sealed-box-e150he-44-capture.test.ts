import {expect, it} from 'vitest';
import {loadBase, loadEditCapture, SEALED_FSC, SEALED_QTC, assertReadout} from '../fixtures/winisdEditCapture.js';

it('uses the Dayton E150HE-44 starting figures for sealed readouts and alignment', () => {
  const capture = loadEditCapture('e150he-44', 'sealed-vb');
  const project = loadBase(capture);
  const box = project.box.sealed;
  box.volume_m3.set(capture.typed);

  // WinISD's Box tab at 4.60 L shows 68.44 Hz and Qtc 0.637.
  assertReadout(capture, SEALED_FSC, box.resonance_hz.value, 'Fsc');
  assertReadout(capture, SEALED_QTC, box.q_tc.value, 'Qtc');
  expect(box.alignmentVolume(0.637, false)! * 1000).toBeCloseTo(4.60, 1);
  // WinISD's wizard capture for Qtc 0.800 (also used by winisd-sealed-picker.test.ts).
  expect(box.alignmentVolume(0.8, true)! * 1000).toBeCloseTo(2.445481, 5);

  // A change to project air does not change the driver's stated Fs and Vas fed to the sealed model.
  project.envC_m_per_s.set(343);
  project.envRoo_kg_per_m3.set(1.2);
  const losses = {Ql: box.losses.Ql.value, Qa: box.losses.Qa.value};
  expect(project.driver.chartSealedFeed(project.driveLoad, losses, project.air))
    .toMatchObject({Fs: 40, Vas: 0.007645536});
});
