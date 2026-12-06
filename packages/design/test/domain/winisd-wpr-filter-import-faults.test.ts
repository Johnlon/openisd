import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {WinIsdProjectConverter} from '../../domain/winIsdProjectConverter.js';

function load(count: string, params: string) {
  const text = '[ProjectInfo]\n[Driver]\nBrand=Test\nModel=Driver\n[Box]\nBType=0\nVr=0.02\n'
    + `[Filters]\nCount=${count}\nfilter0type=4\nfilter0params=${params}\n`;
  const {value, errors} = new WinIsdProjectConverter(createEngine()).winIsdProjectToOpenIsdProject(text);
  if (value === null) throw new Error(errors.map(error => error.message).join('; '));
  return {filters: value.filters.value, warnings: errors.filter(error => error.field === 'Filters')};
}

describe('WinISD .wpr filter import reports faults in the file', () => {
  it('a blank EQ centre frequency is warned about, not read as 0 Hz without a word', () => {
    const {filters, warnings} = load('1', '0;1;;2;6');
    expect(filters).toHaveLength(1);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings[0].message).toContain('malformed');
  });

  it('an ordinary EQ entry imports as stated with no warning', () => {
    const {filters, warnings} = load('1', '0;1;30;2;6');
    expect(filters).toHaveLength(1);
    expect(filters[0]).toMatchObject({type: 'peaking', fc: 30});
    expect(warnings).toEqual([]);
  });

  it('a fractional filter count adds no invented filter and the count is reported', () => {
    const {filters, warnings} = load('1.5', '0;1;30;2;6');
    expect(filters).toHaveLength(1);
    expect(filters[0]).toMatchObject({type: 'peaking', fc: 30});
    expect(warnings).toContainEqual(expect.objectContaining({
      level: 'warn', message: 'Count 1.5 is not a whole number — only the 1 complete filter entries were loaded',
    }));
  });
});
