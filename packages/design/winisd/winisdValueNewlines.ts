import {WINISD_NEWLINE_SENTINEL} from './winisdBytes.js';

/** Keep a multiline INI value on one physical line until the byte encoder writes it. */
export function encodeWinisdValueNewlines(value: string): string {
  return value.replace(/\r\n|\r|\n/g, WINISD_NEWLINE_SENTINEL);
}

/** Restore line breaks after the INI reader has separated the values. */
export function decodeWinisdValueNewlines(value: string): string {
  return value.replaceAll(WINISD_NEWLINE_SENTINEL, '\n');
}
