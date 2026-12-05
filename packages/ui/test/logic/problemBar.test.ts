import {describe, expect, it, vi} from 'vitest';
import type {DriverError} from '@openisd/design/engine';
import {chartRefusals, noteAreas, problemBarEntries, refusedChartRows, problemBarNote, problemBoxIds} from '../../src/logic/problemBar.js';
import {driverPrerequisiteMessage} from '../../src/logic/sweepIssueMessage.js';
import type {ProjectProblemAction} from '../../src/logic/projectProblemSummary.js';

const problem = (over: Partial<ProjectProblemAction>): ProjectProblemAction => ({severity: 'error', text: 'A is wrong.', go: () => {}, ...over});

describe('chartRefusals', () => {
  it('gives no refusal when no open chart carries an error', () => {
    const issues: DriverError[] = [{level: 'warn', field: 'nDrivers', message: 'Charts are calculated using 1.'}];
    expect(chartRefusals(['SPL'], issues, true, true, false)).toEqual([]);
  });

  it('names no chart for a reason that stops every open chart, and says it once', () => {
    const issues: DriverError[] = [{level: 'error', field: 'Vb_m3', message: 'Box volume is blank'}];
    const refusals = chartRefusals(['SPL', 'GD'], issues, false, false, false);
    expect(refusals).toHaveLength(1);
    expect(refusals[0]).toMatchObject({reason: 'Box volume is blank.', message: 'Box volume is blank', charts: [], place: 'Box'});
    expect(refusals[0]?.fix).toMatch(/^Fix: /);
  });

  it('names the chart a reason stops when the others are drawn', () => {
    const issues: DriverError[] = [{level: 'error', field: 'sweep:group delay', message: 'No usable values'}];
    expect(chartRefusals(['SPL', 'GD'], issues, true, true, false)).toEqual([
      {reason: 'No usable values.', message: 'No usable values', charts: ['GD'], place: null, field: 'sweep:group delay', fix: ''},
    ]);
  });

  it('gives missing driver figures with the fix for the skin, and sends the click to the Driver Editor', () => {
    const chartFix = {desktop: 'Enter Re in Driver > Edit.', phone: 'Enter Re in Driver tab > Edit.', summary: 'The missing driver figure is Re.'};
    const issues: DriverError[] = [{level: 'error', field: 'Re_terminal_ohm', message: 'Re is blank', chartFix}];
    expect(chartRefusals(['SPL'], issues, false, false, false)[0]).toMatchObject({reason: 'The missing driver figure is Re. Enter Re in Driver > Edit.', place: 'DriverEditor'});
    expect(chartRefusals(['SPL'], issues, false, false, true)[0]?.reason).toBe('The missing driver figure is Re. Enter Re in Driver tab > Edit.');
  });

  it('sends a box type the engine does not model to the Box tab', () => {
    const issues: DriverError[] = [{level: 'error', field: 'boxType', message: 'Not yet implemented — Bandpass 6th'}];
    expect(chartRefusals(['SPL'], issues, false, false, false)[0]).toMatchObject({reason: 'Not yet implemented — Bandpass 6th.', place: 'Box'});
  });

  it('refuses a maximum chart whose limit is unbounded when there are no maximum curves', () => {
    const issues: DriverError[] = [{level: 'warn', field: 'maxspl', message: 'maxspl is unbounded'}];
    expect(chartRefusals(['MaxSPL'], issues, true, false, false)).toHaveLength(1);
    expect(chartRefusals(['MaxSPL'], issues, true, true, false)).toEqual([]);
  });
});

