import {ChartLayout} from './layout.js';
import type {BoxEngine, BoxType, ChartId, DriverError, EnvironmentEngine, MaxCurvesResult, SimulationEngine, SweepDriver, SweepResult} from '../engine/index.js';
import {NumberField} from '../fields/index.js';

/** The two engine areas a curve builder reads: the sweep's own classifiers and the air the port
 *  velocity's Mach limit is measured in. The composition root's engine satisfies it. */
export interface ChartEngineAreas {
  readonly simulation: SimulationEngine;
  readonly environment: EnvironmentEngine;
  /** Which charts each box type has (`chartsFor`): a design draws only on those. */
  readonly box: BoxEngine;
}
import {crossingFrequency, wrapSegments} from './sample.js';
import type {Design, PlotData, PlotParams, Rolloff, Series} from './types.js';
import {FrequencyAxis, LevelAxis} from './axis.js';
import {disambiguateNames} from './disambiguateNames.js';

/**
 * `ChartId` (`Engine.chartsFor`, bugs/archive/BUG_20260927_winisd-charts-missing.md) is the
 * closed set of chart curves the engine can draw, and which apply to a given box type.
 *
 * Every member MUST appear in `TAB_META` and in `CURVE_BUILDERS` below — both are
 * `Record<ChartId, …>`, so declaring a member without implementing it is a COMPILE ERROR, not a
 * chart that silently draws nothing. Adding a curve is therefore: fix the two build errors with
 * its name/colour/unit and its series builder.
 *
 * `parseChartId()` is the one string→member boundary; persisted and shared blobs carry plain
 * strings and go through it.
 */

export const DPAL = ['#4fb0ff','#ffb454','#5ad17a','#ff6b6b','#c08bff'];
/** The colour of a curve drawn from a stand-in value. */
export const STAND_IN_TRACE = '#8a8f98';

/** Every limit line (driver Xmax, passive radiator Xmax, port air velocity): a trace touching it is over its limit. */
const REDLINE = '#ff6b6b';


interface TabMeta { id: ChartId; name: string; unit: string; color: string }

/**
 * Hue follows the QUANTITY, not the chart: the three filter-chain charts reuse the hue of
 * the system chart showing the same physical quantity (dB magnitude / degrees / ms), so a
 * reader's colour→quantity mapping holds across the whole chart menu. Declaration order
 * here is the order `TABS` presents.
 */
export const TAB_META: Record<ChartId, TabMeta> = {
  SPL:       { id:'SPL',       name:'SPL response',    unit:'dB',  color:'#4fb0ff' },
  // Same underlying response as SPL (docs/research/WINISD_PARITY.md §17, verified from real WinISD screenshots:
  // identical cursor value in both charts) — renormalized so 0 dB = passband output, with a
  // dashed -3 dB reference line. A DISPLAY MODE derived from the same sweep, not a new engine
  // computation; see the 'TFMag' builder below.
  TFMag:     { id:'TFMag',     name:'Transfer function magnitude', unit:'dB', color:'#4fb0ff' },
  // WinISD's own radiator-only transfer function (packages/design/engine/simulation/SimulationEngine.ts prTfMag/
  // prTfPhase) — the driver's cone is not in it, so it gets its own hue rather than TFMag's.
  PRTFMag:   { id:'PRTFMag',   name:'Transfer function magnitude (PR)', unit:'dB', color:'#c08bff' },
  PRTFPhase: { id:'PRTFPhase', name:'Transfer function phase (PR)', unit:'°', color:'#c08bff' },
  Excursion: { id:'Excursion', name:'Cone excursion',  unit:'mm', color:'#ffb454' },
  // WinISD draws the radiator's own excursion as its own chart, not inside 'Excursion'
  // (BUG_20260927_winisd-charts-missing.md) — `sw.excPR` moved here.
  PRExcursion: { id:'PRExcursion', name:'Cone excursion (PR)', unit:'mm', color:'#5ad17a' },
  RearPort:  { id:'RearPort',  name:'Rear port - Air velocity', unit:'m/s', color:'#5ad17a' },
  // Same 0 dB / -3 dB passband-asymptote convention as TFMag (packages/design/engine/simulation/SimulationEngine.ts
  // rearPortGain) — unlike PRTFMag, this one IS run through the filter chain.
  RearPortGain: { id:'RearPortGain', name:'Rear port - Gain', unit:'dB', color:'#4fb0ff' },
  FrontPort: { id:'FrontPort', name:'Front port - Air velocity', unit:'m/s', color:'#5ad17a' },
  // Same 0 dB / -3 dB passband-asymptote convention as RearPortGain (packages/design/engine/simulation/SimulationEngine.ts
  // frontPortGain, the SAME computation as rearPortGain reused) — run through the filter chain.
  FrontPortGain: { id:'FrontPortGain', name:'Front port - Gain', unit:'dB', color:'#4fb0ff' },
  // ABC only (WinISD chart-21, winisd_research/archive/GHIDRA_FINDINGS.md "ABC (Aperiodic Bi-Chamber)" "Charts" bullet) —
  // same air-velocity quantity/hue as RearPort/FrontPort, off `sw.pvIntra`.
  IntraPort: { id:'IntraPort', name:'Intra-chamber port - Air velocity', unit:'m/s', color:'#5ad17a' },
  GD:        { id:'GD',        name:'Group delay',     unit:'ms',  color:'#c08bff' },
  Zmag:      { id:'Zmag',      name:'Impedance',       unit:'Ω',   color:'#ff6b6b' },
  Zph:       { id:'Zph',       name:'Impedance phase', unit:'°',   color:'#ff9bb0' },
  Phase:     { id:'Phase',     name:'Transfer phase',  unit:'°',   color:'#7fd4ff' },
  MaxSPL:    { id:'MaxSPL',    name:'Maximum SPL',     unit:'dB',  color:'#5ad17a' },
  MaxPwr:    { id:'MaxPwr',    name:'Maximum power',   unit:'W',   color:'#ffd05a' },
  VA:        { id:'VA',        name:'Amplifier apparent load power', unit:'VA', color:'#ff9f6b' },
  FltMag:    { id:'FltMag',    name:'Filter magnitude', unit:'dB', color:'#4fb0ff' },
  FltPhase:  { id:'FltPhase',  name:'Filter phase',    unit:'°',   color:'#7fd4ff' },
  FltGD:     { id:'FltGD',     name:'Filter group delay', unit:'ms', color:'#c08bff' },
};

