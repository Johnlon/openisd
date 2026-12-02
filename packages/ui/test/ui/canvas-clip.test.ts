/**
 * The curves are drawn inside the plot rectangle only: with Auto Y off and the axis dragged, a
 * curve that leaves the axis is cut at the plot's edge, not drawn over the tick labels and title.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {createEngine} from '@openisd/design/engine';
import type {SweepParams} from '@openisd/design/engine';
import {buildPlotData, LevelAxis, type Design, type PlotData} from '@openisd/design/chart';
import {ProjectBuilder} from '@openisd/design';
import {drawOne} from '../../src/ui/canvas.js';
import {REFERENCE_AIR} from '../../../design/test/fixtures/referenceAir.js';

const engine = createEngine();

function plot(): PlotData {
  const specs = ProjectBuilder.empty(engine).driver.specs;
  specs.Fs_hz.set(45); specs.Qts.set(0.49); specs.Qes.set(0.57); specs.Qms.set(3.56);
  specs.Vas_m3.set(0.00485); specs.Sd_m2.set(0.0094); specs.Re_ohm.set(3.4); specs.Le_H.set(0.0004);
  specs.Xmax_m.set(0.00925); specs.Pe_W.set(40); specs.Znom_ohm.set(4);
  const drv = specs.sweepDriver();
  const SP: SweepParams = {Vb: 0.00448, eg: 2.83, fmin: 10, fmax: 400, N: 50, filters: [], air: REFERENCE_AIR};
  const curves = engine.simulation.sweep(drv, 0.0004, 'sealed', SP).values!;
  const d: Design = {driver: drv, box: 'sealed', P: {fmin: 10, fmax: 400}, curves, maxCurves: undefined, name: 'a', color: '#4fb0ff'};
  return buildPlotData(engine, 'SPL', 10, 400, d, []).value!;
}

interface Clip { readonly x: number; readonly y: number; readonly w: number; readonly h: number }

/** A 2D context that records where each line point was drawn and the clip in force at the time. */
function recordingCanvas(width: number, height: number) {
  const points: {readonly y: number; readonly clip: Clip | null}[] = [];
  const saved: (Clip | null)[] = [];
  let clip: Clip | null = null, pendingRect: Clip | null = null;
  const own: Record<string, unknown> = {
    save: () => { saved.push(clip); },
    restore: () => { clip = saved.pop() ?? null; },
    beginPath: () => { pendingRect = null; },
    rect: (x: number, y: number, w: number, h: number) => { pendingRect = {x, y, w, h}; },
    clip: () => { clip = pendingRect; },
    moveTo: (_x: number, y: number) => { points.push({y, clip}); },
    lineTo: (_x: number, y: number) => { points.push({y, clip}); },
    measureText: (text: string) => ({width: text.length * 6}),
  };
  const ctx = new Proxy(own, {
    get: (target, key: string) => key in target ? target[key] : () => undefined,
    set: () => true,
  });
  const canvas = new CanvasStub(width, height, ctx);
  if (!isCanvas(canvas)) throw new Error('not a canvas stub');
  return {canvas, points};
}

/** What `drawOne` reads of a canvas. */
class CanvasStub {
  width = 0;
  height = 0;
  readonly parentElement = null;
  constructor(readonly clientWidth: number, readonly clientHeight: number, private readonly ctx: unknown) {}
  getContext(): unknown { return this.ctx; }
}
function isCanvas(candidate: unknown): candidate is HTMLCanvasElement { return candidate instanceof CanvasStub; }

describe('drawOne clips the curves to the plot rectangle', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {devicePixelRatio: 1});
    vi.stubGlobal('getComputedStyle', () => ({getPropertyValue: () => '', fontFamily: 'sans-serif', backgroundColor: '#000'}));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('a curve running above and below a dragged level axis is drawn under a clip of the plot area', () => {
    const auto = plot();
    const ys = auto.series[0].ys.filter(Number.isFinite);
    const mid = (Math.min(...ys) + Math.max(...ys)) / 2;
    // The level axis as dragged with Auto Y off: one dB around the middle of the curve.
    const dragged: PlotData = {...auto, levelAxis: new LevelAxis(mid - 0.5, mid + 0.5, false)};
    const {canvas, points} = recordingCanvas(400, 240);
    const geo = drawOne(canvas, dragged, null, null, null)!;
    const top = geo.m.t, bottom = geo.m.t + geo.ph;
    const outside = points.filter(p => p.y < top - 1 || p.y > bottom + 1);
    expect(outside.length, 'the curve leaves the plot area').toBeGreaterThan(0);
    for (const p of outside) {
      expect(p.clip, `a point at y = ${p.y} is drawn with no clip`).not.toBeNull();
      expect(p.clip!.x).toBe(geo.m.l);
      expect(p.clip!.w).toBe(geo.pw);
      expect(p.clip!.y).toBeGreaterThanOrEqual(top - 1);
      expect(p.clip!.y + p.clip!.h).toBeLessThanOrEqual(bottom + 1);
    }
  });

  it('the clip is lifted again: the grid of the next draw is not clipped', () => {
    const {canvas, points} = recordingCanvas(400, 240);
    drawOne(canvas, plot(), null, null, null);
    expect(points[0]!.clip).toBeNull();
    expect(points.some(p => p.clip !== null)).toBe(true);
    const {canvas: again, points: second} = recordingCanvas(400, 240);
    drawOne(again, plot(), 100, null, null);
    // The crosshair is the last thing drawn, after the curves: it is outside the clip.
    expect(second[second.length - 1]!.clip).toBeNull();
  });
});