describe('problemBarEntries', () => {
  it('lists errors only, in order, each with its box', () => {
    const entries = problemBarEntries([
      problem({text: 'Num. of drivers is 0.', boxId: 'og-ndrivers'}),
      problem({severity: 'caution', text: 'Outside the usual range.'}),
      problem({severity: 'note', text: 'Driver brand is not set.'}),
      problem({text: 'Series resistance is -2 Ω.'}),
    ], [], () => {});
    expect(entries.map(entry => [entry.text, entry.boxId])).toEqual([['Num. of drivers is 0.', 'og-ndrivers'], ['Series resistance is -2 Ω.', null]]);
    expect([...problemBoxIds(entries)]).toEqual(['og-ndrivers']);
  });

  it('puts what stops a chart first, as Can’t draw with the reason', () => {
    const place = vi.fn();
    const entries = problemBarEntries([problem({text: 'Series resistance is -2 Ω.'})],
      [{reason: 'Not yet implemented — Bandpass 6th.', message: 'Not yet implemented — Bandpass 6th', charts: [], place: 'Box', field: '', fix: ''}], place);
    expect(entries.map(entry => entry.text)).toEqual(['Can’t draw: Not yet implemented — Bandpass 6th.', 'Series resistance is -2 Ω.']);
    entries[0]!.go();
    expect(place).toHaveBeenCalledWith('Box');
  });

  it('says a refusal a project error already states once, with that error’s box and destination', () => {
    const go = vi.fn();
    const entries = problemBarEntries([problem({text: 'Box volume is blank - enter a value above 0.', boxId: 'og-box-volume', go})],
      [{reason: 'Box volume is blank - enter a value above 0.', message: 'Box volume is blank - enter a value above 0', charts: [], place: 'Box', field: '', fix: 'Fix: Box volume'}], () => {});
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({text: 'Can’t draw: Box volume is blank - enter a value above 0.', boxId: 'og-box-volume'});
    entries[0]!.go();
    expect(go).toHaveBeenCalledOnce();
  });

  it('takes a note that states what stops the chart as that refusal’s sentence and box', () => {
    const go = vi.fn();
    const entries = problemBarEntries([problem({severity: 'note', text: 'Vent length: vent length cannot be calculated yet (needs vent area).', boxId: 'og-vent-length', go})],
      [{reason: 'vent length cannot be calculated yet (needs vent area).', message: 'vent length cannot be calculated yet (needs vent area).', charts: [], place: 'Box', field: '', fix: 'Fix: Vent length'}], () => {});
    expect(entries).toEqual([{text: 'Can’t draw: Vent length: vent length cannot be calculated yet (needs vent area).', go, boxId: 'og-vent-length'}]);
  });

  it('sends a refusal no project error states to the target its shell finds for the field it names', () => {
    const place = vi.fn();
    const go = vi.fn();
    const refusal = {reason: 'Passive radiator Fs is 0 or less.', message: 'Passive radiator Fs is 0 or less.', charts: [], place: null, field: 'prMmd_kg', fix: ''};
    const entries = problemBarEntries([], [refusal], place, () => ({boxId: 'og-pr-fs', go}));
    expect(entries.map(entry => entry.boxId)).toEqual(['og-pr-fs']);
    entries[0]!.go();
    expect(go).toHaveBeenCalledOnce();
    expect(place).not.toHaveBeenCalled();
    expect([...problemBoxIds(entries)]).toEqual(['og-pr-fs']);
  });

  it('keeps the field a refusal names', () => {
    const issues: DriverError[] = [{level: 'error', field: 'prMmd_kg', message: 'Can’t draw: Passive radiator Fs is 0 or less.'}];
    expect(chartRefusals(['SPL'], issues, false, false, false)[0]?.field).toBe('prMmd_kg');
  });

  it('names the charts a refusal stops when it does not stop them all, and never doubles the opening words', () => {
    const entries = problemBarEntries([], [
      {reason: 'No usable values.', message: 'No usable values', charts: ['GD'], place: null, field: '', fix: ''},
      {reason: 'Can’t draw: Passive radiator Fs is 0 or less.', message: 'Can’t draw: Passive radiator Fs is 0 or less.', charts: [], place: 'Box', field: '', fix: ''},
    ], () => {});
    expect(entries.map(entry => entry.text)).toEqual(['Can’t draw Group delay: No usable values.', 'Can’t draw: Passive radiator Fs is 0 or less.']);
  });
});

describe('the field a refusal names', () => {
  it('follows the reason, with its tab on the phone, unless the reason already names it', () => {
    const issues: DriverError[] = [{level: 'error', field: 'length_m', message: 'This port can’t reach that tuning. The highest it can reach is 52 Hz.'}];
    const text = (onPhone: boolean) => problemBarEntries([], chartRefusals(['SPL'], issues, false, false, onPhone), () => {})[0]?.text;
    expect(text(false)).toBe('Can’t draw: This port can’t reach that tuning. The highest it can reach is 52 Hz. Fix: Vent length.');
    expect(text(true)).toBe('Can’t draw: This port can’t reach that tuning. The highest it can reach is 52 Hz. Fix: Vent length (Box tab).');
    const named: DriverError[] = [{level: 'error', field: 'length_m', message: 'Vent length is blank.'}];
    expect(problemBarEntries([], chartRefusals(['SPL'], named, false, false, true), () => {})[0]?.text).toBe('Can’t draw: Vent length is blank.');
  });
});