// `Object.values`, not `Object.keys().map()`: `Object.keys` answers `string[]` whatever it is
// given, so getting back to `TabMeta` took an assertion about what the keys are. The values
// ARE `TabMeta` by the declared type of `TAB_META`, and both preserve declaration order.
export const TABS: TabMeta[] = Object.values(TAB_META);

// WinISD's own caption for each chart id, exactly as its menu prints it — shared by every
// shell's chart dropdown, so a caption never drifts between skins.
export const CHART_LABELS: Record<ChartId, string> = {
  TFMag: 'Transfer function magnitude',
  Phase: 'Transfer function phase',
  GD: 'Group Delay',
  MaxPwr: 'Maximum Power',
  MaxSPL: 'Maximum SPL',
  VA: 'Amplifier apparent load power (VA)',
  SPL: 'SPL',
  Excursion: 'Cone excursion',
  Zmag: 'Impedance',
  Zph: 'Impedance phase',
  PRTFMag: 'Transfer function magnitude (PR)',
  PRTFPhase: 'Transfer function phase (PR)',
  PRExcursion: 'Cone excursion (PR)',
  RearPort: 'Rear port - Air velocity',
  RearPortGain: 'Rear port - Gain',
  FrontPort: 'Front port - Air velocity',
  FrontPortGain: 'Front port - Gain',
  IntraPort: 'Intra-chamber port - Air velocity',
  FltMag: 'Transfer function magnitude (EQ/Filter)',
  FltPhase: 'Transfer function phase (EQ/Filter)',
  FltGD: 'Group Delay (EQ/Filter)',
};

/**
 * The one string→member boundary. Anything the set does not declare is invalid data —
 * a stale chart id restored from `localStorage`, say — and is handled as missing, i.e.
 * the default chart, never as a second spelling to tolerate.
 */
export function parseChartId(box: BoxEngine, v: string | null | undefined): ChartId {
  // The id comes back off the MEMBER that matched, so it is a `ChartId` because `TabMeta.id`
  // is one — nothing asserts it. `hasOwnProperty` answered the same question correctly but
  // returns a boolean, which cannot narrow a `string`, so using its answer needed a cast.
  return TABS.find(t => t.id === v)?.id ?? box.defaultChart;
}


interface SeriesBundle { series: Series[]; ymin: number; ymax: number; logy: boolean; unit: string }

/** Everything a curve builder may read. */
interface CurveCtx {
  /** The composition root's engine areas — a curve builder never makes its own. */
  engine: ChartEngineAreas;
  meta: TabMeta;
  drv: SweepDriver;
  box: BoxType;
  P: PlotParams;
  sw: SweepResult;
  /** ABSENT when this design's max curves have not been produced — a compare overlay whose sweep
   *  has not run, say. Optional here rather than defaulted at the caller: a stand-in empty object
   *  is not a default, it is a value with no `fs` and no `maxspl`, so the two builders that read
   *  it crash instead of drawing nothing. Only those two touch it, and each says below what it
   *  does without one. */
  mx: MaxCurvesResult | undefined;
  bare: boolean;
  lines: ReferenceLineColors;
  pick: (arr: number[]) => { xs: number[]; ys: number[] };
}

/** The colours of the reference lines: Options, Plot Window, "0 dB line", "-3dB line" and
 *  "Air speed limit" (the port air velocity limit line). */
export interface ReferenceLineColors {
  readonly zeroDb: string;
  readonly minus3Db: string;
  readonly airSpeedLimit: string;
}

/** WinISD's own defaults (Options, Plot Window, docs/images/winisd/options-plot-window.png):
 *  0 dB black, −3 dB grey. */
