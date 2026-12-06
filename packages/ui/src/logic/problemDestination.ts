import type {ProjectProblemDestination} from '@openisd/design';

/** The loss box of a chamber (`prefix` names the skin): undefined when the destination is not a box loss. */
function lossesFieldId(destination: ProjectProblemDestination, prefix: string): string | null | undefined {
  if (destination.area !== 'box' || !destination.field.startsWith('losses.')) return undefined;
  const [, chamber, loss] = destination.field.split('.');
  return chamber && loss ? `${prefix}-losses-${chamber}-${loss.toLowerCase()}` : null;
}

/** The port and its figure of an enclosure destination; null when it names no known port. */
function enclosurePortField(destination: ProjectProblemDestination): {port: string; field: string} | null {
  if (destination.area !== 'enclosure') return null;
  const [port, field] = destination.field.split('.');
  if (!port || !field || !['Vent', 'Rear', 'Front', 'Intra'].includes(port)) return null;
  return {port, field};
}

/** The desktop field corresponding to a project problem. */
export function desktopProblemField(destination: ProjectProblemDestination, portCount: number): string | null {
  const ids: Record<string, string> = {
    'box.volume': 'og-box-volume', 'box.frontVolume': 'og-front-volume',
    'box.ventTuning': 'og-fb-target', 'box.frontTuning': 'og-ffc-target', 'box.rearTuning': 'og-rear-tuning',
    'box.resonance': 'og-box-resonance', 'box.qtc': 'og-box-qtc', 'enclosure.count': 'og-pr-count',
    'enclosure.tuning': 'og-pr-fp', 'enclosure.addedMass': 'og-pr-madd',
    'driver.project.nDrivers': 'og-ndrivers', 'driver.project.addedMass': 'og-driver-added-mass',
    'driver.project.vcTempRise': 'og-coil-temperature-rise', 'enclosure.velocityLimit': 'og-vent-velocity-limit', 'signal.power': 'og-signal-power',
    'signal.voltage': 'og-signal-voltage', 'signal.resistance': 'og-signal-resistance',
    'advanced.temperature': 'og-air-temperature', 'advanced.humidity': 'og-air-humidity',
    'advanced.pressure': 'og-air-pressure', 'advanced.soundSpeed': 'og-air-sound-speed',
    'advanced.airDensity': 'og-air-air-density',
  };
  const direct = ids[`${destination.area}.${destination.field}`];
  if (direct) return direct;
  const losses = lossesFieldId(destination, 'og');
  if (losses !== undefined) return losses;
  const portField = enclosurePortField(destination);
  if (portField === null) return null;
  const {port, field} = portField;
  const suffix = port.toLowerCase();
  if (field === 'tuning') return portCount === 1 ? 'og-vent-fb-target' : `og-vent-tuning-${suffix}`;
  if (field === 'length_m') return portCount === 1 ? 'og-vent-length' : `og-vent-length-${suffix}`;
  if (field === 'count') return portCount === 1 ? 'vent-count' : `og-vent-count-${suffix}`;
  const dimensions: Record<string, string> = {diameter_m: 'diameter', width_m: 'width', height_m: 'height'};
  return dimensions[field] ? `og-vent-${dimensions[field]}-${suffix}` : null;
}

/** The phone field corresponding to a project problem. */
export function mobileProblemField(destination: ProjectProblemDestination): string | null {
  const ids: Record<string, string> = {
    'box.volume': 'mob-box-volume', 'box.frontVolume': 'mob-front-volume', 'box.rearTuning': 'mob-vent-rear-tuning',
    'box.resonance': 'mob-box-resonance', 'box.qtc': 'mob-box-qtc', 'enclosure.velocityLimit': 'mob-vent-velocity-limit',
    'enclosure.count': 'mob-pr-count', 'enclosure.tuning': 'mob-pr-fp', 'enclosure.addedMass': 'mob-pr-madd', 'driver.project.nDrivers': 'mob-n-drivers',
    'signal.power': 'mob-signal-power', 'signal.voltage': 'mob-signal-voltage',
    'signal.resistance': 'mob-signal-resistance', 'advanced.temperature': 'mob-air-temperature',
    'advanced.humidity': 'mob-air-humidity', 'advanced.pressure': 'mob-air-pressure',
    'advanced.soundSpeed': 'mob-air-sound-speed', 'advanced.airDensity': 'mob-air-air-density',
  };
  const direct = ids[`${destination.area}.${destination.field}`];
  if (direct) return direct;
  const losses = lossesFieldId(destination, 'mob');
  if (losses !== undefined) return losses;
  const portField = enclosurePortField(destination);
  if (portField === null) return null;
  const {port, field} = portField;
  return `mob-vent-${port.toLowerCase()}-${field}`;
}

/** The engine key a passive-radiator refusal is filed under (the radiator's figures refused as unusable). */
export const RADIATOR_REFUSAL_FIELD = 'prMmd_kg';

const RADIATOR_BOX_SUFFIX: Readonly<Record<string, string>> = {
  Vas_m3: 'vas', Qms: 'qms', Fs_hz: 'fs', Sd_m2: 'sd', Mms_kg: 'mms', Cms_m_per_N: 'cms', Rms_kg_per_s: 'rms', Xmax_m: 'xmax',
};

/** The radiator figure's box: on the desktop Passive Radiator tab, on the phone in the radiator editor; null for an unknown figure. */
export function radiatorFigureBoxId(key: string, onPhone: boolean): string | null {
  const suffix = RADIATOR_BOX_SUFFIX[key];
  return suffix === undefined ? null : `${onPhone ? 'pr-editor' : 'og-pr'}-${suffix}`;
}
