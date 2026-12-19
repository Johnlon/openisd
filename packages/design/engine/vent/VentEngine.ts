/**
 * The vent area of the engine: a port's length for a target tuning, the tuning a port of a
 * given length produces, its acoustic (effective) length, and the handle solve that fills in
 * whichever of tuning/length the project has not entered. Helmholtz throughout:
 * https://en.wikipedia.org/wiki/Helmholtz_resonance#Resonant_frequency
 */
import type {Air, AirWorkingName} from '../air.js';
import {END_CORRECTION, airCompliance} from '../air.js';
import type {VentSolverParams} from '../solverTypes.js';
import {negativeVentLengthText} from '../../fields/entryRefusal.js';
import type {NumberField} from '../../fields/field.js';
import {isPositiveGeometry, missingInputs, resultRefused, targetUnreachable, tuningGoalIssue} from '../consistency.js';
import type {CalculationIssue, TargetUnreachableIssue} from '../consistency.js';

export type VentQuantityName = keyof VentSolverParams | AirWorkingName;
export type VentIssue = CalculationIssue<VentQuantityName> | TargetUnreachableIssue;

/** `air` on every method is the PROJECT's own resolved `{ rho, c }` — never a
 *  reference-condition default computed inside the engine. The caller (ultimately `OpenISDBox`,
 *  via its embedded driver's already-resolved air — Driver Air Constants,
 *  `docs/plans/PLAN_DRIVER_SOLVE_AND_SWEEP_DIAGNOSTICS.md`) decides what air a design runs in.
 *
 *  `Sp` is ONE port's area and `count` how many identical ports there are: the air-mass term
 *  sees the total opening `count·Sp`, while the end correction is a per-port effect and keeps
 *  the single port's equivalent diameter `d = 2·√(Sp/π)`. */
export interface VentEngine {
  /** Port length for a target tuning: `f = (c/2π)·√(A / (V₀·L_eq))`, `L_eq = L + endCorrection·d`.
   *
   *  The result is the RAW SIGNED root, never clamped. The end correction alone already supplies
   *  acoustic mass, so every volume + port area has a ceiling — the tuning at L = 0 — above
   *  which the equation's only solution is a negative length. That negative IS the answer: it
   *  says the target is unreachable and by how much, it round-trips exactly through
   *  `tuningFromLength`, and callers guard on `> 0`. Flooring it would return a buildable-looking
   *  vent that tunes somewhere else entirely. */
  lengthForTuning(Vb: number, fb: number, Sp: number, count: number, air: Air, endCorrection?: number): number;
  /** The tuning a port of that length produces — the inverse of `lengthForTuning`. Both
   *  directions exist because the user may enter either, and the other is then solved. */
  tuningFromLength(Vb: number, L: number, Sp: number, count: number, air: Air, endCorrection?: number): number;
  /** A port's ACOUSTIC length — the physical length plus the end correction, which is what the
   *  sweep's port model actually resonates (`SweepParams.Leff`).
   *
   *  Takes the port's AREA, not its shape, and derives the equivalent diameter from it —
   *  `2·√(Sp/π)`. Exact for a round port and the standard equivalent-diameter substitution for
   *  a slotted one, so the end correction applies to both with no shape argument.
   *
   *  `count` is taken so every port call states the same geometry, but the end correction is a
   *  PER-PORT effect: the answer does not change with the number of identical ports. */
  effectiveLength(length_m: number, Sp: number, count: number, endCorrection: number): number;
  /** The vent handle solve (T10/T11): derive whichever of `tuning_goal_hz`/`length_m` is not
   *  entered, write it onto its `SolverField` via `setCalculated`, and return the issues the
   *  stated values carry. An entered value is never overwritten; an underivable member becomes
   *  `not-available`. With `air` not available, a value that needs it stays `not-available` and
   *  its issue names `c_m_per_s` and `roo_kg_per_m3`; an entered value is kept.
   *  `params.tuningField` is the box the tuning is typed in: a tuning at or below 0 is named by its label. */
  solve(params: VentSolverParams & {readonly tuningField?: NumberField}, air: Air): VentIssue[];
  /** The vent tube's own first (organ-pipe) resonance — the open-open duct fundamental
   *  `c/(2·L)`. Uses the PHYSICAL length, NOT the end-corrected `Leff` (`effectiveLength`), to
   *  match WinISD's own "1st port resonance" readout exactly. `null` for a non-positive length —
   *  there is no port to resonate. */
  firstResonance_hz(length_m: number, air: Air): number | null;
  /** Cross-section of one port from its inside dimensions. */
  crossSectionArea_m2(section: PortSection): number;
  /** The diameter of the round port with area `Sp`. */
  equivalentDiameter_m(Sp: number): number;
  /** The diameter of the round port that tunes `fb` with a duct of physical length `L`: the
   *  inverse of `lengthForTuning` for a round port's size. */
  diameterForTuning_m(Vb: number, fb: number, L: number, count: number, air: Air, endCorrection: number): number;
  /** The net volume that tunes `fb` with a duct of physical length `L` and area `Sp`. */
  volumeForTuning(fb: number, L: number, Sp: number, count: number, air: Air, endCorrection: number): number;
  /** The end correction, in equivalent diameters, that explains a measured effective length. */
  endCorrectionFor(effectiveLength_m: number, physicalLength_m: number, Sp: number): number;
}

