import {describe, it, expect} from 'vitest';
import {NUMBER_TEXT, numberInPaste, pastedEdit, typedEdit, type NumberBox, type NumberEdit} from '../../fields/numberText.js';

/** A box from marked text: `|` is the caret, `[..]` a selection. */
function box(marked: string): NumberBox {
  const s = marked.indexOf('[');
  if (s >= 0) {
    const e = marked.indexOf(']');
    return {text: marked.slice(0, s) + marked.slice(s + 1, e) + marked.slice(e + 1), selectionStart: s, selectionEnd: e - 1};
  }
  const c = marked.indexOf('|');
  return {text: marked.replace('|', ''), selectionStart: c, selectionEnd: c};
}
function result(e: NumberEdit): string | null {
  return e.kind === 'refuse' ? null : e.text.slice(0, e.caret) + '|' + e.text.slice(e.caret);
}

describe('NUMBER_TEXT', () => {
  it('takes numbers and the start of one', () => {
    for (const t of ['', '-', '.', ',', '1.', '.5', '-0,5', '12.5']) expect(NUMBER_TEXT.test(t)).toBe(true);
  });
  it('refuses anything else', () => {
    for (const t of ['a', '12a', '1.2.3', '--1', '1-', '1e5', ' 1', '12 Hz']) expect(NUMBER_TEXT.test(t)).toBe(false);
  });
});

describe('typedEdit', () => {
  it('lets digits, a point and a leading minus in', () => {
    expect(result(typedEdit(box('12|'), '3'))).toBe('123|');
    expect(result(typedEdit(box('12|'), '.'))).toBe('12.|');
    expect(result(typedEdit(box('|12'), '-'))).toBe('-|12');
  });
  it('refuses letters, at the end, the start and over a selection', () => {
    expect(result(typedEdit(box('12|'), 'a'))).toBeNull();
    expect(result(typedEdit(box('|12'), 'a'))).toBeNull();
    expect(result(typedEdit(box('[12]'), 'a'))).toBeNull();
  });
  it('refuses a second point or a minus in the middle', () => {
    expect(result(typedEdit(box('1.2|'), '.'))).toBeNull();
    expect(result(typedEdit(box('1|2'), '-'))).toBeNull();
  });
  it('a typed digit replaces the selection', () => {
    expect(result(typedEdit(box('[12]'), '7'))).toBe('7|');
  });
});

describe('numberInPaste', () => {
  it('takes the number out of the text', () => {
    expect(numberInPaste('12.5 Hz')).toBe('12.5');
    expect(numberInPaste('1,5')).toBe('1.5');
    expect(numberInPaste(' -3 dB')).toBe('-3');
    expect(numberInPaste('.5')).toBe('.5');
  });
  it('reads the exponent form as the plain decimal it states', () => {
    expect(numberInPaste('2.857e-5')).toBe('0.00002857');
    expect(numberInPaste('2.857E-5 W')).toBe('0.00002857');
    expect(numberInPaste('1e3')).toBe('1000');
    expect(numberInPaste('-1.5e+2')).toBe('-150');
    expect(numberInPaste('1,25e1')).toBe('12.5');
    expect(numberInPaste('0.5e1')).toBe('5');
    expect(numberInPaste('12 east')).toBe('12');
  });
  it('reads the Unicode minus as a minus', () => {
    expect(numberInPaste('\u22123.5')).toBe('-3.5');
    expect(numberInPaste('2e\u22123')).toBe('0.002');
  });
  it('is null for a number written with two separators or grouped by spaces: it could be read two ways', () => {
    for (const t of ['1,234.56', '1.234,56', '1,234,567', '12 000', '12\u00a0000', '12\u202f000.5', '1e999']) {
      expect(numberInPaste(t), t).toBeNull();
    }
  });
  it('is null when there is no number', () => {
    expect(numberInPaste('abc')).toBeNull();
    expect(numberInPaste('')).toBeNull();
    expect(numberInPaste('-')).toBeNull();
  });
});

describe('pastedEdit', () => {
  it('puts the number of "12.5 Hz" into an empty box', () => {
    expect(result(pastedEdit(box('|'), '12.5 Hz'))).toBe('12.5|');
  });
  it('replaces the selection', () => {
    expect(result(pastedEdit(box('[12]'), '1,5'))).toBe('1.5|');
  });
  it('refuses a paste with no number, and the box is left as it was', () => {
    expect(result(pastedEdit(box('12|'), 'abc'))).toBeNull();
  });
  it('refuses a paste that would leave something that is not a number', () => {
    expect(result(pastedEdit(box('12|'), '-3'))).toBeNull();
    expect(result(pastedEdit(box('1.2|'), '3.4'))).toBeNull();
  });
  it('refuses an ambiguous number, and the box is left as it was', () => {
    expect(result(pastedEdit(box('|'), '1,234.56'))).toBeNull();
    expect(result(pastedEdit(box('[7]'), '12 000'))).toBeNull();
  });
  it('puts a pasted exponent form and Unicode minus in as plain text the box accepts', () => {
    expect(result(pastedEdit(box('|'), '2.857e-5'))).toBe('0.00002857|');
    expect(result(pastedEdit(box('[1]'), '\u22123.5'))).toBe('-3.5|');
  });
  it('refuses a pasted exponent so large or small that its plain form cannot be written, without throwing', () => {
    expect(() => pastedEdit(box('|'), '1e-99999999999')).not.toThrow();
    expect(result(pastedEdit(box('|'), '1e-99999999999'))).toBeNull();
    expect(result(pastedEdit(box('|'), '1e-999999'))).toBeNull();
    expect(result(pastedEdit(box('|'), '1e999999'))).toBeNull();
  });
  it('adds at the caret in the middle', () => {
    expect(result(pastedEdit(box('1|3'), 'x 2 y'))).toBe('12|3');
  });
});
