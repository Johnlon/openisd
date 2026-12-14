/**
 * The driver geometry model estimates displacement, overall depth or magnet diameter
 * using a tapered cone and a cylindrical magnet. Magnet depth is a source input.
 * Lengths are in metres and displacement is in cubic metres.
 */
export interface DvolInputs {
  Dd: number;
  Vcd: number;
  Depth: number;
  MagDepth: number;
  Magnet: number;
}

/** `S = Dd² + Dd·Vcd + Vcd²` — the frustum cross-section term every direction shares. */
function crossSection(Dd: number, Vcd: number): number {
  return Dd * Dd + Dd * Vcd + Vcd * Vcd;
}

/** The relation's three directions, each unbounded: the algebra alone, `null` only where it has no
 *  answer (a zero denominator, a negative radicand). */
function rawDvol(i: {Dd: number; Vcd: number; Depth: number; MagDepth: number; Magnet: number}): number {
  const S = crossSection(i.Dd, i.Vcd);
  return (Math.PI / 4) * (S * (i.Depth - i.MagDepth) / 3 + i.Magnet * i.Magnet * i.MagDepth);
}
function rawDepth(i: {Dd: number; Vcd: number; DVol: number; MagDepth: number; Magnet: number}): number {
  const S = crossSection(i.Dd, i.Vcd);
  return (Math.PI * i.MagDepth * (S - 3 * i.Magnet * i.Magnet) + 12 * i.DVol) / (Math.PI * S);
}
function rawMagnet(i: {Dd: number; Vcd: number; DVol: number; Depth: number; MagDepth: number}): number | null {
  const S = crossSection(i.Dd, i.Vcd);
  const radicand = (12 * i.DVol - Math.PI * S * (i.Depth - i.MagDepth)) / (3 * Math.PI * i.MagDepth);
  return radicand > 0 ? Math.sqrt(radicand) : null;
}

const positive = (...xs: number[]): boolean => xs.every(x => Number.isFinite(x) && x > 0);

/** `DVol` from the other four. Guarded on every input being strictly positive and `Depth >
 *  MagDepth` (the cone's height must be positive): a magnet deeper than the whole driver is
 *  physically impossible. Returns `null` rather than a nonsensical value. */
export function dvolFromDims(i: Pick<DvolInputs, 'Dd' | 'Vcd' | 'Depth' | 'MagDepth' | 'Magnet'>): number | null {
  if (!positive(i.Dd, i.Vcd, i.Depth, i.MagDepth, i.Magnet) || !(i.Depth > i.MagDepth)) return null;
  return rawDvol(i);
}

/** `Depth` from `DVol` and the other three. Refused when the result does not clear the magnet
 *  (`Depth <= MagDepth`: no cone left). */
export function depthFromDims(i: {Dd: number; Vcd: number; DVol: number; MagDepth: number; Magnet: number}): number | null {
  if (!positive(i.Dd, i.Vcd, i.DVol, i.MagDepth, i.Magnet)) return null;
  const depth = rawDepth(i);
  return depth > i.MagDepth ? depth : null;
}

/** `Magnet` from `DVol` and the other three. Refused when the radicand is not positive. */
export function magnetFromDims(i: {Dd: number; Vcd: number; DVol: number; Depth: number; MagDepth: number}): number | null {
  if (!positive(i.Dd, i.Vcd, i.DVol, i.Depth, i.MagDepth)) return null;
  const magnet = rawMagnet(i);
  return magnet;
}

export type GeometryTarget = 'DVol' | 'Depth' | 'Magnet';

/** Millimetres as a short sentence figure: whole above 100 mm, three figures below. */
function mm(metres: number): string {
  const v = metres * 1000;
  return `${Math.abs(v) >= 100 ? Math.round(v) : Number(v.toPrecision(3))} mm`;
}

/**
 * Why `target` was not calculated, when every participant is stated and positive yet the relation's
 * answer contradicts the geometry (see the bounds above); `null` when it was calculated, or a
 * participant is missing. The sentence a user reads on the field.
 */
export function geometryRefusal(target: GeometryTarget, v: Partial<Record<'Dd' | 'Vcd' | 'DVol' | 'Depth' | 'Magnet', number>>): string | null {
  const {Dd, Vcd, DVol, Depth, MagDepth, Magnet} = v;
  const tail = `Check the other dimensions, or enter ${target} yourself.`;
  if (Dd === undefined || Vcd === undefined || !positive(Dd, Vcd)) return null;
  switch (target) {
    case 'DVol':
      if (Depth === undefined || MagDepth === undefined || Magnet === undefined || !positive(Depth, MagDepth, Magnet)) return null;
      return Depth > MagDepth ? null
        : `DVol was not calculated: MagDepth (${mm(MagDepth)}) is not less than Depth (${mm(Depth)}), so there is no cone left. ${tail}`;
    case 'Depth': {
      if (DVol === undefined || MagDepth === undefined || Magnet === undefined || !positive(DVol, MagDepth, Magnet)) return null;
      const r = rawDepth({Dd, Vcd, DVol, MagDepth, Magnet});
      return r > MagDepth ? null
        : `Depth was not calculated: the other dimensions give ${mm(r)}, which is not deeper than the magnet (MagDepth ${mm(MagDepth)}). ${tail}`;
    }
    case 'Magnet': {
      if (DVol === undefined || Depth === undefined || MagDepth === undefined || !positive(DVol, Depth, MagDepth)) return null;
      const r = rawMagnet({Dd, Vcd, DVol, Depth, MagDepth});
      if (r === null) return `Magnet was not calculated: DVol is too small for a cone ${mm(Depth - MagDepth)} tall, so no magnet diameter fits. ${tail}`;
      return null;
    }
  }
}
