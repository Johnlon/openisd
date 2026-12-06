import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {createEngine} from '../../engine/Engine.js';
import {WinIsdProjectConverter} from '../../domain/winIsdProjectConverter.js';

const here = dirname(fileURLToPath(import.meta.url));

describe('WinISD import with an impossible port tuning', () => {
  it('keeps the stated tuning and warns when the saved port length cannot be calculated from it', () => {
    const fixture = readFileSync(join(here, '..', 'winisd', 'fixtures', 'vented-w5-tlports.wpr'), 'utf8');
    const text = fixture.replace('Fr=38.0\n', 'Fr=1000\n');
    expect(text).not.toBe(fixture);

    const {value, errors} = new WinIsdProjectConverter(createEngine()).winIsdProjectToOpenIsdProject(text);
    if (value === null) throw new Error(errors.map(error => error.message).join('; '));

    expect(value.box.vented.tuning_goal_hz.value).toBe(1000);
    expect(value.box.vented.tuning_goal_hz.entered).toBe(true);
    // The .wpr file states this port length (len=0.3693294561775361); it must be kept exactly.
    expect(value.box.vented.vent.length_m.value).toBe(0.3693294561775361);
    expect(errors).toContainEqual(expect.objectContaining({
      level: 'warn', field: 'VentRear Fr',
      message: '1000 Hz cannot determine a positive port length; the stated tuning and saved port length were kept.',
    }));
  });
});
