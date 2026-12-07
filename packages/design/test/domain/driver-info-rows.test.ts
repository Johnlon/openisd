/**
 * The driver summary (library preview, Driver tab Info) lists every spec field a driver holds,
 * stated and calculated (the driver info screen had known params missing,
 * for example sensitivity on the SB Acoustics SB23NRXS45-4 8" Woofer).
 */
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import {OpenISDDriver} from '../../domain/driver/openISDDriver.js';
import {driverInfoRows} from '../../domain/driver/driverInfoRows.js';

const RECORD = join(__dirname, '..', '..', '..', 'ui', 'public', 'drivers', 'sb-acoustics', 'sb23nrxs45-4.json');

/** The spec keys of the record file's woofer section, read as plain JSON. */
function wooferKeys(): string[] {
  const parsed: unknown = JSON.parse(readFileSync(RECORD, 'utf8'));
  const specs: unknown = typeof parsed === 'object' && parsed !== null && 'specs' in parsed ? parsed.specs : null;
  const woofer: unknown = typeof specs === 'object' && specs !== null && 'woofer' in specs ? specs.woofer : null;
  if (typeof woofer !== 'object' || woofer === null) throw new Error('record has no woofer section');
  return Object.keys(woofer);
}

function sb23(): OpenISDDriver {
  const driver = OpenISDDriver.fromConformingRecord(JSON.parse(readFileSync(RECORD, 'utf8')), createEngine());
  if (Array.isArray(driver)) throw new Error(driver.join('; '));
  return driver;
}

describe('driverInfoRows', () => {
  it('lists every spec field the SB23NRXS45-4 record holds, one row each, and the Mmd calculated from its Mms', () => {
    const keys = driverInfoRows(sb23()).map(r => r.key);
    // The record also holds Xmax_convention, a peak-to-peak / one-way label of Xmax (not a number), so it has no row of its own.
    // The record states Mms, not Mmd: whether or not the file carries the Mmd worked out from it, the Info page lists
    // Mmd once, as calculated.
    expect([...keys].sort()).toEqual([...new Set([...wooferKeys().filter(k => k !== 'Xmax_convention'), 'Mmd_kg'])].sort());
    expect(driverInfoRows(sb23()).find(r => r.key === 'Mmd_kg')?.provenance).toBe('C');
  });

  it('shows the printed 92 dB (2.83 V / 1 m) as the stated USPL, and the 1 W SPL worked out from it as calculated', () => {
    // The datasheet prints 92 dB at 2.83 V / 1 m; the converter keeps it as the USPL as printed (see driverRecordConverter).
    const rows = driverInfoRows(sb23());
    const uspl = rows.find(r => r.key === 'USPL_dB');
    expect(uspl).toMatchObject({unit: 'dB', provenance: 'E'});
    expect(uspl?.value).toMatch(/^92(\.0+)?$/);
    expect(rows.find(r => r.key === 'SPL_dB')).toMatchObject({label: 'SPL', unit: 'dB', provenance: 'C'});
  });

  it('marks a calculated field as calculated', () => {
    expect(driverInfoRows(sb23()).find(r => r.key === 'SPL_dB')?.provenance).toBe('C');
  });

  it('keeps the Thiele/Small set first, in its existing order', () => {
    expect(driverInfoRows(sb23()).slice(0, 12).map(r => r.label))
      .toEqual(['Fs', 'Qts', 'Qes', 'Qms', 'Re', 'BL', 'Le', 'Vas', 'Sd', 'Xmax', 'Pe', 'Znom']);
  });

  it('formats in the display unit: Xmax 13.00 mm (the printed peak-to-peak figure, kept as printed), weight 2.74 kg', () => {
    const rows = driverInfoRows(sb23());
    expect(rows.find(r => r.key === 'Xmax_m')).toMatchObject({value: '13.00', unit: 'mm'});
    expect(rows.find(r => r.key === 'weight_kg')).toMatchObject({unit: 'kg'});
    expect(rows.find(r => r.key === 'weight_kg')?.value).toMatch(/^2\.74/);
  });
});
