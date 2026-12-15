/**
 * What text a number field accepts, and what a paste becomes. Pure: no DOM. The UI hands over the
 * text in the box, the selection and what is being inserted; it gets back the text to put there or
 * a refusal.
 */

/** Text that is a number, or the start of one ("", "-", "1.", ".5"). "," is a decimal mark too. */
export const NUMBER_TEXT = /^-?\d*[.,]?\d*$/;
/** The first number in a pasted text: "12.5 Hz", "-3", "1,5", ".5", "7.", "2.857e-5". */
const NUMBER_IN_TEXT = /(-?(?:\d+[.,]?\d*|[.,]\d+))(?:[eE]([-+]?\d+))?/;
/** Beyond this power of ten no double is written, and its plain form would be hundreds of digits long: refused, not built. */
const MAX_PASTED_EXPONENT = 400;
/** What follows a number that is only part of one: another separator and digits ("1,234.56"), or
 *  digits after a space ("12 000"). Such a text can be read two ways. */
const MORE_OF_THE_NUMBER = /^(?:[.,]|[ \u00a0\u202f]+)\d/;

/** A text edit that is allowed: the whole text after it, and where the caret then sits. */
export type NumberEdit =
  | {readonly kind: 'accept'; readonly text: string; readonly caret: number}
  | {readonly kind: 'refuse'};

export interface NumberBox {
  readonly text: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
}

const REFUSED: NumberEdit = {kind: 'refuse'};

/** Typing `inserted` at the caret, or over the selection: allowed when what is left is a number or the start of one. */
export function typedEdit(box: NumberBox, inserted: string): NumberEdit {
  const text = box.text.slice(0, box.selectionStart) + inserted + box.text.slice(box.selectionEnd);
  if (!NUMBER_TEXT.test(text)) return REFUSED;
  return {kind: 'accept', text, caret: box.selectionStart + inserted.length};
}

/** `mantissa` ("-2.857", ".5", "7.") times ten to the `exponent`, written without an exponent. */
function plainDecimal(mantissa: string, exponent: number): string {
  const sign = mantissa.startsWith('-') ? '-' : '';
  const [whole = '', fraction = ''] = mantissa.slice(sign.length).split('.');
  const digits = whole + fraction;
  const point = whole.length + exponent;
  const shifted = point <= 0 ? `0.${'0'.repeat(-point)}${digits}`
    : point >= digits.length ? digits + '0'.repeat(point - digits.length)
    : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return sign + shifted.replace(/^0+(?=\d)/, '');
}

/** The number a pasted text carries ("12.5 Hz" gives "12.5", "1,5" gives "1.5", "2.857e-5" gives
 *  "0.00002857", a Unicode minus is a minus), or null when it has none or could be read two ways
 *  ("1,234.56", "12 000"): a paste never becomes a different number. */
export function numberInPaste(pasted: string): string | null {
  const text = pasted.replace(/\u2212/g, '-');
  const found = NUMBER_IN_TEXT.exec(text);
  if (found === null) return null;
  const [whole, mantissa = '', exponent] = found;
  if (MORE_OF_THE_NUMBER.test(text.slice(found.index + whole.length))) return null;
  const number = mantissa.replace(',', '.');
  if (exponent === undefined) return number;
  const power = Number(exponent);
  if (Math.abs(power) > MAX_PASTED_EXPONENT) return null;
  return Number.isFinite(Number(`${number}e${exponent}`)) ? plainDecimal(number, power) : null;
}

/** Pasting `pasted` at the caret, or over the selection: its number goes in; with no number, or a result that is no number, the paste is refused. */
export function pastedEdit(box: NumberBox, pasted: string): NumberEdit {
  const number = numberInPaste(pasted);
  if (number === null) return REFUSED;
  return typedEdit(box, number);
}