export const DEFAULT_REFERENCE_LINE_COLORS: ReferenceLineColors = {zeroDb: '#000000', minus3Db: '#808080', airSpeedLimit: REDLINE};

/** The colour of the shaded dragged frequency range when none is chosen: Options, Plot Window,
 *  "Selected range". Black, drawn faint (see `selectedRangeCss`), as the band has always looked on
 *  the white chart. */
export const DEFAULT_SELECTED_RANGE_COLOR = '#000000';

/** The CSS colours of the dragged range's shading and its edge lines, from the one colour chosen
 *  (or the default): the fill is faint so the curves show through, the edge stronger. */
export function selectedRangeCss(chosen: string | undefined): {readonly fill: string; readonly edge: string} {
  const colour = chosen ?? DEFAULT_SELECTED_RANGE_COLOR;
  return {
    fill: `color-mix(in srgb, ${colour} 5%, transparent)`,
    edge: `color-mix(in srgb, ${colour} 30%, transparent)`,
  };
}

/** The colours the user chose in Options; a colour not chosen keeps its default. */
export function referenceLineColors(chosen: {readonly zeroDb?: string; readonly minus3Db?: string; readonly airSpeedLimit?: string} | undefined): ReferenceLineColors {
  return {
    zeroDb: chosen?.zeroDb ?? DEFAULT_REFERENCE_LINE_COLORS.zeroDb,
    minus3Db: chosen?.minus3Db ?? DEFAULT_REFERENCE_LINE_COLORS.minus3Db,
    airSpeedLimit: chosen?.airSpeedLimit ?? DEFAULT_REFERENCE_LINE_COLORS.airSpeedLimit,
  };
}

/** The 0 dB and −3 dB lines of a 0 dB-normalized chart: TFMag, PRTFMag and the port gains. */
function referenceLines(sw: SweepResult, lines: ReferenceLineColors): Series[] {
  return [
    { xs: sw.fs, ys: sw.fs.map(() => 0), color: lines.zeroDb, name: '0 dB', dash: true, reference: true },
    { xs: sw.fs, ys: sw.fs.map(() => -3), color: lines.minus3Db, name: '−3 dB', dash: true, reference: true },
  ];
}

/** A builder's output. `logy` defaults to false; `unit` always comes from the tab's meta. */
type CurveBuild = { series: Series[]; ymin: number; ymax: number; logy?: boolean };

/** Port air velocity — shared by `RearPort` (vented, `bandpass6`, `abc`), `FrontPort`
 *  (`bandpass4`, `bandpass6`, `abc`) and `IntraPort` (`abc`): same quantity, same Mach-limit
 *  reference line, only the array differs. `vel` is `sw.pv` for `FrontPort` (`Solution.UP`'s own
 *  doc: `pv` is already the FRONT port for the two-port boxes); `RearPort` reads `sw.pvRear` when
 *  present (`bandpass6`/`abc`) and falls back to `sw.pv` otherwise (`vented`, whose one port IS
 *  the rear one — `SweepResult.pvRear`'s own doc); `IntraPort` reads `sw.pvIntra` (`null` outside
 *  `abc`'s own `winisd-lossy` branch, drawn as a flat zero rather than hiding the chart). */
function portVelocityBuild({ meta, sw, pick, P, lines }: CurveCtx, vel: number[]): CurveBuild {
  const series: Series[] = [{ ...pick(vel), color: meta.color, name: 'Port vel' }];
  // The project's port air-velocity limit (`OpenISDProject.portVelocityLimit_m_per_s`).
  const limit = P.portVelocityLimit_m_per_s;
  if (limit !== undefined) {
    series.push({ xs: sw.fs, ys: sw.fs.map(() => limit), color: lines.airSpeedLimit, name:`${limit} m/s`, lineLabel: `limit ${limit} m/s`, dash: true, reference: true });
  }
  return { series, ymin: 0, ymax: Math.max(20, maxOf(vel) * 1.1, (limit ?? 0) * 1.1) };
}

/** Avoid passing an entire sweep to Math.min/max: large user-selected sweeps can exceed the
 *  JavaScript argument limit when any chart is drawn or exported. */
function minOf(values: readonly number[]): number {
  let result = Infinity;
  for (const value of values) result = Math.min(result, value);
  return result;
}

function maxOf(values: readonly number[]): number {
  let result = -Infinity;
  for (const value of values) result = Math.max(result, value);
  return result;
}

/** Port gain — shared by `RearPortGain` (vented) and `FrontPortGain` (bandpass4): same
 *  0 dB / -3 dB passband-asymptote convention as TFMag, only the underlying array (`sw.rearPortGain`
 *  vs `sw.frontPortGain`, packages/design/engine/simulation/SimulationEngine.ts) and its legend name differ. Unlike
 *  PRTFMag, both ARE run through the filter chain. */
