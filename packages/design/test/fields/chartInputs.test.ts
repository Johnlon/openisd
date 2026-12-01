/**
 * A label column leaves room for the red chart-input dot after an accented label, clear of the warning mark and box.
 */
import {describe, expect, it} from 'vitest';
import {ChartInputs, DesktopSizes, NumberField, PhoneRowColumns} from '../../fields/index.js';

describe('the red dot after an accented label', () => {
  it('is an 8 px dot 4 px after the text, with 2 px clear after it', () => {
    expect([ChartInputs.DOT_PX, ChartInputs.DOT_GAP_PX, ChartInputs.DOT_SPAN_PX]).toEqual([8, 4, 14]);
  });

  it('on the desktop, needs 12 px more than the warning slot, whose last 20 px a warning mark can take', () => {
    expect(ChartInputs.DESKTOP_DOT_ROOM_PX).toBe(12);
    expect(DesktopSizes.LABEL_SLOT_PX - ChartInputs.WARNING_MARK_PX + ChartInputs.DESKTOP_DOT_ROOM_PX).toBe(ChartInputs.DOT_SPAN_PX);
  });

  it('on the phone, needs only what the label margin and the column padding do not already leave', () => {
    expect(ChartInputs.phoneDotRoomPx(0)).toBe(ChartInputs.DOT_SPAN_PX - PhoneRowColumns.LABEL_PAD_PX);
    expect(ChartInputs.phoneDotRoomPx(22)).toBe(ChartInputs.DOT_SPAN_PX - 2 - PhoneRowColumns.LABEL_PAD_PX);
  });

  it('needs no room where the blank after the text already holds it', () => {
    expect(ChartInputs.dotRoomPx(40)).toBe(0);
  });
});

describe('the boxes marked follow the WinISD chart switch', () => {
  it('marks the circuit while the switch is unticked', () => {
    expect(ChartInputs.driver(false)).toEqual(ChartInputs.DRIVER);
    expect(ChartInputs.radiator(false)).toEqual(ChartInputs.RADIATOR);
  });
  it('marks Sd, Fs, Vas, Qms, Qes, Re and Le for a driver while it is ticked', () => {
    expect(ChartInputs.driver(true)).toEqual([NumberField.SD_M2, NumberField.FS_HZ, NumberField.VAS_M3, NumberField.QMS, NumberField.QES, NumberField.RE_OHM, NumberField.LE_H]);
  });
  it('marks Sd, Fs, Vas and Qms for a radiator while it is ticked', () => {
    expect(ChartInputs.radiator(true)).toEqual([NumberField.PR_SD_CM2, NumberField.PR_FS_HZ, NumberField.PR_VAS_L, NumberField.PR_QMS]);
  });
});
