// A passive radiator read from an `.owdr` file: a number field holding text is left blank and
// the reader is told which, the same as a driver's `.owdr` (`OpenISDDriver.readOwdrText`).
import {describe, expect, it} from 'vitest';
import {OpenISDPassiveRadiatorStandalone} from '../../domain/passiveRadiator/openISDPassiveRadiatorStandalone.js';

function radiatorOwdrWithFs(fs: string | number): string {
    const source = OpenISDPassiveRadiatorStandalone.empty();
    source.brand.set('Accuton');
    source.model.set('ASP190');
    source.spec.Fs_hz.set(20);
    source.spec.Xmax_m.set(0.012);
    const text = source.toOwdrText();
    const fsValue = /("Fs_hz": \{[^}]*?"value": )[^,\n}]+/;
    expect(text).toMatch(fsValue);
    return text.replace(fsValue, `$1${JSON.stringify(fs)}`);
}

describe('OpenISDPassiveRadiatorStandalone.readOwdrText', () => {
    it('leaves a number field holding text blank and says so, as a driver import does', () => {
        const read = OpenISDPassiveRadiatorStandalone.readOwdrText(radiatorOwdrWithFs('bananas'));
        if (Array.isArray(read)) throw new Error(read.join('\n'));
        expect(read.radiator.spec.Fs_hz.value).toBeNull();
        expect(read.radiator.spec.Xmax_m.value).toBe(0.012);
        expect(read.notes).toEqual([{
            level: 'warn', field: 'specs.passive-radiator.Fs_hz',
            message: 'specs.passive-radiator.Fs_hz was not a number and was left blank.',
        }]);
    });

    it('has no notes for a file with nothing to blank', () => {
        const read = OpenISDPassiveRadiatorStandalone.readOwdrText(radiatorOwdrWithFs(20));
        if (Array.isArray(read)) throw new Error(read.join('\n'));
        expect(read.radiator.spec.Fs_hz.value).toBe(20);
        expect(read.notes).toEqual([]);
    });
});