function portGainBuild(engine: ChartEngineAreas, rel: number[] | null, name: string, meta: TabMeta, sw: SweepResult, lines: ReferenceLineColors): CurveBuild {
  const ys = rel ?? engine.simulation.silentCurve(sw.fs.length);
  const series: Series[] = [{ xs: sw.fs, ys, color: meta.color, name }, ...referenceLines(sw, lines)];
  const relReal = engine.simulation.realLevels(ys);
  const loRel = relReal.length ? minOf(relReal) : -45;
  const ymax = 5;
  return { series, ymin: Math.min(ymax - 45, Math.floor((loRel - 3) / 5) * 5), ymax };
}

const CURVE_BUILDERS: Record<ChartId, (c: CurveCtx) => CurveBuild> = {
  SPL: ({ engine, meta, P, sw, bare, pick }) => {
    // "SPL graph is Xmax limited" (WinISD Advanced) swaps in the curve the design can
    // actually reach before the cone runs out of travel. The raw curve is drawn alongside
    // it, dashed, wherever the two differ — the whole point of the option is seeing the gap.
    const limited = !!P.splXmaxLimited && sw.xlimited.some(Boolean);
    const ys = P.splXmaxLimited ? sw.splXlimCurve : sw.spl;
    const series: Series[] = [{ ...pick(ys), color: meta.color, name: limited ? 'SPL (Xmax limited)' : 'SPL' }];
    if (limited)
      series.push({ ...pick(sw.spl), color: '#8a99ab', name: 'Unlimited', dash: true });
    // Ignore the -200 dB "no output" sentinel (sweep uses it where |p|=0) so it
    // can't drag the scale to nonsense; fit to the real visible curve.
    const real = engine.simulation.realLevels(ys);
    const mx2 = engine.simulation.passbandRef(ys);
    const lo  = real.length ? minOf(real) : mx2 - 45;
    const ymax = Math.ceil((mx2 + 3) / 5) * 5;
    // Bring the bottom of the visible curve fully into frame, keeping at least a 45 dB window.
    const ymin = Math.min(ymax - 45, Math.floor((lo - 3) / 5) * 5);
    // Reference lines (F3/F6/F10) + their legend — OpenISD value-add, but WinISD's plot is
    // a bare trace, so the caller passes bare=true to suppress them (also removes the
    // in-plot legend, since only one named series remains).
    if (!bare) {
      const f3 = engine.simulation.rolloffFreq(sw, 3), f6 = engine.simulation.rolloffFreq(sw, 6), f10 = engine.simulation.rolloffFreq(sw, 10);
      if (f3  != null) series.push({ xs: sw.fs, ys: sw.fs.map(() => mx2 -  3), color: '#ffb454', name: `F3 = ${f3.toFixed(0)} Hz`,  dash: true, reference: true });
      if (f6  != null) series.push({ xs: sw.fs, ys: sw.fs.map(() => mx2 -  6), color: '#ff6b6b', name: `F6 = ${f6.toFixed(0)} Hz`,  dash: true, reference: true });
      if (f10 != null) series.push({ xs: sw.fs, ys: sw.fs.map(() => mx2 - 10), color: '#c08bff', name: `F10 = ${f10.toFixed(0)} Hz`, dash: true, reference: true });
    }
    return { series, ymin, ymax };
  },

  TFMag: ({ engine, meta, sw, lines }) => {
    // The engine calculates sw.tfMag normalized so 0 dB = high-frequency passband asymptote.
    // The 0 dB / -3 dB reference lines are the chart's defining feature, so they're always drawn.
    const rel = sw.tfMag;
    const series: Series[] = [{ xs: sw.fs, ys: rel, color: meta.color, name: 'Transfer function' }, ...referenceLines(sw, lines)];
    const relReal = engine.simulation.realLevels(rel);
    const loRel = relReal.length ? minOf(relReal) : -45;
    const ymax = 5;
    return { series, ymin: Math.min(ymax - 45, Math.floor((loRel - 3) / 5) * 5), ymax };
  },

  // WinISD's own radiator-only transfer function (packages/design/engine/simulation/SimulationEngine.ts prTfMag) —
  // `null` for a design whose box has no radiator (a compare overlay, say, while the focused
  // design is a passive-radiator box); that design then draws silence, exactly as a design
  // with no max curves draws nothing on MaxSPL.
  PRTFMag: ({ engine, meta, sw, lines }) => {
    const rel = sw.prTfMag ?? engine.simulation.silentCurve(sw.fs.length);
    const series: Series[] = [{ xs: sw.fs, ys: rel, color: meta.color, name: 'Transfer function (PR)' }, ...referenceLines(sw, lines)];
    const relReal = engine.simulation.realLevels(rel);
    const loRel = relReal.length ? minOf(relReal) : -45;
    const ymax = 5;
    return { series, ymin: Math.min(ymax - 45, Math.floor((loRel - 3) / 5) * 5), ymax };
  },

  PRTFPhase: ({ meta, sw }) => {
    const ys = (sw.prTfPhase ?? sw.fs.map(() => 0)).map(p => p * 180 / Math.PI);
    return {
      series: [{ xs: sw.fs, ys, color: meta.color, name: 'Transfer phase (PR)' }],
      ymin: Math.floor(minOf(ys) / 90) * 90,
      ymax: Math.ceil(maxOf(ys) / 90) * 90,
    };
  },

  Excursion: ({ meta, drv, sw, pick }) => {
    const series: Series[] = [{ ...pick(sw.exc), color: meta.color, name: 'Cone' }];
    // Xmax limit line — omitted when Xmax is absent (the cone curve stays reliable;
    // the missing line is surfaced to the user as a dismissable issue elsewhere).
    const drvXmax_m = drv.values.Xmax_m;
    const xm = drvXmax_m != null && drvXmax_m > 0 ? NumberField.XMAX_M.toDisplay(drvXmax_m, 'mm') : null;
    if (xm != null) series.push({ xs: sw.fs, ys: sw.fs.map(() => xm), color: REDLINE, name:'Xmax', dash: true, reference: true });
    const top = Math.max((xm || 0) * 1.4, maxOf(sw.exc.filter(isFinite)) * 1.1);
    return { series, ymin: 0, ymax: top };
  },

  // WinISD draws the radiator's own excursion as its own chart, not inside 'Excursion'
  // (BUG_20260927_winisd-charts-missing.md).
  PRExcursion: ({ meta, P, sw }) => {
    const xmp = P.prXmax != null && P.prXmax > 0 ? NumberField.XMAX_M.toDisplay(P.prXmax, 'mm') : null;
    const series: Series[] = [{ xs: sw.fs, ys: sw.excPR, color: meta.color, name: 'PR' }];
    if (xmp != null) series.push({ xs: sw.fs, ys: sw.fs.map(() => xmp), color: REDLINE, name: 'PR Xmax', dash: true, reference: true });
    const top = xmp == null
      ? Math.max(0, maxOf(sw.excPR)) * 1.1
      : Math.max(xmp * 1.3, maxOf(sw.excPR.filter(isFinite)) * 1.1);
    return { series, ymin: 0, ymax: top };
  },

  // Applicable only to vented (RearPortGain) or bandpass4 (FrontPortGain) — design's
  // `chartsFor` gates the menu; a compare overlay of a different box type draws the -200 dB
  // silence fallback here, same as PRTFMag. Unlike PRTFMag, both ARE run through the filter
  // chain (packages/design/engine/simulation/SimulationEngine.ts rearPortGain/frontPortGain — one shared computation).
  RearPortGain: ({ engine, meta, sw, lines }) => portGainBuild(engine, sw.rearPortGain, 'Rear port gain', meta, sw, lines),
  FrontPortGain: ({ engine, meta, sw, lines }) => portGainBuild(engine, sw.frontPortGain, 'Front port gain', meta, sw, lines),

  // Applicable to vented/bandpass4/bandpass6/abc (rear) or bandpass4/bandpass6/abc (front) —
  // design's `chartsFor` gates the menu; a compare overlay of a different box type draws `pv`'s
  // own 0 curve here, same as any other chart. `portVelocityBuild`'s own doc says which array
  // each id reads.
  RearPort: (c) => portVelocityBuild(c, c.sw.pvRear ?? c.sw.pv),
  FrontPort: (c) => portVelocityBuild(c, c.sw.pv),
  IntraPort: (c) => portVelocityBuild(c, c.sw.pvIntra ?? c.sw.fs.map(() => 0)),

  GD: ({ meta, sw, pick }) => {
    const series: Series[] = [{ ...pick(sw.gd), color: meta.color, name: 'Group delay' }];
    const real = sw.gd.filter(isFinite);
    const mx2 = maxOf(real);
    // An ABC box's delay goes negative at the low end: the floor follows it down, and stays at 0
    // for a curve that never does.
    return { series, ymin: Math.min(0, minOf(real) * 1.1), ymax: Math.max(mx2 * 1.1, 5) };
  },

  Zmag: ({ meta, sw, pick }) => ({
    series: [{ ...pick(sw.zmag), color: meta.color, name: '|Z|' }],
    logy: true,
    // 10 % below the lowest point, wherever that is: an array of drivers wired in parallel
    // falls well under 1 ohm, and a floor of 1 ohm cut that curve off (T903).
    // FIXME - Magic number
    ymin: minOf(sw.zmag) * 0.9,
    // FIXME - Magic number
    ymax: maxOf(sw.zmag) * 1.15,
  }),

  Zph: ({ meta, sw, pick }) => ({
    series: [{ ...pick(sw.zph), color: meta.color, name: 'Z phase' }], ymin: -90, ymax: 90,
  }),

  Phase: ({ meta, sw }) => {
    const ys = sw.phase.map(p => p * 180 / Math.PI);
    return {
      series: [{ xs: sw.fs, ys, color: meta.color, name: 'Phase' }],
      ymin: Math.floor(minOf(ys) / 90) * 90,
      ymax: Math.ceil(maxOf(ys) / 90) * 90,
    };
  },

  MaxSPL: ({ engine, meta, mx }) => {
    // Nothing to draw, and nothing wrong: this design has no max curves, so it contributes no
    // trace to this chart while every other design still draws its own.
    if (!mx) return { series: [], ymin: 0, ymax: 0 };
    const series: Series[] = [{ xs: mx.fs, ys: mx.maxspl, color: meta.color, name: 'Max SPL', xlim: mx.xlim }];
    const real = engine.simulation.realLevels(mx.maxspl);
    const mx2 = real.length ? maxOf(real) : 0;
    const lo  = real.length ? minOf(real) : mx2 - 40;
    // FIXME - Magic number
    const ymax = Math.ceil(mx2 / 5) * 5;
    // Fit the bottom of the curve fully into frame, keeping at least a 40 dB window.
    // FIXME - Magic number
    const ymin = Math.min(ymax - 40, Math.floor((lo - 3) / 5) * 5);
    if (mx.xlim && !mx.peAbsent) {
      // Phantom legend entries replace the generic "Max SPL" label when both limits apply.
      series[0].name = '';
      series.push({ xs: [], ys: [], color: meta.color, name: 'Xmax limit', phantom: true });
      series.push({ xs: [], ys: [], color: '#ffb454',  name: 'Pe limit',   phantom: true });
    }
    return { series, ymin, ymax };
  },

  MaxPwr: ({ meta, mx }) => mx === undefined
    ? { series: [], logy: true, ymin: 1, ymax: 1 }
    : {
      series: [{ xs: mx.fs, ys: mx.maxpwr, color: meta.color, name: 'Max power' }],
      logy: true,
      // The excursion-limited floor drops well below 1 W at the low-frequency end — let the
      // axis follow it down so the curve stays inside the frame instead of running off the
      // bottom (QO: "Max power chart, left side below 10Hz missing").
      ymin: Math.min(1, minOf(mx.maxpwr) * 0.9),
      ymax: maxOf(mx.maxpwr) * 1.2,
    },

  // WinISD's P·Re·|Hf|²/|Z + Rg| (engine `va`, docs/CHARTS.md) — linear, from 0 like WinISD's axis.
  VA: ({ meta, sw, pick }) => ({
    series: [{ ...pick(sw.va), color: meta.color, name: 'VA' }],
    ymin: 0,
    ymax: maxOf(sw.va.filter(Number.isFinite)) * 1.2,
  }),

  // ---- The EQ/filter chain's own response (WinISD's three "(EQ/Filter)" charts) --------
  // The chain is an ELECTRICAL block ahead of the driver, so all three are properties of
  // the filter list alone — the driver and box do not appear in any of them. WinISD Pro
  // help, "Filter/equalizer behavioral simulator": "Filter system is logically located at
  // electrical side. 0 dB gain at filter chain means that voltage at driver terminal is
  // equal that is specified at 'signal'-tab."
  FltMag: ({ engine, meta, sw, pick, lines }) => {
    const series: Series[] = [{ ...pick(sw.fltMag), color: meta.color, name: 'Filter chain' }];
    // Unity gain is this chart's DEFINING datum (it is what the help pins 0 dB to), not an
    // optional annotation, so it is drawn in the bare mode too — same reasoning as
    // TFMag's 0 dB line.
    series.push({ xs: sw.fs, ys: sw.fs.map(() => 0), color: lines.zeroDb, name: '0 dB', dash: true, reference: true });
    const real = engine.simulation.realLevels(sw.fltMag);
    const hi = real.length ? Math.max(maxOf(real), 0) : 0;
    const lo = real.length ? Math.min(minOf(real), 0) : 0;
    return { series, ymin: Math.floor((lo - 3) / 5) * 5, ymax: Math.ceil((hi + 3) / 5) * 5 };
  },

  FltPhase: ({ meta, sw }) => {
    const ys = sw.fltPhase.map(p => p * 180 / Math.PI);
    const real = ys.filter(Number.isFinite);
    let ymin = real.length ? Math.floor(minOf(real) / 90) * 90 : -90;
    let ymax = real.length ? Math.ceil(maxOf(real) / 90) * 90 : 90;
    // An empty (or all-pass-flat) chain sits at exactly 0° everywhere, which would collapse
    // the axis to zero height — keep one 90° division either side so the flat line is visible.
    if (ymax - ymin < 90) { ymin -= 90; ymax += 90; }
    return { series: [{ xs: sw.fs, ys, color: meta.color, name: 'Filter chain' }], ymin, ymax };
  },

  FltGD: ({ meta, sw, pick }) => {
    const real = sw.fltGd.filter(Number.isFinite);
    // Unlike the system curve, filter group delay goes NEGATIVE (a cut in a parametric EQ
    // is a phase lead), so the floor is taken from the data rather than pinned at 0.
    const lo = real.length ? Math.min(minOf(real), 0) : 0;
    const hi = real.length ? maxOf(real) : 0;
    // The floor stays strictly below zero: the default project has no filters, so the
    // curve is flat at 0 ms, and a floor OF zero would draw it along the frame where it
    // reads as the axis rather than as data.
    return {
      series: [{ ...pick(sw.fltGd), color: meta.color, name: 'Filter chain' }],
      ymin: Math.min(-1, lo * 1.1), ymax: Math.max(hi * 1.1, 5),
    };
  },
};

