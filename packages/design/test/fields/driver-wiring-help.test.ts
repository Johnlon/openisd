import {describe, expect, it} from 'vitest';
import {DesktopHelp, EnumField, PhoneHelp, PhoneHelpRows} from '../../fields/index.js';

const DRIVER_WIRING_TEXT = "applies when the box has more than one driver. It says whether the drivers are connected to each other in parallel or in series. In parallel, each driver is across the amplifier output and the load is the impedance of one driver divided by the number of drivers (4 × 6.8 Ω → 1.7 Ω). In series, the amplifier's voltage is shared among the drivers and their impedances add up (4 × 6.8 Ω → 27 Ω). Driver wiring changes the impedance, SPL and excursion charts and the effect of Rg. Coil wiring, below, is about the coils inside one driver. Warning: parallel wiring lowers the load; make sure it stays above the lowest impedance your amplifier can drive.";

describe('the Driver wiring help', () => {
  it('shows the exact text in the Placement help on desktop', () => {
    expect(DesktopHelp.PLACEMENT.rows.find(r => r.label === 'Driver wiring')?.text).toBe(DRIVER_WIRING_TEXT);
  });

  it('shows the exact text in the phone Driver tab help, from the one shared row', () => {
    expect(PhoneHelp.DRIVER.rows).toContain(PhoneHelpRows.DRIVER_WIRING);
    expect(PhoneHelp.DRIVER.rows.find(r => r.label === 'Driver wiring')?.text).toBe(DRIVER_WIRING_TEXT);
  });

  it('the setting\'s own description carries the same text after its title', () => {
    const description = EnumField.PROJECT_DRIVERWIRING.description;
    expect(description).toBe('Driver wiring\n' + DRIVER_WIRING_TEXT[0].toUpperCase() + DRIVER_WIRING_TEXT.slice(1));
  });

  it('its worked numbers are the parallel and series loads of 4 drivers of 6.8 Ω', () => {
    expect(6.8 / 4).toBeCloseTo(1.7, 10);
    expect(Math.round(6.8 * 4)).toBe(27);
  });
});
