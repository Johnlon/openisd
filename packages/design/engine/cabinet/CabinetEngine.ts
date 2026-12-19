/**
 * The cabinet area of the engine: the space inside a box, what the parts in it take up, and
 * whether they fit.
 */
export interface Dimensions {
  readonly width_m: number;
  readonly height_m: number;
  readonly depth_m: number;
}

export interface Duct {
  readonly shape: 'round' | 'slotted';
  /** Round duct, internal. */
  readonly diameter_m: number;
  /** Slotted duct, internal. */
  readonly width_m: number;
  readonly height_m: number;
  readonly count: number;
  readonly wallThickness_m: number;
  /** Share of the duct that sits inside the box. */
  readonly fractionInside: number;
}

/** `net` when a volume and port length satisfy the gross volume; otherwise why not. */
export type NetVolume =
  | {readonly kind: 'net'; readonly volume_m3: number}
  | {readonly kind: 'unresolved'}
  | {readonly kind: 'none'};

export interface CabinetEngine {
  internalDimensions(external: Dimensions, panelThickness_m: number): Dimensions;
  /** The internal volume, or `null` when a dimension is not positive. */
  capacity_m3(internal: Dimensions): number | null;
  /** Cross-section of all the ducts inside the box, walls included. */
  ductOuterArea_m2(duct: Duct): number;
  ductVolume_m3(area_m2: number, length_m: number): number;
  /** The sum of the stated volumes. */
  total_m3(volumes: readonly number[]): number;
  /** `count` identical amounts together. */
  allOf(each: number, count: number): number;
  /** The difference between a stated gross volume and what is inside it. */
  remaining_m3(gross_m3: number, taken_m3: number): number;
  /** Net volume of a tuned vented box whose duct must also fit in `available_m3`: with the port
   *  length K/V − E, solve V + area·length = available. `portLength_m` is the length for a volume. */
  tunedNetVolume(available_m3: number, ductArea_m2: number, portLength_m: (volume_m3: number) => number | null): NetVolume;
  /** True when `need` is above `available` by more than 1e-8. */
  exceeds(need: number, available: number): boolean;
  /** A part's depth plus the clearance behind it. */
  stack_m(depth_m: number, clearance_m: number): number;
  /** How many parts of the given outside size sit on a face without overlapping. */
  positions(face_width_m: number, face_height_m: number, part_width_m: number, part_height_m: number): number;
  /** The largest frame any of the six faces can take. */
  largestFace_m(external: Dimensions): number;
  /** The straight run a duct needs inside the box. */
  straightRun_m(length_m: number, fractionInside: number, clearance_m: number): number;
  /** A duct's outside size across one direction. */
  outerSize_m(inner_m: number, wallThickness_m: number): number;
}

export class CabinetEngineImpl implements CabinetEngine {
  internalDimensions(external: Dimensions, panelThickness_m: number): Dimensions {
    return {
      width_m: external.width_m - 2 * panelThickness_m,
      height_m: external.height_m - 2 * panelThickness_m,
      depth_m: external.depth_m - 2 * panelThickness_m,
    };
  }

  capacity_m3(internal: Dimensions): number | null {
    const {width_m, height_m, depth_m} = internal;
    return Math.min(width_m, height_m, depth_m) > 0 ? width_m * height_m * depth_m : null;
  }

  ductOuterArea_m2(duct: Duct): number {
    const thickness = duct.wallThickness_m;
    const diameter = duct.diameter_m + 2 * thickness;
    const area = duct.shape === 'slotted'
      ? (duct.width_m + 2 * thickness) * (duct.height_m + 2 * thickness)
      : Math.PI * diameter ** 2 / 4;
    return area * duct.count * duct.fractionInside;
  }

  ductVolume_m3(area_m2: number, length_m: number): number {
    return area_m2 * length_m;
  }

  total_m3(volumes: readonly number[]): number {
    return volumes.reduce((sum, volume) => sum + volume, 0);
  }

  allOf(each: number, count: number): number {
    return each * count;
  }

  remaining_m3(gross_m3: number, taken_m3: number): number {
    return gross_m3 - taken_m3;
  }

  tunedNetVolume(available: number, area: number, portLength_m: (volume_m3: number) => number | null): NetVolume {
    const fullLength = portLength_m(available);
    const halfLength = portLength_m(available / 2);
    if (fullLength === null || halfLength === null) return {kind: 'unresolved'};
    const K = (halfLength - fullLength) * available;
    const sum = available + area * (halfLength - 2 * fullLength);
    const root = Math.sqrt(sum ** 2 - 4 * area * K);
    const roots = [(sum + root) / 2, (sum - root) / 2];
    const net = roots.find(v => v > 0 && v <= available + 1e-10 && (portLength_m(v) ?? -1) > 0);
    return net === undefined ? {kind: 'none'} : {kind: 'net', volume_m3: net};
  }

  exceeds(need: number, available: number): boolean {
    return need > available + 1e-8;
  }

  stack_m(depth_m: number, clearance_m: number): number {
    return depth_m + clearance_m;
  }

  positions(face_width_m: number, face_height_m: number, part_width_m: number, part_height_m: number): number {
    return Math.floor(face_width_m / part_width_m) * Math.floor(face_height_m / part_height_m);
  }

  largestFace_m(e: Dimensions): number {
    return Math.max(Math.min(e.width_m, e.height_m), Math.min(e.width_m, e.depth_m), Math.min(e.height_m, e.depth_m));
  }

  straightRun_m(length_m: number, fractionInside: number, clearance_m: number): number {
    return length_m * fractionInside + clearance_m;
  }

  outerSize_m(inner_m: number, wallThickness_m: number): number {
    return inner_m + 2 * wallThickness_m;
  }
}
