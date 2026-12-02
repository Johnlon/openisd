import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {desktopProblemField, mobileProblemField} from '../../src/logic/problemDestination.js';

const source = (path: string): string => readFileSync(new URL(`../../src/${path}`, import.meta.url), 'utf8');

describe('problem destinations name boxes that exist', () => {
  it('the desktop air density box is the one the Advanced tab renders', () => {
    const id = desktopProblemField({area: 'advanced', field: 'airDensity'}, 1);
    expect(id).toBe('og-air-air-density');
    expect(source('ui/shells/original/OriginalShell.vue')).toContain(`input-id="${id}"`);
  });

  it('every Advanced box id is rendered by its shell', () => {
    const desktop = source('ui/shells/original/OriginalShell.vue');
    const phone = source('ui/shells/mobile/MobileAdvancedTab.vue');
    for (const field of ['temperature', 'humidity', 'pressure', 'soundSpeed', 'airDensity']) {
      expect(desktop).toContain(`input-id="${desktopProblemField({area: 'advanced', field}, 1)}"`);
      expect(phone).toContain(`input-id="${mobileProblemField({area: 'advanced', field})}"`);
    }
  });
});
