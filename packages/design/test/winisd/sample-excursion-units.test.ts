import {describe, it, expect} from 'vitest';
import {readdirSync, readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';

// The shipped WinISD samples (docs/samples) store every length in metres, as WinISD writes it: the driver's Vd is
// Sd x Xmax, and a passive radiator's Xmax is metres too (the WinISD-made golden stores this radiator's 19 mm as 0.019).
// A sample that stored millimetres (Xmax=14.7, Xmax=19) opened as a 14.7 m or 19 m limit (TASK-2287, TASK-2683).
const here = dirname(fileURLToPath(import.meta.url));
const SAMPLES = join(here, '..', '..', '..', '..', 'docs', 'samples');

function section(text: string, name: string): Map<string, number> {
  const out = new Map<string, number>();
  let inside = false;
  for (const line of text.split(/\r?\n/)) {
    const head = /^\[(.+)\]$/.exec(line);
    if (head) { inside = head[1] === name; continue; }
    const kv = /^([^=]+)=(.*)$/.exec(line);
    if (inside && kv) out.set(kv[1], Number(kv[2]));
  }
  return out;
}

const samples = readdirSync(SAMPLES).filter(f => f.endsWith('.wpr')).sort();

describe('shipped WinISD samples store excursion limits in metres', () => {
  it('there are samples to check', () => expect(samples.length).toBeGreaterThan(0));
  for (const file of samples) {
    const text = readFileSync(join(SAMPLES, file), 'utf8');
    it(`${file}: the driver's Xmax agrees with its own Vd = Sd x Xmax`, () => {
      const driver = section(text, 'Driver');
      const [xmax, sd, vd] = ['Xmax', 'Sd', 'Vd'].map(k => driver.get(k));
      expect(xmax, 'Xmax present').toBeTypeOf('number');
      expect(xmax!, 'Xmax is metres: below 0.1 m').toBeLessThan(0.1);
      // A millimetre slip is a factor of 1000; WinISD's own rounding of Vd is a few percent at most.
      if (sd && vd) expect(Math.abs(Math.log10(sd * xmax! / vd)), 'Sd x Xmax is within a factor of 2 of Vd').toBeLessThan(Math.log10(2));
    });
    const radiator = section(text, 'PassiveRadiator');
    if (radiator.has('Xmax')) {
      it(`${file}: the passive radiator's Xmax is metres`, () => {
        expect(radiator.get('Xmax')!).toBeGreaterThan(0);
        expect(radiator.get('Xmax')!, 'below 0.1 m').toBeLessThan(0.1);
      });
    }
  }
});
