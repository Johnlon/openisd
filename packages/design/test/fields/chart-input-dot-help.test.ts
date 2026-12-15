import {describe, expect, it} from 'vitest';
import {ChartInputs, PhoneHelp, PhoneHelpRows} from '../../fields/index.js';

/** The help rows that explain the dot on the starting figures the charts use. */
const dotRows = [PhoneHelpRows.PR_DRIVING, ...PhoneHelp.EDITOR_OVERVIEW.rows.filter(row => / dots? /i.test(`${row.label} ${row.text} `))];

describe('the help for the dot on the figures the charts use', () => {
  it('names the colour the dot is drawn in', () => {
    expect(dotRows).toHaveLength(2);
    for (const row of dotRows) {
      expect(row.label).toBe(`${ChartInputs.DOT_COLOUR_NAME} dot`);
      expect(row.text.startsWith(`${ChartInputs.DOT_COLOUR_NAME} dots mark `)).toBe(true);
    }
  });

  it('the colour name is the one the dot is drawn in', () => {
    expect([ChartInputs.DOT_COLOUR_NAME, ChartInputs.DOT_COLOUR_RGB]).toEqual(['Violet', 'rgb(124, 58, 237)']);
  });
});
