/**
 * THE SIZE SEARCH VOCABULARY: the nominal driver sizes the library can be filtered by, and the
 * class a driver falls in: the one nearest the nominal size its maker prints, or, only where none
 * is printed, one worked out from Sd.
 *
 * A size class worked out from Sd is a SEARCH KEY and nothing else (search only). It is calculated, never stored in a driver record and never shown as a datasheet
 * value or as the maker's nominal size: every place that shows one says "from Sd" (`DriverSize.label`).
 *
 * Members are singletons: compare with `===`. `value` is the serialised form that crosses into the
 * reactive store and the index row; a member itself is never stored.
 */
import {formatFixed} from '../fields/format.js';


/** Printed nominal diameter (frame size) over the effective piston diameter `Dd = 2*sqrt(Sd/pi)`.
 *  Measured on the 275 bundled drivers that state both: median 0.8333 (an 8 inch driver has Dd 16.5 cm,
 *  a 10 inch 21 cm, a 15 inch 33.5 cm). With it the class matches the printed one for 237 of 275 (86%);
 *  every miss is one class off, among sizes of 5 inch and below where makers use many half-sizes. */
const DD_OVER_NOMINAL = 0.8333;
const CM_PER_INCH = 2.54;
const MM_PER_INCH = 25.4;

/** A unit the size filter and the driver list read in. Size classes are inch sizes; millimetres are their exact
 *  conversion. */
export class SizeUnit {
  private constructor(
    /** The serialised form. */
    readonly value: string,
    /** The heading over the size chips. */
    readonly heading: string,
    /** The unit's symbol after a figure. */
    readonly symbol: string,
    private readonly perInch: number,
  ) {}

  static readonly Inches      = new SizeUnit('in', 'Size (inches)', 'in', 1);
  static readonly Millimetres = new SizeUnit('mm', 'Size (mm)', 'mm', MM_PER_INCH);

  /** The unit a switch goes to. */
  get other(): SizeUnit { return this === SizeUnit.Inches ? SizeUnit.Millimetres : SizeUnit.Inches; }

  /** The only string to member boundary; null for a value no unit has. */
  static parse(raw: string): SizeUnit | null {
    return [SizeUnit.Inches, SizeUnit.Millimetres].find(u => u.value === raw) ?? null;
  }

  /** A length given in inches, written in this unit without the symbol, to at most two decimals. */
  figure(inches: number): string { return String(Number(formatFixed(inches * this.perInch, 2))); }

  toString(): string { return this.value; }
  toJSON(): string { return this.value; }
}

export class SizeClass {
  private constructor(readonly inches: number) {}

  static readonly In1   = new SizeClass(1);
  static readonly In1_5 = new SizeClass(1.5);
  static readonly In2   = new SizeClass(2);
  static readonly In2_5 = new SizeClass(2.5);
  static readonly In3   = new SizeClass(3);
  static readonly In3_5 = new SizeClass(3.5);
  static readonly In4   = new SizeClass(4);
  static readonly In5   = new SizeClass(5);
  static readonly In6_5 = new SizeClass(6.5);
  static readonly In8   = new SizeClass(8);
  static readonly In10  = new SizeClass(10);
  static readonly In12  = new SizeClass(12);
  static readonly In15  = new SizeClass(15);
  static readonly In18  = new SizeClass(18);
  static readonly In21  = new SizeClass(21);

  /** Every class, smallest first, found by reflection. LAST static in the class body — static fields
   *  initialise in source order, so a member declared below this line would be missed. */
  static readonly ALL: readonly SizeClass[] =
    Object.values(SizeClass).filter((v): v is SizeClass => v instanceof SizeClass).sort((a, b) => a.inches - b.inches);

  /** The serialised form, "6.5" or "8". */
  get value(): string { return String(this.inches); }
  /** The chip text, "6.5 in". */
  get label(): string { return `${this.value} in`; }

  /** The only string to member boundary; null for a value no class has. */
  static parse(raw: string): SizeClass | null {
    return SizeClass.ALL.find(c => c.value === raw) ?? null;
  }

  /** The class of a driver with this Sd (m2), or null when Sd is not a usable size. */
  static ofSd(Sd_m2: number | null): SizeClass | null {
    if (Sd_m2 === null || !(Sd_m2 > 0) || !Number.isFinite(Sd_m2)) return null;
    const Dd_cm = 2 * Math.sqrt(Sd_m2 / Math.PI) * 100;
    return SizeClass.nearest(Dd_cm / DD_OVER_NOMINAL / CM_PER_INCH);
  }

  /** The class nearest a printed nominal size (cm), or null when it is not a usable size. */
  static ofNominal(size_cm: number | null): SizeClass | null {
    if (size_cm === null || !(size_cm > 0) || !Number.isFinite(size_cm)) return null;
    return SizeClass.nearest(size_cm / CM_PER_INCH);
  }

  /** The class nearest `nominalIn` inches by ratio. */
  private static nearest(nominalIn: number): SizeClass {
    let best = SizeClass.ALL[0];
    for (const c of SizeClass.ALL) {
      if (Math.abs(Math.log(c.inches / nominalIn)) < Math.abs(Math.log(best.inches / nominalIn))) best = c;
    }
    return best;
  }

  /** Whether a driver with this class passes the chips: every driver when none is on. */
  static admits(selected: readonly string[], inches: number | null): boolean {
    return selected.length === 0 || (inches !== null && selected.includes(String(inches)));
  }

  /** The "Filters on" words for the chosen classes, smallest first, or null when none is chosen. */
  static filterLabel(selected: readonly string[], unit: SizeUnit): string | null {
    const chosen = SizeClass.ALL.filter(c => selected.includes(c.value));
    return chosen.length === 0 ? null : `Size ${chosen.map(c => unit.figure(c.inches)).join(' or ')} ${unit.symbol}`;
  }

  toString(): string { return this.value; }
  toJSON(): string { return this.value; }
}

/** One driver's size as the library searches and shows it: the maker's printed nominal size where there is one, and
 *  the class worked out from Sd. */
export class DriverSize {
  private constructor(
    /** The chip the driver answers to: from the printed size, else from Sd. */
    readonly sizeClass: SizeClass,
    private readonly printed_cm: number | null,
    private readonly fromSd: SizeClass | null,
  ) {}

  /** From the printed nominal size (cm) and the class worked out from Sd (inches); null when neither gives a size. */
  static of(printed_cm: number | null, fromSd_in: number | null): DriverSize | null {
    const printed = SizeClass.ofNominal(printed_cm);
    const fromSd = SizeClass.ALL.find(c => c.inches === fromSd_in) ?? null;
    const sizeClass = printed ?? fromSd;
    return sizeClass === null ? null : new DriverSize(sizeClass, printed === null ? null : printed_cm, fromSd);
  }

  /** How the size reads in the list: the printed size, then the class from Sd, each saying which it is. */
  label(unit: SizeUnit): string {
    const parts: string[] = [];
    if (this.printed_cm !== null) parts.push(`${unit.figure(this.printed_cm / CM_PER_INCH)} ${unit.symbol} (maker's size)`);
    if (this.fromSd !== null) parts.push(`≈ ${unit.figure(this.fromSd.inches)} ${unit.symbol} (from Sd)`);
    return parts.join(' · ');
  }

  /** What the list says the label is. */
  get title(): string {
    if (this.printed_cm === null) return 'The maker prints no nominal size. This class is worked out from Sd, for searching.';
    if (this.fromSd === null) return "The maker's printed nominal size.";
    return "The maker's printed nominal size, then the size class worked out from Sd. Searching uses the maker's size.";
  }
}
