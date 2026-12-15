import ComplexNumber from 'complex.js';
import type {Complex} from './types.js';

export const cx     = (re: number, im = 0): Complex => ({ re, im });
export const cAdd   = (a: Complex, b: Complex): Complex => ({ re: a.re + b.re, im: a.im + b.im });
export const cSub   = (a: Complex, b: Complex): Complex => ({ re: a.re - b.re, im: a.im - b.im });
export const cMul   = (a: Complex, b: Complex): Complex => ({ re: a.re*b.re - a.im*b.im, im: a.re*b.im + a.im*b.re });
// In this range every product of two nonzero components is normal and
// summing two products cannot overflow. Keep the chart fixtures' rounding.
const ordinary = (x: number): boolean =>
  x === 0 || (Math.abs(x) >= 1e-150 && Math.abs(x) <= 1e150);
export const cDiv = (a: Complex, b: Complex): Complex => {
  if ((ordinary(a.re) && ordinary(a.im) && ordinary(b.re) && ordinary(b.im)) ||
      (b.re === 0 && b.im === 0) || !Number.isFinite(a.re) || !Number.isFinite(a.im) ||
      !Number.isFinite(b.re) || !Number.isFinite(b.im)) {
    // Preserve the engine's IEEE arithmetic for singular and non-finite inputs.
    const d = b.re*b.re + b.im*b.im;
    return cx((a.re*b.re + a.im*b.im)/d, (a.im*b.re - a.re*b.im)/d);
  }
  // The library adds two scaled components. Leave room for that sum at the
  // top of the exponent range when the divisor is large enough to scale.
  const divisorSize = Math.max(Math.abs(b.re), Math.abs(b.im));
  const largest = Math.max(divisorSize, Math.abs(a.re), Math.abs(a.im));
  const k = divisorSize >= 1 && largest > Number.MAX_VALUE / 2 ? 0.5 : 1;
  const result = ComplexNumber(a.re*k, a.im*k).div(b.re*k, b.im*k);
  return cx(result.re, result.im);
};
export const cInv = (a: Complex): Complex => {
  if ((ordinary(a.re) && ordinary(a.im)) || !Number.isFinite(a.re) || !Number.isFinite(a.im)) {
    const d = a.re*a.re + a.im*a.im;
    return cx(a.re/d, -a.im/d);
  }
  return cDiv(cx(1), a);
};
export const cAbs   = (a: Complex): number => Math.hypot(a.re, a.im);
export const cArg   = (a: Complex): number => Math.atan2(a.im, a.re);
export const cScale = (a: Complex, k: number): Complex => ({ re: a.re*k, im: a.im*k });
const TANH_SAT = 40;
export const cTanh = (a: Complex): Complex => {
  if (Math.abs(2*a.re) > TANH_SAT) return cx(Math.sign(a.re));
  const x2 = 2*a.re;
  const y2 = 2*a.im;
  const denominator = Math.cosh(x2) + Math.cos(y2);
  if (denominator > Math.sqrt(Number.EPSILON)) {
    return cx(Math.sinh(x2)/denominator, Math.sin(y2)/denominator);
  }
  // This sum of squares avoids cancellation near an imaginary-axis pole.
  const sh = Math.sinh(a.re);
  const cy = Math.cos(a.im);
  const d = sh*sh + cy*cy;
  return cx(sh*Math.cosh(a.re)/d, Math.sin(a.im)*cy/d);
};
export const cPar   = (...zs: Complex[]): Complex => cInv(zs.reduce((s, z) => cAdd(s, cInv(z)), cx(0, 0)));
