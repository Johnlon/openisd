import {describe, expect, it} from 'vitest';
import {readFileSync} from 'node:fs';
import {RULING_RE} from '../../../../scripts/dqRatchet.mjs';

// The data-quality gate takes the owner's ruling as a tracker task (TASK-n) or a legacy QO number.
describe('dqRatchet ruling id', () => {
  it('accepts a TASK number and a QO number, and nothing else', () => {
    expect(RULING_RE.test('TASK-2766')).toBe(true);
    expect(RULING_RE.test('QO1234')).toBe(true);
    expect(RULING_RE.test('task-2766')).toBe(false);
    expect(RULING_RE.test('TASK-')).toBe(false);
    expect(RULING_RE.test('JD-257')).toBe(false);
  });
  it('sync-driver-snapshot.sh accepts the same ids', () => {
    const sh = readFileSync(new URL('../../../../scripts/sync-driver-snapshot.sh', import.meta.url), 'utf8');
    expect(sh).toContain('[[ "$DQ_RULING" =~ ^(QO[0-9]+|TASK-[0-9]+)$ ]]');
  });
});
