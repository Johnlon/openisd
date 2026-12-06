/**
 * The chart cursor reads every curve at the cursor frequency. A compare overlay swept on a different
 * grid (other number of points, other lower limit) is read at its own nearest sample, not at the
 * focused curve's sample number.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {ChartLayout, FrequencyAxis, LevelAxis, type PlotData, type Series} from '@openisd/design/chart';
import {drawOne} from '../../src/ui/canvas.js';

function grid(fmin: number, fmax: number, intervals: number): number[] {
  return Array.from({length: intervals + 1}, (_, i) => fmin * (fmax / fmin) ** (i / intervals));
}
/** A level that is a known function of frequency, so the right reading is easy to state. */
const level = (f: number): number => 20 * Math.log10(f);

function series(name: string, xs: number[], current: boolean): Series {
  return {xs, ys: xs.map(level), color: '#fff', name, ...(current ? {current: true} : {})};
}
function plot(all: Series[]): PlotData {
  return {
    series: all, ymin: 0, ymax: 80, logy: false, unit: 'dB', fmin: 10, fmax: 1000,
    freqAxis: new FrequencyAxis(10, 1000), levelAxis: new LevelAxis(0, 80, false),
    rolloffs: [], layout: ChartLayout.CHART,
  };
}

class CanvasStub {
  width = 0;
  height = 0;
  readonly parentElement = null;
  constructor(readonly clientWidth: number, readonly clientHeight: number, private readonly ctx: unknown) {}
  getContext(): unknown { return this.ctx; }
}
function isCanvas(candidate: unknown): candidate is HTMLCanvasElement { return candidate instanceof CanvasStub; }

class ReadoutStub {
  readonly style = {display: 'block'};
  readonly ownerDocument = {createElement: () => ({style: {color: ''}, textContent: ''})};
  replaceChildren(): void { /* the content is not under test */ }
}
function isElement(candidate: unknown): candidate is HTMLElement { return candidate instanceof ReadoutStub; }

function dotsOf(cursorF: number, all: Series[]): {dots: {x: number; y: number}[]; X: (f: number) => number; Y: (v: number) => number} {
  const dots: {x: number; y: number}[] = [];
  const own: Record<string, unknown> = {
    arc: (x: number, y: number) => { dots.push({x, y}); },
    measureText: (text: string) => ({width: text.length * 6}),
  };
  const ctx = new Proxy(own, {get: (t, k: string) => k in t ? t[k] : () => undefined, set: () => true});
  const canvas = new CanvasStub(400, 240, ctx);
  if (!isCanvas(canvas)) throw new Error('not a canvas stub');
  const geo = drawOne(canvas, plot(all), cursorF, null, null)!;
  return {dots, X: geo.X, Y: geo.Y};
}

describe('chart cursor on compare overlays with their own sample grid', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {devicePixelRatio: 1});
    vi.stubGlobal('getComputedStyle', () => ({getPropertyValue: () => '', fontFamily: 'sans-serif', backgroundColor: '#000'}));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('a 200-interval overlay under a 100-interval focused curve is read at the cursor frequency', () => {
    const focused = series('focused', grid(10, 1000, 100), true);
    const overlay = series('overlay', grid(10, 1000, 200), false);
    const {dots, X, Y} = dotsOf(100, [focused, overlay]);
    expect(dots).toHaveLength(2);
    // Both curves are 40 dB at 100 Hz; the focused grid's sample 50 is 31.6 Hz, 30 dB.
    expect(dots[0]!.y).toBeCloseTo(Y(40), 6);
    expect(dots[1]!.x).toBeCloseTo(X(100), 6);
    expect(dots[1]!.y).toBeCloseTo(Y(40), 6);
  });

  it('an overlay whose own range starts higher has no dot left of its range', () => {
    const focused = series('focused', grid(10, 1000, 100), true);
    const overlay = series('overlay', grid(50, 1000, 100), false);
    const {dots} = dotsOf(20, [focused, overlay]);
    expect(dots).toHaveLength(1);
  });
});

describe('the measurement box when the chart cannot be drawn', () => {
  it('a readout shown for an earlier curve is hidden when there is no plot, and shown again for a valid one', () => {
    vi.stubGlobal('window', {devicePixelRatio: 1});
    vi.stubGlobal('getComputedStyle', () => ({getPropertyValue: () => '', fontFamily: 'sans-serif', backgroundColor: '#000'}));
    const own: Record<string, unknown> = {measureText: (text: string) => ({width: text.length * 6})};
    const ctx = new Proxy(own, {get: (t, k: string) => k in t ? t[k] : () => undefined, set: () => true});
    const canvas = new CanvasStub(400, 240, ctx);
    if (!isCanvas(canvas)) throw new Error('not a canvas stub');
    const readout = new ReadoutStub();
    const box = readout;
    if (!isElement(box)) throw new Error('not an element stub');
    drawOne(canvas, null, 100, box, null);
    expect(readout.style.display).toBe('none');
    drawOne(canvas, plot([series('focused', grid(10, 1000, 100), true)]), 100, box, null);
    expect(readout.style.display).toBe('block');
    vi.unstubAllGlobals();
  });
});
