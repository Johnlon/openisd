import {biquad} from './biquad.js';
import type {Complex, ShelfFilter} from '../types.js';
import type {FilterModel} from './FilterModel.js';
import {atOrAboveNyquist, bilinearSection, warped, type DigitalSection} from './digital.js';


/**
 * OpenISD-only low/high shelves (not a WinISD type) — one class for both, since they differ
 * only in which side of the biquad carries A = 10^(gainDb/40).
 *   Low:  H(s) = A · (s² + (√A/Q)·s + A) / (A·s² + (√A/Q)·s + 1)
 *   High: H(s) = A · (A·s² + (√A/Q)·s + 1) / (s² + (√A/Q)·s + A)
 */
export class ShelfFilterModel implements FilterModel {
  constructor(private readonly spec: ShelfFilter) {}

  response(f: number): Complex {
    const {fc, Q, gain} = this.spec;
    const w = 2 * Math.PI * f;
    const w0 = 2 * Math.PI * fc;
    const A = Math.pow(10, gain / 40);
    const sqA = Math.sqrt(A);
    return this.spec.type === 'lowshelf'
      ? biquad(w, A, A * sqA * w0 / Q, A * A * w0 * w0, A, sqA * w0 / Q, w0 * w0)
      : biquad(w, A * A, A * sqA * w0 / Q, A * w0 * w0, 1, sqA * w0 / Q, A * w0 * w0);
  }

  digitalSections(sampleRate_hz: number): readonly DigitalSection[] | null {
    const {type, fc, Q, gain} = this.spec;
    if (atOrAboveNyquist(fc, sampleRate_hz)) return null;
    const w = warped(fc, sampleRate_hz);
    const A = Math.pow(10, gain / 40);
    const ww = Math.sqrt(A) * w / Q;
    return type === 'lowshelf'
      ? [bilinearSection([A, A * ww, A * A * w ** 2], [A, ww, w ** 2])]
      : [bilinearSection([A * A, A * ww, A * w ** 2], [1, ww, A * w ** 2])];
  }

  caption(): string {
    const label = this.spec.type === 'lowshelf' ? 'Low shelf' : 'High shelf';
    const {fc, Q, gain} = this.spec;
    return `${label} (fc ${fc.toFixed(0)} Hz · Q ${Q.toFixed(2)} · ${gain.toFixed(1)} dB)`;
  }

  /** WinISD has no shelf filter type — nothing to write, and (unlike every WinISD type) no
   *  `.wpr` type number to parse from either. */
  wpr(): null {
    return null;
  }
}