describe('problemBarNote', () => {
  it('gives a setting the charts work around, with its way to the setting', () => {
    const go = vi.fn();
    const note = problemBarNote([problem({severity: 'caution', kind: undefined, text: 'The plot window is out of range.', go})], ['SPL'], [], true, true);
    expect(note?.text).toBe('The plot window is out of range.');
    note?.go?.();
    expect(go).toHaveBeenCalledOnce();
  });

  it('gives a chart’s own caveat that no box carries', () => {
    const issues: DriverError[] = [{level: 'warn', field: 'sweep:SPL', message: 'Sweep has 2 non-finite SPL values; the chart has a gap.'}];
    expect(problemBarNote([], ['SPL'], issues, true, true)).toEqual({text: 'Sweep has 2 non-finite SPL values; the chart has a gap.', go: null});
  });

  it('leaves out a caveat a box already carries, and a note that has a box', () => {
    const issues: DriverError[] = [{level: 'warn', field: 'numeric-entry', message: 'The usual range is 1 to 5 L.'}];
    const boxed = problem({severity: 'caution', kind: 'numeric-entry', text: 'Box volume is 900 L. The usual range is 1 to 5 L.'});
    expect(problemBarNote([boxed], ['SPL'], issues, true, true)).toBeNull();
  });
});

describe('noteAreas', () => {
  it('gives the tabs holding a caution or a note, never one holding only errors', () => {
    expect([...noteAreas([
      problem({severity: 'note', area: 'driver'}), problem({severity: 'caution', area: 'signal'}), problem({severity: 'error', area: 'box'}),
    ])]).toEqual(['driver', 'signal']);
  });
});

describe('the quiet line for a chart with no limit', () => {
  it('is the plain sentence for the skin, never an internal name, and no red entry', () => {
    const issues: DriverError[] = [driverPrerequisiteMessage({output: 'maxspl', missing: ['Pe_W', 'Xmax_m']})];
    expect(problemBarNote([], ['MaxSPL'], issues, true, true)?.text)
      .toBe('Maximum SPL has no limit yet. Enter a power rating (Pe) or an excursion limit (Xmax) in Driver > Edit.');
    expect(problemBarNote([], ['MaxSPL'], issues, true, true, true)?.text).toContain('in Driver tab > Edit.');
    expect(problemBarEntries([], chartRefusals(['MaxSPL'], issues, true, true, false), () => {})).toEqual([]);
  });
});

describe('refusedChartRows', () => {
  it('lists one row per bar sentence, in the bar order, without its Can’t draw lead-in, and never a note', () => {
    const goDriver = vi.fn();
    const entries = problemBarEntries([
      problem({text: 'Num. of drivers is 0.', boxId: 'og-ndrivers'}),
      problem({severity: 'note', text: 'Driver brand is not set.'}),
      problem({severity: 'caution', text: 'Outside the usual range.'}),
      problem({text: 'Air pressure is 0 Pa.', boxId: 'og-air-pressure'}),
    ], [
      {reason: 'The missing driver figure is Re. Enter Re in Driver > Edit.', message: 'The missing driver figure is Re.', charts: [], place: 'DriverEditor', field: '', fix: ''},
      {reason: 'No usable values.', message: 'No usable values', charts: ['GD'], place: null, field: '', fix: ''},
    ], goDriver);
    const rows = refusedChartRows(entries);
    expect(entries.map(entry => entry.text)).toEqual([
      'Can’t draw: The missing driver figure is Re. Enter Re in Driver > Edit.', 'Can’t draw Group delay: No usable values.',
      'Num. of drivers is 0.', 'Air pressure is 0 Pa.']);
    expect(rows.map(row => row.text)).toEqual([
      'The missing driver figure is Re. Enter Re in Driver > Edit.', 'No usable values.', 'Num. of drivers is 0.', 'Air pressure is 0 Pa.']);
    expect(rows.map(row => row.entry)).toEqual(entries);
    expect(rows.some(row => /brand|usual range/.test(row.text))).toBe(false);
    rows[0]!.entry.go();
    expect(goDriver).toHaveBeenCalledWith('DriverEditor');
  });

  it('lists nothing for a project with no error', () => {
    expect(refusedChartRows(problemBarEntries([problem({severity: 'note'})], [], () => {}))).toEqual([]);
  });
});

it('lists the unknown excursion convention once as a note after chart errors', () => {
  const text = 'Driver Xmax convention is unknown.';
  const entries = problemBarEntries([
    problem({kind: 'excursion-convention', severity: 'note', text, boxId: 'de-in-Xmax_m'}),
    problem({text: 'Box volume is blank.'}),
  ], [], () => {});
  expect(entries.map(entry => [entry.text, entry.note])).toEqual([
    ['Box volume is blank.', undefined],
    [text, true],
  ]);
  expect(refusedChartRows(entries).map(row => row.text)).toEqual(['Box volume is blank.']);
  expect(problemBoxIds(entries).has('de-in-Xmax_m')).toBe(false);
});
