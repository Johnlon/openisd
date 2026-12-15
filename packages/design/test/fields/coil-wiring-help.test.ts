import {describe, expect, it} from 'vitest';
import {DesktopHelp, EnumField, PhoneHelp, PhoneHelpRows} from '../../fields/index.js';

const COIL_WIRING_TEXT = "some drivers have more than one voice coil. This setting says how those coils are connected to each other: in series (one after the other) or in parallel (side by side). Warning: wiring the coils in parallel also lowers the load the amplifier sees. If that differs from how the maker measured the driver, the calculations use the figures for your wiring (for 2 coils, Series gives Re, Le and nominal impedance ×4 and BL ×2 compared with Parallel; Fs, Q, Vas and Mms do not change). The driver's own figures are never changed. It can be changed only for a driver with 2 or more coils whose measured wiring is stated.";

describe('the two Coil wiring helps', () => {
  const driver = EnumField.VCCON.description;
  const project = EnumField.PROJECT_VCCON.description;

  it('are different texts under the same label', () => {
    expect(EnumField.VCCON.label).toBe('Coil wiring');
    expect(EnumField.PROJECT_VCCON.label).toBe('Coil wiring');
    expect(driver).not.toBe(project);
  });

  it('the driver\'s names the measuring and says it changes no figure and may stay Not stated', () => {
    expect(driver).toMatch(/when the maker measured this driver/);
    expect(driver).toMatch(/what the published Re and BL mean/);
    expect(driver).toMatch(/changes no figure/);
    expect(driver).toMatch(/Not stated/);
    expect(driver).not.toMatch(/in this project/);
  });

  it('the project help explains series and parallel, the calculations, and when the setting applies', () => {
    expect(project).toContain(COIL_WIRING_TEXT[0].toUpperCase() + COIL_WIRING_TEXT.slice(1));
    expect(project).toMatch(/the calculations use the figures for your wiring/);
    expect(project).toMatch(/Series gives Re, Le and nominal impedance ×4 and BL ×2 compared with Parallel; Fs, Q, Vas and Mms do not change/);
    expect(project).toMatch(/figures are never changed/);
    expect(project).toMatch(/can be changed only for a driver with 2 or more coils whose measured wiring is stated/);
    // The desktop shows it greyed for other drivers (rulings, QO942.c88-c90): the help never says it is shown only then.
    expect(project).not.toMatch(/Shown only/);
    expect(project).not.toMatch(/when the maker measured/);
  });

  it('the project setting\'s description is headed just "Coil wiring", like Driver wiring\'s', () => {
    expect(project.split('\n')[0]).toBe('Coil wiring');
    expect(project).not.toMatch(/how you wire it/);
  });

  it('shows the exact Coil wiring text in Placement help', () => {
    expect(DesktopHelp.PLACEMENT.rows.find(r => r.label === 'Coil wiring')?.text).toBe(COIL_WIRING_TEXT);
  });

  it('the Driver tab help rows (phone and desktop) carry the project text, the editor help the driver text', () => {
    const body = (text: string) => text.slice(text.indexOf('\n') + 1);
    expect(PhoneHelpRows.COIL_WIRING.label).toBe('Coil wiring');
    expect(PhoneHelpRows.COIL_WIRING.text).toBe(COIL_WIRING_TEXT);
    expect(PhoneHelpRows.COIL_WIRING.text).toBe(body(project).charAt(0).toLowerCase() + body(project).slice(1));
    expect(PhoneHelp.DRIVER.rows).toContain(PhoneHelpRows.COIL_WIRING);
    expect(PhoneHelp.EDITOR_MISCELLANEOUS.rows.map(r => r.text).join(' ')).toContain('how the voice coils were wired when the maker measured this driver');
    expect(body(project).length).toBeGreaterThan(40);
  });
});

describe('the Driver wiring help (ticket 519)', () => {
  it('the ? sheets (phone and desktop) carry the approved registry text, word for word', () => {
    const body = EnumField.PROJECT_DRIVERWIRING.description.slice(EnumField.PROJECT_DRIVERWIRING.description.indexOf('\n') + 1);
    expect(PhoneHelpRows.DRIVER_WIRING.text.toLowerCase()).toBe(body.toLowerCase());
    expect(PhoneHelp.DRIVER.rows).toContain(PhoneHelpRows.DRIVER_WIRING);
    expect(DesktopHelp.PLACEMENT.rows).toContain(PhoneHelpRows.DRIVER_WIRING);
  });

  it('gives the 4 x 6.8 ohm example: Parallel 1.7 ohm, Series 27 ohm (the app shows 1.71 and 27.3)', () => {
    expect(PhoneHelpRows.DRIVER_WIRING.text).toContain('(4 × 6.8 Ω → 1.7 Ω)');
    expect(PhoneHelpRows.DRIVER_WIRING.text).toContain('(4 × 6.8 Ω → 27 Ω)');
  });
});

describe('the phone Driver help lists Driver wiring only when its caption is on screen (T882)', () => {
  it('a single-coil/1-driver project drops the Driver wiring row; 2 or more drivers keep it', () => {
    expect(PhoneHelp.driver(true).rows.map(r => r.label)).toEqual(['Select driver', 'Edit', 'Drivers', 'Iso-Barik', 'Driver wiring', 'Coil wiring']);
    expect(PhoneHelp.driver(false).rows.map(r => r.label)).toEqual(['Select driver', 'Edit', 'Drivers', 'Iso-Barik', 'Coil wiring']);
  });
});
