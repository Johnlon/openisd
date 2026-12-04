import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';

const source = readFileSync(fileURLToPath(new URL('../../src/ui/shells/mobile/filters/PassFields.vue', import.meta.url)), 'utf8');

describe('phone pass order field', () => {
  it('uses the same family-specific limits and spin rule as desktop', () => {
    expect(source).toMatch(/:min="entry\.limits\.min"/);
    expect(source).toMatch(/:max="entry\.limits\.max"/);
    expect(source).toMatch(/:spin="entry\.spin"/);
  });
});
