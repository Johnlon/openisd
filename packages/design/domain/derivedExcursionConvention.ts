/** Xmax direction worked out from a record's other printed figures, for a reading no source states a convention for.
 *  Two routes, either one enough:
 *  - voice coil and gap heights: Xmax lies in the one-way band (half the overhang, plus up to a third of the shorter
 *    height) and not in the peak-to-peak band, which is twice that;
 *  - displacement volume: a source printing that Xmax has its own Vd equal to Sd times Xmax.
 *  Only one-way is concluded; a peak-to-peak fit by the heights leaves the convention unknown. */

const HEIGHT_MARGIN_M = 0.0003;
const GAP_SHARE = 1 / 3;
const VOLUME_TOLERANCE = 0.05;

function isKeyedObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readingValue(section: object, field: string, role: string): number | undefined {
    const entry: unknown = Reflect.get(section, field);
    if (!isKeyedObject(entry) || !isKeyedObject(entry.readings)) return undefined;
    const reading: unknown = Reflect.get(entry.readings, role);
    if (!isKeyedObject(reading) || 'rejected' in reading) return undefined;
    return typeof reading.read_value === 'number' && reading.read_value > 0 ? reading.read_value : undefined;
}

/** The figure from the Xmax source, or from the record's first other source that prints it. */
function printedFigure(section: object, field: string, preferred: string): number | undefined {
    const entry: unknown = Reflect.get(section, field);
    if (!isKeyedObject(entry) || !isKeyedObject(entry.readings)) return undefined;
    for (const role of [preferred, ...Object.keys(entry.readings).sort()]) {
        const value = readingValue(section, field, role);
        if (value !== undefined) return value;
    }
    return undefined;
}

function heightsFit(section: object, role: string, xmax: number): 'one-way' | 'peak-to-peak' | undefined {
    const coil = printedFigure(section, 'Hc_m', role);
    const gap = printedFigure(section, 'Hg_m', role);
    if (coil === undefined || gap === undefined) return undefined;
    const half = Math.abs(coil - gap) / 2;
    const most = half + Math.min(coil, gap) * GAP_SHARE;
    const oneWay = xmax >= half - HEIGHT_MARGIN_M && xmax <= most + HEIGHT_MARGIN_M;
    const peakToPeak = xmax >= 2 * (half - HEIGHT_MARGIN_M) && xmax <= 2 * (most + HEIGHT_MARGIN_M);
    if (oneWay === peakToPeak) return undefined;
    return oneWay ? 'one-way' : 'peak-to-peak';
}

/** True when one source prints this Xmax beside its own Sd and Vd and the three agree. */
function volumeFits(section: object, xmax: number): boolean {
    const entry: unknown = Reflect.get(section, 'Xmax_m');
    if (!isKeyedObject(entry) || !isKeyedObject(entry.readings)) return false;
    return Object.keys(entry.readings).some(role => {
        const area = readingValue(section, 'Sd_m2', role);
        const volume = readingValue(section, 'Vd_m3', role);
        return readingValue(section, 'Xmax_m', role) === xmax && area !== undefined && volume !== undefined
            && Math.abs(volume / (area * xmax) - 1) <= VOLUME_TOLERANCE;
    });
}

export function derivedXmaxConvention(section: object, role: string, xmax: number): 'one-way' | undefined {
    const heights = heightsFit(section, role, xmax);
    if (heights === 'peak-to-peak') return undefined;
    return heights === 'one-way' || volumeFits(section, xmax) ? 'one-way' : undefined;
}
