/**
 * The environment area of the engine: the air a design runs in — the resolved `{ rho, c }` for
 * stated conditions, with any issue those conditions carry — and the app's configured
 * environment defaults.
 */
import type {AirEnvironment, AppAir, EnvironmentIssue, EnvironmentSolveResult} from '../air.js';
import {appAirOf, solveEnvironment, temperatureIssues} from '../air.js';
import {airBandIssues, airFloorIssues, solveAir} from './airSolver.js';
import type {AirInputs, AirIssue, AirQuantityName, AirSolution} from './airSolver.js';
import {workingEnvDefaults} from '../../fields/numericSettings.js';
import {DEFAULT_ENV_DEFAULTS} from '../appSettings.js';
import type {AppSettings, EnvDefaults} from '../appSettings.js';

export interface EnvironmentEngine {
  /** The resolved `{ rho, c }` and any issue the stated conditions carry — one
   *  `{ values, issues }` bundle, so one call describes one environment. */
  solve(env: AirEnvironment): EnvironmentSolveResult;
  /** The five air quantities, each entered or open: the open ones calculated from the two air
   *  relations, with the issues (conflict, missing, out of range) naming the relation's fields. */
  solveAir(inputs: AirInputs): AirSolution;
  /** What is wrong with a temperature the air model does not support; empty when it is in range. */
  temperatureIssues(tempK: number): readonly EnvironmentIssue[];
  /** What is wrong with a stated pressure, sound velocity or density at or below zero: air with
   *  none of it is not air. Empty when the value is above zero, and for temperature and humidity. */
  airFloorIssues(name: AirQuantityName, value: number): readonly AirIssue[];
  /** A warning for a stated air quantity outside its normal band (still inside its limits): the
   *  value is kept and used. Empty inside the band. */
  airBandIssues(name: AirQuantityName, value: number): readonly AirIssue[];
  /** The app's air: the Options constants, which a quantity no calculation gives falls back to
   *  (as calculated), and which a new project copies in as its T, RH and p (as entered). */
  readonly appAir: AppAir;
  /** The app's configured environment defaults (Options → Environment), or the reference
   *  values when nothing has been configured — `AppSettings.envDefaults()`, read at call time. */
  defaults(): EnvDefaults;
}

export class EnvironmentEngineImpl implements EnvironmentEngine {
  /** `air.ts`'s own solve, published as-is: the engine's other areas call it directly for
   *  reference air, so the function stays free and this area is its door. */
  readonly solve = solveEnvironment;
  /** `air.ts`'s temperature check, published as-is. */
  readonly temperatureIssues = temperatureIssues;
  /** `airSolver.ts`'s floor check, published as-is. */
  readonly airFloorIssues = airFloorIssues;
  /** `airSolver.ts`'s normal-band warning, published as-is. */
  readonly airBandIssues = airBandIssues;
  readonly appAir: AppAir;
  /** The working defaults used by the air solver. */
  readonly defaults: () => EnvDefaults;

  constructor(settings: AppSettings) {
    this.defaults = () => workingEnvDefaults(settings.envDefaults(), DEFAULT_ENV_DEFAULTS);
    this.appAir = appAirOf(this.defaults);
  }

  /** The air solver over the app's air. */
  solveAir(inputs: AirInputs): AirSolution {
    return solveAir(inputs, this.appAir);
  }
}
