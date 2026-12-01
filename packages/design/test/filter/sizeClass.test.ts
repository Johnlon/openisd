import {describe, expect, it} from 'vitest';
import {DriverSize, SizeClass, SizeUnit} from '@openisd/design/filter';

/** Drivers whose maker prints the nominal size, with the Sd the record states (m2). Measured on the
 *  bundled catalogue: the class worked out from Sd must be the class the maker printed. */
const PRINTED_AND_SD: readonly {name: string; printed: string; Sd_m2: number}[] = [
  {name: 'Beyma 6P200Fe', printed: '6.5', Sd_m2: 0.0135},
  {name: 'Dayton RSS210HO-8', printed: '8', Sd_m2: 0.0213206},
  {name: 'Dayton RS270P-8A', printed: '10', Sd_m2: 0.03464},
  {name: 'Dayton MX12-22', printed: '12', Sd_m2: 0.05147},
  {name: 'Beyma 15LEX1600Fe', printed: '15', Sd_m2: 0.088},
  {name: 'Dayton UMII18-22', printed: '18', Sd_m2: 0.1184},
];

describe('SizeClass.ofSd — a size class worked out from Sd, for search only', () => {
  it('gives the class the maker printed for drivers that print one', () => {
    for (const d of PRINTED_AND_SD) expect(SizeClass.ofSd(d.Sd_m2)?.value, d.name).toBe(d.printed);
  });

  it('is one class off at most for a 7 inch driver (Accuton AS168, Sd 0.0161): the nearest class, not a promise', () => {
    expect(SizeClass.ofSd(0.0161)?.value).toBe('6.5');
  });

  it('says nothing when Sd is not stated or not a size', () => {
    expect(SizeClass.ofSd(null)).toBeNull();
    expect(SizeClass.ofSd(0)).toBeNull();
    expect(SizeClass.ofSd(-0.01)).toBeNull();
    expect(SizeClass.ofSd(Number.NaN)).toBeNull();
  });

  it('snaps an out-of-range Sd to the nearest end class', () => {
    expect(SizeClass.ofSd(0.00001)?.value).toBe(SizeClass.ALL[0].value);
    expect(SizeClass.ofSd(2)?.value).toBe(SizeClass.ALL[SizeClass.ALL.length - 1].value);
  });
});

describe('SizeClass — the filter chips', () => {
  it('lists the classes smallest first, each with its value and label', () => {
    const inches = SizeClass.ALL.map(c => c.inches);
    expect(inches).toEqual([...inches].sort((a, b) => a - b));
    expect(SizeClass.ALL.map(c => c.value)).toContain('6.5');
    expect(SizeClass.parse('6.5')?.label).toBe('6.5 in');
    expect(SizeClass.parse('7')).toBeNull();
  });

  it('labels a derived size as derived, never as the maker\'s nominal size', () => {
    expect(DriverSize.of(null, 8)?.label(SizeUnit.Inches)).toBe('≈ 8 in (from Sd)');
    expect(DriverSize.of(null, 6.5)?.label(SizeUnit.Inches)).toBe('≈ 6.5 in (from Sd)');
    expect(DriverSize.of(null, null)).toBeNull();
  });

  it('admits every driver when no chip is on, and only the chosen classes when some are', () => {
    expect(SizeClass.admits([], 8)).toBe(true);
    expect(SizeClass.admits([], null)).toBe(true);
    expect(SizeClass.admits(['8'], 8)).toBe(true);
    expect(SizeClass.admits(['8', '10'], 10)).toBe(true);
    expect(SizeClass.admits(['8'], 10)).toBe(false);
    expect(SizeClass.admits(['8'], null)).toBe(false);
  });

  it('names the chosen classes for the "Filters on" line', () => {
    expect(SizeClass.filterLabel([], SizeUnit.Inches)).toBeNull();
    expect(SizeClass.filterLabel(['10', '8'], SizeUnit.Inches)).toBe('Size 8 or 10 in');
    expect(SizeClass.filterLabel(['10', '8'], SizeUnit.Millimetres)).toBe('Size 203.2 or 254 mm');
  });
});

describe('SizeUnit — the unit the size filter and the list read in', () => {
  it('heads the chip row with the unit, and each of the two units switches to the other', () => {
    expect(SizeUnit.Inches.heading).toBe('Size (inches)');
    expect(SizeUnit.Millimetres.heading).toBe('Size (mm)');
    expect(SizeUnit.Inches.other).toBe(SizeUnit.Millimetres);
    expect(SizeUnit.Millimetres.other).toBe(SizeUnit.Inches);
    expect(SizeUnit.parse(SizeUnit.Millimetres.value)).toBe(SizeUnit.Millimetres);
    expect(SizeUnit.parse('cm')).toBeNull();
  });

  it('writes every class in inches as it is, and in millimetres as the exact conversion', () => {
    expect(SizeClass.ALL.map(c => SizeUnit.Inches.figure(c.inches)))
      .toEqual(['1', '1.5', '2', '2.5', '3', '3.5', '4', '5', '6.5', '8', '10', '12', '15', '18', '21']);
    expect(SizeClass.ALL.map(c => SizeUnit.Millimetres.figure(c.inches)))
      .toEqual(['25.4', '38.1', '50.8', '63.5', '76.2', '88.9', '101.6', '127', '165.1', '203.2', '254', '304.8', '381', '457.2', '533.4']);
  });
});

describe('DriverSize — the maker\'s printed nominal size, and the class worked out from Sd', () => {
  it('searches a printed size by its nearest class and shows it beside the class from Sd, each saying which it is', () => {
    const size = DriverSize.of(20.32, 6.5);
    expect(size?.sizeClass.value).toBe('8');
    expect(size?.label(SizeUnit.Inches)).toBe('8 in (maker\'s size) · ≈ 6.5 in (from Sd)');
    expect(size?.label(SizeUnit.Millimetres)).toBe('203.2 mm (maker\'s size) · ≈ 165.1 mm (from Sd)');
  });

  it('shows both figures where they agree', () => {
    expect(DriverSize.of(20.32, 8)?.label(SizeUnit.Inches)).toBe('8 in (maker\'s size) · ≈ 8 in (from Sd)');
  });

  it('shows the printed size alone where Sd gives no class', () => {
    expect(DriverSize.of(13.335, null)?.label(SizeUnit.Inches)).toBe('5.25 in (maker\'s size)');
    expect(DriverSize.of(13.335, null)?.label(SizeUnit.Millimetres)).toBe('133.35 mm (maker\'s size)');
    expect(DriverSize.of(13.335, null)?.sizeClass.value).toBe('5');
  });

  it('writes a metric print in the chosen unit, to two decimals', () => {
    const size = DriverSize.of(17, null);
    expect(size?.label(SizeUnit.Inches)).toBe('6.69 in (maker\'s size)');
    expect(size?.label(SizeUnit.Millimetres)).toBe('170 mm (maker\'s size)');
    expect(size?.sizeClass.value).toBe('6.5');
  });

  it('falls back to the class from Sd, saying so, where no size is printed', () => {
    const size = DriverSize.of(null, 6.5);
    expect(size?.sizeClass.value).toBe('6.5');
    expect(size?.label(SizeUnit.Inches)).toBe('≈ 6.5 in (from Sd)');
    expect(size?.label(SizeUnit.Millimetres)).toBe('≈ 165.1 mm (from Sd)');
    expect(DriverSize.of(0, 8)?.label(SizeUnit.Inches)).toBe('≈ 8 in (from Sd)');
    expect(DriverSize.of(null, null)).toBeNull();
  });
});
