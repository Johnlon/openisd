/**
 * Signal-generator tone — a framework-free Web Audio wrapper behind the
 * "Signal Generator" box.
 *
 * WinISD's Signal Generator emits a real tone from the speakers; this matches that.
 * One oscillator → gain → destination. It is gesture-gated by design — construction
 * touches nothing; the AudioContext is created lazily on the first start() (which a
 * browser only permits from a user action). Frequency is clamped to the audible range,
 * gain is modest, and a short ramp avoids clicks. CSP-safe: no external assets.
 */

import {NumberField} from '@openisd/design/fields';

/**
 * The minimal Web-Audio surface this needs, described as our OWN interfaces rather than
 * `Pick<AudioContext>`. A real `AudioContext` satisfies it structurally, and a test fake
 * satisfies it too — so neither side needs an `as`-cast. (Owning the shape is what avoids
 * the type dodge; casting a fake to `AudioContext` would be lying to the compiler.)
 */
export interface ToneParam {
  value: number;
  setValueAtTime(value: number, when: number): void;
  linearRampToValueAtTime(value: number, when: number): void;
  cancelScheduledValues(when: number): void;
}
/** An audio sink a node can `connect()` to — the gain node, or the context's own output.
 *  Structural and empty-of-requirements on purpose: the generator never reads anything off
 *  its sink, it only hands it to `connect()`. `object` (not `unknown`): a sink is always a
 *  node object, never a primitive, and the type says exactly that much and no more. */
export type ToneSink = object;

export interface ToneOsc {
  type: string;
  frequency: ToneParam;
  connect(dest: ToneSink): void;
  start(): void;
  /** Stop at the given audio-clock time. */
  stop(when: number): void;
  disconnect(): void;
  onended: ((ev: Event) => void) | null;
}
export interface ToneGain {
  gain: ToneParam;
  connect(dest: ToneSink): void;
  disconnect(): void;
}
export interface ToneCtx {
  createOscillator(): ToneOsc;
  createGain(): ToneGain;
  destination: ToneSink;
  currentTime: number;
  state: string;
  resume(): Promise<void>;
}

export interface ToneGenerator {
  /** Start (or restart) the tone at the given frequency. Safe to call when already playing. */
  start(freqHz: number): void;
  /** Update the live frequency without restarting the tone. */
  setFrequency(freqHz: number): void;
  /** Stop and tear down the oscillator. */
  stop(): void;
  /** Resume the existing audio context after the browser suspends it. */
  resume(): void;
  /** Whether a tone is currently sounding. */
  playing(): boolean;
}

const {min: MIN_HZ, max: MAX_HZ} = NumberField.SIGNAL_GENHZ_HZ.limits;
export const DEFAULT_TONE_FREQUENCY = 1000;
const GAIN = 0.15;        // modest — never blast the user
const RAMP = 0.015;       // seconds; short attack/release avoids clicks

export const workingToneFrequency = (f: number): number => {
  if (!Number.isFinite(f)) return MIN_HZ;
  return Math.min(MAX_HZ, Math.max(MIN_HZ, f));
};

export function createToneGenerator(makeCtx: () => ToneCtx = () => new AudioContext()): ToneGenerator {
  let ctx: ToneCtx | null = null;
  let osc: ToneOsc | null = null;
  let gain: ToneGain | null = null;
  let startGeneration = 0;
  let requestedHz = DEFAULT_TONE_FREQUENCY;   // latest frequency asked for, kept while start() is waiting on resume()

  return {
    start(freqHz: number): void {
      if (osc) {
        this.setFrequency(freqHz);
        this.resume();
        return;
      }   // already playing → just retune
      requestedHz = freqHz;
      ctx ??= makeCtx();
      const context = ctx;
      const generation = ++startGeneration;
      const buildOscillator = () => {
        // The user may have unchecked Generate while resume() was pending.
        if (ctx !== context || osc || generation !== startGeneration) return;
        const o = context.createOscillator();
        const g = context.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(workingToneFrequency(requestedHz), context.currentTime);
        g.gain.setValueAtTime(0, context.currentTime);
        g.gain.linearRampToValueAtTime(GAIN, context.currentTime + RAMP);   // fade in
        o.connect(g);
        g.connect(context.destination);
        o.start();
        osc = o; gain = g;
      };
      if (context.state === 'running') buildOscillator();
      else void context.resume().then(buildOscillator).catch(() => undefined);
    },

    setFrequency(freqHz: number): void {
      requestedHz = freqHz;
      if (osc && ctx) {
        const t = ctx.currentTime;
        osc.frequency.cancelScheduledValues(t);
        osc.frequency.setValueAtTime(osc.frequency.value, t);
        osc.frequency.linearRampToValueAtTime(workingToneFrequency(freqHz), t + RAMP);
      }
    },

    resume(): void {
      if (ctx && ctx.state !== 'running') void ctx.resume().catch(() => undefined);
    },

    stop(): void {
      // Invalidate a start whose AudioContext.resume() has not resolved yet, even when
      // there is no oscillator to tear down.
      startGeneration++;
      if (!osc || !ctx || !gain) return;
      const t = ctx.currentTime;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(gain.gain.value, t);
      gain.gain.linearRampToValueAtTime(0, t + RAMP);   // fade out
      // Stop and disconnect only after the fade-out has played.
      const o = osc;
      const g = gain;
      o.onended = () => { o.disconnect(); g.disconnect(); };
      o.stop(t + RAMP);
      osc = null; gain = null;
    },

    playing(): boolean {
      return osc !== null;
    },
  };
}