export function seriesFor(engine: ChartEngineAreas,
                          chartId: ChartId,
                          drv: SweepDriver,
                          box: BoxType,
                          P: PlotParams,
                          sw: SweepResult,
                          mx: MaxCurvesResult | undefined,
                          bare = false,
                          lines: ReferenceLineColors = DEFAULT_REFERENCE_LINE_COLORS): SeriesBundle {
  const meta = TAB_META[chartId];
  const built = CURVE_BUILDERS[chartId]({
    engine, meta, drv, box, P, sw, mx, bare, lines,
    pick: (arr: number[]) => ({ xs: sw.fs, ys: arr }),
  });
  return { series: built.series, ymin: built.ymin, ymax: built.ymax, logy: built.logy ?? false, unit: meta.unit };
}

/** Keep only failures in data this chart actually paints; shared input failures stay visible. */
export function errorsForChart(chartId: ChartId, errors: DriverError[]): DriverError[] {
  const output = (() => {
    switch (chartId) {
      case 'SPL': return 'SPL';
      case 'TFMag': return 'transfer magnitude';
      case 'PRTFMag': return 'PR transfer magnitude';
      case 'PRTFPhase': return 'PR transfer phase';
      case 'Excursion': return 'cone excursion';
      case 'PRExcursion': return 'PR excursion';
      case 'RearPort': return 'port velocity';
      case 'RearPortGain': return 'rear port gain';
      case 'FrontPort': return 'port velocity';
      case 'FrontPortGain': return 'front port gain';
      case 'IntraPort': return 'port velocity';
      case 'GD': return 'group delay';
      case 'Zmag': return 'impedance magnitude';
      case 'Zph': return 'impedance phase';
      case 'Phase': return 'phase';
      case 'MaxSPL': return 'maximum SPL';
      case 'MaxPwr': return 'maximum power';
      case 'VA': return 'amplifier apparent load power';
      case 'FltMag': return 'filter magnitude';
      case 'FltPhase': return 'filter phase';
      case 'FltGD': return 'filter group delay';
    }
  })();
  const maxChart = chartId === 'MaxSPL' || chartId === 'MaxPwr';
  const maxOutput = chartId === 'MaxSPL' ? 'maxspl' : 'maxpwr';
  return errors.filter(error => {
    if (error.field.startsWith('plot-window:')) return error.field === `plot-window:${chartId}`;
    if (error.field.startsWith('maxCurves:')) return maxChart;
    if (error.field === 'maxspl' || error.field === 'maxpwr') return maxChart && error.field === maxOutput;
    return !error.field.startsWith('sweep:') || error.field === `sweep:${output}`;
  });
}

