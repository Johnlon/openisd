// A driver or passive radiator read from an `.owdr` file whose number overflows (`1e999`, which
// JSON.parse reads as Infinity) in a field that holds finite numbers only: the field is left
// blank with the same note as any other malformed number, not the whole file refused.
import {describe, expect, it} from 'vitest';
import {OpenISDDriver} from '../../domain/driver/openISDDriver.js';
import {OpenISDPassiveRadiatorStandalone} from '../../domain/passiveRadiator/openISDPassiveRadiatorStandalone.js';
import {blankInvalidNumbers} from '../../domain/schemaRepair.js';
import {openISDDeviceJsonSchema} from '../../domain/openisdSchema.js';
import {createEngine} from '../../engine/Engine.js';

const engine = createEngine();

/** `.owdr` text whose `Fs_hz` value is the literal `literal`, written straight into the JSON. */
function withFsLiteral(owdrText: string, literal: string): string {
    const fsValue = /("Fs_hz": \{[^}]*?"value": )[^,\n}]+/;
    expect(owdrText).toMatch(fsValue);
    return owdrText.replace(fsValue, `$1${literal}`);
}

function driverOwdr(literal: string): string {
    const driver = OpenISDDriver.empty(engine);
    driver.brand.set('Fixture');
    driver.model.set('Overflow');
    driver.specs.Fs_hz.set(30);
    driver.specs.Re_ohm.set(5.6);
    return withFsLiteral(driver.toOwdrText(), literal);
}

describe('an .owdr number that overflows', () => {
    it('is left blank in a driver, with the not-a-number note, and the rest of the file kept', () => {
        const read = OpenISDDriver.readOwdrText(driverOwdr('1e999'), engine);
        if (Array.isArray(read)) throw new Error(`refused: ${read.join('; ')}`);
        expect(read.driver.specs.Fs_hz.value).toBeNull();
        expect(read.driver.specs.Re_ohm.value).toBe(5.6);
        expect(read.notes).toEqual([{
            level: 'warn', field: 'specs.woofer.Fs_hz',
            message: 'specs.woofer.Fs_hz was not a number and was left blank.',
        }]);
    });

    it('is left blank in a driver when negative too', () => {
        const read = OpenISDDriver.readOwdrText(driverOwdr('-1e999'), engine);
        if (Array.isArray(read)) throw new Error(`refused: ${read.join('; ')}`);
        expect(read.driver.specs.Fs_hz.value).toBeNull();
        expect(read.notes.map(n => n.field)).toEqual(['specs.woofer.Fs_hz']);
    });

    it('is left blank in a passive radiator, with the same note', () => {
        const radiator = OpenISDPassiveRadiatorStandalone.empty();
        radiator.model.set('Overflow PR');
        radiator.spec.Fs_hz.set(20);
        const read = OpenISDPassiveRadiatorStandalone.readOwdrText(withFsLiteral(radiator.toOwdrText(), '1e999'));
        if (Array.isArray(read)) throw new Error(`refused: ${read.join('; ')}`);
        expect(read.radiator.spec.Fs_hz.value).toBeNull();
        expect(read.notes.map(n => n.message)).toEqual(['specs.passive-radiator.Fs_hz was not a number and was left blank.']);
    });

    it('is blanked by blankInvalidNumbers, which leaves a finite number it does not fault alone', () => {
        const empty = OpenISDDriver.empty(engine).toOpenIsdDeviceJson();
        const record = {...empty, specs: {...empty.specs, woofer: {
            ...empty.specs.woofer, Fs_hz: {state: 'E', value: Infinity}, Re_ohm: {state: 'E', value: 5.6},
        }}};
        const {value, blanked} = blankInvalidNumbers(openISDDeviceJsonSchema, record, () => false);
        expect(blanked).toEqual([['specs', 'woofer', 'Fs_hz']]);
        expect(JSON.stringify(value)).toContain('"Re_ohm":{"state":"E","value":5.6}');
    });
});