export type PortSection =
  | {readonly shape: 'round'; readonly diameter_m: number}
  | {readonly shape: 'slotted'; readonly width_m: number; readonly height_m: number}
  | {readonly shape: 'area'; readonly area_m2: number};

/** The vent geometry every route below needs, beside `tuning_goal_hz`/`length_m` themselves. */
const VENT_GEOMETRY: readonly (keyof VentSolverParams)[] = Object.freeze(['Vb_m3', 'area_m2']);

export class VentEngineImpl implements VentEngine {
  lengthForTuning(Vb: number, fb: number, Sp: number, count: number, air: Air, endCorrection: number = END_CORRECTION): number {
    const Cab = airCompliance(Vb, air.rho(), air.c());
    const wb  = 2 * Math.PI * fb;
    const Map = 1 / (wb * wb * Cab);
    const d   = 2 * Math.sqrt(Sp / Math.PI);
    return Map * count * Sp / air.rho() - endCorrection * d;
  }

  tuningFromLength(Vb: number, L: number, Sp: number, count: number, air: Air, endCorrection: number = END_CORRECTION): number {
    const d    = 2 * Math.sqrt(Sp / Math.PI);
    const Leff = L + endCorrection * d;
    const Cab  = airCompliance(Vb, air.rho(), air.c());
    const Map  = air.rho() * Leff / (count * Sp);
    return 1 / (2 * Math.PI * Math.sqrt(Map * Cab));
  }

  effectiveLength(length_m: number, Sp: number, count: number, endCorrection: number): number {
    void count;
    return length_m + endCorrection * 2 * Math.sqrt(Sp / Math.PI);
  }

  firstResonance_hz(length_m: number, air: Air): number | null {
    return length_m > 0 ? air.c() / (2 * length_m) : null;
  }

  crossSectionArea_m2(section: PortSection): number {
    switch (section.shape) {
      case 'round': return Math.PI * (section.diameter_m / 2) ** 2;
      case 'slotted': return section.width_m * section.height_m;
      case 'area': return section.area_m2;
    }
  }

  equivalentDiameter_m(Sp: number): number {
    return 2 * Math.sqrt(Sp / Math.PI);
  }

  diameterForTuning_m(Vb: number, fb: number, L: number, count: number, air: Air, endCorrection: number): number {
    // Effective length grows with diameter; inertance gives a second constraint
    // proportional to diameter squared. Keep the positive root.
    const diameterScale = this.lengthForTuning(Vb, fb, Math.PI / 4, count, air, 0);
    const halfCorrection = endCorrection / (2 * diameterScale);
    return halfCorrection + Math.hypot(halfCorrection, Math.sqrt(L / diameterScale));
  }

  volumeForTuning(fb: number, L: number, Sp: number, count: number, air: Air, endCorrection: number): number {
    // At fixed duct geometry the tuning varies with the inverse square root of volume.
    const atOneCubicMetre = this.tuningFromLength(1, L, Sp, count, air, endCorrection);
    return (atOneCubicMetre / fb) ** 2;
  }

  endCorrectionFor(effectiveLength_m: number, physicalLength_m: number, Sp: number): number {
    return (effectiveLength_m - physicalLength_m) / this.equivalentDiameter_m(Sp);
  }

