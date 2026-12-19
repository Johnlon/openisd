/**
 * The discrete-time form of a filter: second-order sections by the bilinear transform with the
 * corner frequency pre-warped, at a sample rate. One model class per filter type builds the analog
 * polynomials of its own sections; this file turns them into coefficients.
 *
 * Convention: y[n] = b0 x[n] + b1 x[n-1] + b2 x[n-2] - a1 y[n-1] - a2 y[n-2], with a0 = 1.
 */

/** One biquad section; a first-order section has b2 = a2 = 0. */
export interface DigitalSection {
  readonly b0: number;
  readonly b1: number;
  readonly b2: number;
  readonly a1: number;
  readonly a2: number;
}

/** Coefficients of s², s, 1 (descending powers of s). */
export type AnalogPolynomial = readonly [number, number, number];

/** Prewarped analog corner: tan(π f / fs). */
export function warped(f: number, sampleRate_hz: number): number {
  return Math.tan(Math.PI * f / sampleRate_hz);
}

/** The Nyquist frequency is this share of the sample rate. */
export const NYQUIST_SHARE = 0.5;

/** True when `f` is at or above Nyquist, where the bilinear transform has no section for it. */
export function atOrAboveNyquist(f: number, sampleRate_hz: number): boolean {
  return f >= sampleRate_hz * NYQUIST_SHARE;
}

/** Numerator over denominator, both in s with s = (1 - z^-1)/(1 + z^-1), normalised to a0 = 1. */
export function bilinearSection(numerator: AnalogPolynomial, denominator: AnalogPolynomial): DigitalSection {
  const convert = ([p2, p1, p0]: AnalogPolynomial) => [p2 + p1 + p0, 2 * (p0 - p2), p2 - p1 + p0] as const;
  const [a0, a1, a2] = convert(denominator);
  const [b0, b1, b2] = convert(numerator);
  return {b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0};
}

/** What a pass family is made of: second-order sections of these Qs, plus one first-order section
 *  when the order is odd; `copies` repeats the whole set (Linkwitz-Riley is a Butterworth squared). */
export interface PassPrototype {
  readonly secondOrderQs: readonly number[];
  readonly firstOrder: boolean;
  readonly copies: number;
}

/** The sections of a low-pass or high-pass with corner `fc` made from `prototype`. */
export function passSections(type: 'lowpass' | 'highpass', fc: number, sampleRate_hz: number, prototype: PassPrototype): readonly DigitalSection[] {
  const w = warped(fc, sampleRate_hz);
  const w2 = w ** 2;
  const low = type === 'lowpass';
  const sections: DigitalSection[] = prototype.secondOrderQs.map(Q =>
    bilinearSection(low ? [0, 0, w2] : [1, 0, 0], [1, w / Q, w2]));
  if (prototype.firstOrder) {
    const b0 = (low ? w : 1) / (1 + w);
    sections.push({b0, b1: low ? b0 : -b0, b2: 0, a1: (w - 1) / (w + 1), a2: 0});
  }
  return Array.from({length: prototype.copies}, () => sections).flat();
}