// Returns { value, errors } per the project's Go-inspired contract
// (.claude/rules/openisd-result-contract.md).
//   value:  the plot-ready series bundle, or null when there is nothing to draw.
//   errors: the driver-derivation issues (passed through) so the caller can explain
//           WHY a chart is not drawn — it never has to inspect store internals itself.
// A chart is not drawable when the derived driver is missing (a required T/S param is
// invalid) or the sweep results are not ready yet (the debounced sweep hasn't run since
// the driver last changed). Both collapse to value:null here; the caller distinguishes
// "blocked" (errors present) from "not ready yet" (errors empty) via the errors array.
export function buildPlotData(
  engine: ChartEngineAreas,
  chartId: ChartId,
  fmin: number,
  fmax: number,
  currentDesign: Design,
  compare: Design[],
  errors: DriverError[] = [],
  opts: { bare?: boolean; primaryColor?: string; referenceLines?: ReferenceLineColors } = {},
): { value: PlotData | null; errors: DriverError[] } {
  const chartErrors = errorsForChart(chartId, errors);
  if (!currentDesign.driver || !currentDesign.curves)
    return { value: null, errors: chartErrors };
  const maxChart = chartId === 'MaxSPL' || chartId === 'MaxPwr';
  if (maxChart && currentDesign.maxCurves === undefined) {
    // The project keeps an unbounded result advisory. On the chart it explains why there is no trace.
    return {value: null, errors: chartErrors.map(error => error.field === 'maxspl' || error.field === 'maxpwr'
      ? {...error, level: 'error'} : error)};
  }

  // Compare overlays may be hidden (visible === false) without being removed. Additive:
  // the current design is always drawn, and any overlay lacking the flag stays visible —
  // so a design that never sets `visible` is always drawn.
  //
  // Legend/draw order follows the sidebar's project list order, not "current first"
  // `sortIndex` (set by the caller from `openProjects().indexOf(...)`)
  // carries that order across the currentDesign/compare split; a design without one sorts
  // by its position in this call's own arguments.
  // A design draws only on a chart its own box type has: a PR box has no port, so it draws
  // nothing on a port-velocity chart (BUG_20261001_port-velocity-chart-draws-a-pr-box-overlay).
  const designs = [currentDesign, ...compare.filter(d => d.visible !== false)]
    .filter(d => engine.box.chartsFor(d.box).includes(chartId) && (!maxChart || d.maxCurves !== undefined))
    .map((d, i) => [d, d.sortIndex ?? i] as const)
    .sort((a, b) => a[1] - b[1])
    .map(([d]) => d);
  const multi = designs.length > 1;
  let out: { series: Series[]; ymin: number; ymax: number; logy: boolean; unit: string } | null = null;
  // The focused design's reference lines (0 dB, −3 dB, F3 …) go after every project's entry,
  // so the legend lists the projects first.
  const references: Series[] = [];
  let currentTrace: Series | null = null;
  if (designs.length === 0) return { value: null, errors: chartErrors };
  for (const [di, d] of designs.entries()) {
    const isCurrent = d === currentDesign;
    const pd = seriesFor(engine, chartId, d.driver!, d.box, d.P, d.curves!, d.maxCurves, opts.bare, opts.referenceLines);
    if (!out) out = { series: [], ymin: pd.ymin, ymax: pd.ymax, logy: pd.logy, unit: pd.unit };
    const prim: Series = { ...pd.series[0] };
    if (pd.unit === '°') prim.wraps = wrapSegments(prim.ys);
    // The legend names the project alone; the chart name is added only when the project draws several lines here.
    if (pd.series.filter(s => !s.dash && !s.phantom).length > 1) prim.name = d.name + ': ' + prim.name;
    else prim.name = d.name ?? prim.name;
    if (multi) {
      prim.color = d.color || DPAL[di % DPAL.length];
      if (!isCurrent) delete prim.xlim; // compare overlays: solid color, no segmented coloring
      else prim.current = true; // the focused project's own trace, drawn emphasized
    }
    if (isCurrent) prim.lineWidth = TRACE_WIDTH_PX * ACTIVE_TRACE_WIDER;
    // WinISD trace colour for the active project — matches its Color swatch.
    if (isCurrent && opts.primaryColor) prim.color = opts.primaryColor;
    // A design drawn from a stand-in value: every computed curve grey and dashed, with no limit colouring.
    const rest = d.standIn ? pd.series.slice(1).map(s => s.reference ? s : {...s, color: STAND_IN_TRACE, standIn: true}) : pd.series.slice(1);
    if (d.standIn) { prim.color = STAND_IN_TRACE; prim.standIn = true; delete prim.xlim; }
    out.series.push(prim);
    if (isCurrent) { currentTrace = prim; references.push(...rest); }
    out.ymin = Math.min(out.ymin, pd.ymin); out.ymax = Math.max(out.ymax, pd.ymax);
    out.logy = out.logy || pd.logy;
  }
  if (!out) return { value: null, errors: chartErrors };
  out.series.push(...references);
  const names = disambiguateNames(out.series.map(s => s.name));
  out.series.forEach((series, i) => { series.name = names[i] ?? series.name; });
  const trace: Series | null = currentTrace;
  const rolloffs: Rolloff[] = chartId === 'TFMag' && trace ? TF_ROLLOFFS.map(r => rolloffOf(trace, r.label, r.dropDb)) : [];
  const value: PlotData = {
    ...out, fmin, fmax,
    freqAxis: new FrequencyAxis(fmin || NumberField.PLOT_RANGE_DEFAULT_HZ.min, fmax || NumberField.PLOT_RANGE_DEFAULT_HZ.max),
    levelAxis: new LevelAxis(out.ymin, out.ymax, out.logy),
    rolloffs,
    layout: ChartLayout.CHART,
  };
  return { value, errors: chartErrors };
}

