/**
 * "Chart from Fs, Vas, Qms (WinISD's way)" is retired: one chart route for every project. A project opened from a
 * WinISD file must not bring the retired option back: its saved text does not carry it, and the project draws the
 * same whichever value an older save of it held. Replaces wpr-opens-unticked.test.ts, which checked the option
 * was off after a WinISD import while the option still existed.
 */
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import type {FrequencyGrid} from '../../domain/box/frequencyGrid.js';
import {OpenISDProject} from '../../domain/project/openISDProject.js';
import {WinIsdProjectConverter} from '../../domain/winIsdProjectConverter.js';
import {createEngine} from '../../engine/Engine.js';

const FIXTURES = join(dirname(fileURLToPath(import.meta.url)), 'fixtures');
const GRID: FrequencyGrid = {fmin: 10, fmax: 500, N: 60};
const RETIRED = 'winisdChartFromFsVasQms';

describe('a project opened from a WinISD file is unaffected by the retired chart option', () => {
  for (const wpr of ['sealed-w5-isobarik', 'vented-w5-tl0-ql1e6-qp15']) {
    it(`${wpr}.wpr saves without the option and draws the same with either old value of it`, () => {
      const engine = createEngine();
      const {value: imported, errors} = new WinIsdProjectConverter(engine).winIsdProjectToOpenIsdProject(readFileSync(join(FIXTURES, `${wpr}.wpr`), 'utf8'));
      if (imported === null) throw new Error('winIsdProjectToOpenIsdProject returned problems: ' + JSON.stringify(errors));
      const text = imported.toOwprText();
      expect(text).not.toContain(RETIRED);

      const drawn = imported.sweep(GRID).values;
      expect(drawn).not.toBeNull();
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed !== 'object' || parsed === null || !('saved' in parsed)) throw new Error('saved project text has no saved part');
      const saved = parsed.saved;
      if (typeof saved !== 'object' || saved === null || !('advanced' in saved) || typeof saved.advanced !== 'object') throw new Error('saved project text has no advanced part');
      for (const oldValue of [true, false]) {
        const older = JSON.stringify({...parsed, saved: {...saved, advanced: {...saved.advanced, [RETIRED]: oldValue}}});
        const reopened = OpenISDProject.fromOwprText(older, engine);
        if (Array.isArray(reopened)) throw new Error(reopened.join('; '));
        expect(reopened.sweep(GRID).values, `${RETIRED}: ${String(oldValue)}`).toEqual(drawn);
        expect(reopened.toOwprText()).not.toContain(RETIRED);
      }
    });
  }
});