  solve(params: VentSolverParams & {readonly tuningField?: NumberField}, air: Air): VentIssue[] {
    const tuning = params.tuning_goal_hz.value;
    const length = params.length_m.value;
    const Vb = params.Vb_m3.value;
    const area = params.area_m2.value;
    const count = params.count.value ?? 1;
    const endCorrection = params.endCorrection_m.value ?? 0.732;

    const issues: VentIssue[] = [];

    const goalIssue = tuningGoalIssue(tuning, params.tuningField);
    if (goalIssue !== null) issues.push(goalIssue);

    const geometryComplete = isPositiveGeometry(Vb) && isPositiveGeometry(area);
    const missingGeometry = VENT_GEOMETRY.filter(f => !isPositiveGeometry(params[f].value));
    const tuningEntered = params.tuning_goal_hz.entered;
    const negativeLength = length !== null && Number.isFinite(length) && length < 0;

    if (tuning != null && !params.length_m.entered) {
      if (geometryComplete && tuning > 0) {
        const L = this.lengthForTuning(Vb, tuning, area, count, air, endCorrection);
        if (L >= 0) {
          params.length_m.setCalculated(L);
          if (L === 0) issues.push(resultRefused('length_m',
            'Zero port length: a tuned port must be longer than 0 m. Lower the tuning or change the box or port dimensions.'));
        } else {
          params.length_m.setNotAvailable();
          issues.push(targetUnreachable('length_m',
            this.tuningFromLength(Vb, 0, area, count, air, endCorrection)));
        }
      } else {
        // A saved calculated length stays when only the tuning is at or below zero: the sweep takes its working tuning from it.
        const keepsSavedLength = geometryComplete && tuning <= 0 && length !== null && Number.isFinite(length) && length > 0;
        if (!keepsSavedLength) params.length_m.setNotAvailable();
        // Either the geometry is incomplete, and every way it can be — Vb or area null/≤0 — is also
        // a way VENT_GEOMETRY's own >0 filter counts that same field.
        // With the geometry complete the tuning itself is what stops the solve: a goal at or below
        // zero already has its own note (`goalIssue`), and one that is not a number is named here.
        const missing: (keyof VentSolverParams)[] = missingGeometry.length > 0 || goalIssue !== null ? missingGeometry : ['tuning_goal_hz'];
        if (missing.length > 0) {
          issues.push(missingInputs('length_m',
            [{ formula: 'length_m from tuning_goal_hz + Vb_m3 + area_m2 (Helmholtz)',
              required: ['tuning_goal_hz', ...VENT_GEOMETRY], missing }]));
        }
      }
    } else if (length != null && (!tuningEntered || (params.length_m.entered && negativeLength))) {
      if (negativeLength) {
        // Keep an entered tuning or a usable saved calculated tuning for the working port.
        if (!tuningEntered && !(tuning !== null && Number.isFinite(tuning) && tuning > 0)) {
          params.tuning_goal_hz.setNotAvailable();
        }
        issues.push({kind: 'result-refused', target: 'length_m',
          fields: tuningEntered ? ['length_m'] : ['length_m', 'tuning_goal_hz'],
          text: negativeVentLengthText(length)});
        return issues;
      }
      const tuningFromLength = geometryComplete ? this.tuningFromLength(Vb, length, area, count, air, endCorrection) : null;
      if (tuningFromLength !== null && !(length >= 0 && Number.isFinite(tuningFromLength))) {
        // A negative length: the effective length can go below zero and the tuning's square root is NaN.
        params.tuning_goal_hz.setNotAvailable();
        issues.push({kind: 'result-refused', target: 'length_m', fields: ['length_m', 'tuning_goal_hz'],
          text: `Port length ${length} m is below zero: a port has length, so the tuning cannot be worked out.`});
      } else if (tuningFromLength !== null) {
        params.tuning_goal_hz.setCalculated(tuningFromLength);
      } else {
        params.tuning_goal_hz.setNotAvailable();
        issues.push(missingInputs('tuning_goal_hz',
          [{ formula: 'tuning_goal_hz from length_m + Vb_m3 + area_m2 (Helmholtz)',
            required: ['length_m', ...VENT_GEOMETRY], missing: missingGeometry }]));
      }
    }

    return issues;
  }
}
