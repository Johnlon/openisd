import {readdirSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {SCREENS} from '../visual/screens.js';

const BASELINES = new URL('../visual/visual.browser.spec.ts-snapshots/', import.meta.url);

describe('committed visual baselines are drawn by the visual browser test', () => {
  it('has a registered screen for every committed baseline', () => {
    const drawn = new Set(SCREENS.map(screen => `${screen.skin.name}-${screen.name}.png`));
    const baselines = readdirSync(BASELINES).filter(file => file.endsWith('.png'));
    const orphaned = baselines.filter(file => !drawn.has(file));

    expect(orphaned, 'each committed PNG must have a visual screen in SCREENS').toEqual([]);
  });
});
