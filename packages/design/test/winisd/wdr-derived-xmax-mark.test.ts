/**
 * A solver-worked-out Xmax is written to the `.wdr` marked calculated (C), the same mark `openisd.json` gives it.
 * Wavecor WF166TU01 prints no Xmax; the engine works it out from the printed geometry.
 */
import {describe, expect, it} from 'vitest';
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createEngine} from '../../engine/Engine.js';
import {DriverRecordConverter} from '../../domain/driverRecordConverter.js';

const XMAX_SLOT = 9;

describe('derived Xmax in the .wdr', () => {
  it('is marked C in ParState, as openisd.json marks it', () => {
    const text = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'openisd', 'wf166tu01.driver.json'), 'utf8');
    const out = new DriverRecordConverter(createEngine()).driverYmlToOpenisdAndWdr(text);
    expect(out.wdr).not.toBeNull();
    const record: unknown = JSON.parse(out.openisd ?? 'null');
    expect(record).toMatchObject({specs: {woofer: {Xmax_m: {state: 'C'}}}});
    const parState = /^ParState=(.*?)\r?$/m.exec(out.wdr ?? '')?.[1] ?? '';
    expect(parState[XMAX_SLOT]).toBe('C');
  });
});