/** A normal trace's width in px, and how much wider the active project's trace is drawn. */
const TRACE_WIDTH_PX = 1.7;
const ACTIVE_TRACE_WIDER = 1.5;

/** The transfer function chart's two reference levels: 0 dB is the passband, so a drop of `dropDb` is the level `-dropDb`. */
const TF_ROLLOFFS: readonly {label: string; dropDb: number}[] = [{label: 'F3', dropDb: 3}, {label: 'F10', dropDb: 10}];

function rolloffOf(trace: Series, label: string, dropDb: number): Rolloff {
  return {label, dropDb, f: crossingFrequency(trace.xs, trace.ys, -dropDb)};
}

export interface RangeStats { peak: number; peakF: number | null; trough: number; ripple: number; avg: number }

/** Peak/trough/ripple/average of `series` over a dragged frequency band — the readout under
 *  the graph's band-select drag. Chart-annotation arithmetic on the already-drawn series, not
 *  a physics derivation, so it lives beside the series it reads rather than in the engine. */
export function rangeStatsOf(series: Series, fLo: number, fHi: number): RangeStats | null {
  let peakY = -Infinity, peakF: number | null = null, troughY = Infinity, sum = 0, n = 0;
  for (let i = 0; i < series.xs.length; i++) {
    if (series.xs[i] < fLo || series.xs[i] > fHi) continue;
    const y = series.ys[i];
    if (!isFinite(y)) continue;
    if (y > peakY) { peakY = y; peakF = series.xs[i]; }
    if (y < troughY) troughY = y;
    sum += y; n++;
  }
  if (!n) return null;
  return { peak: peakY, peakF, trough: troughY, ripple: peakY - troughY, avg: sum / n };
}
