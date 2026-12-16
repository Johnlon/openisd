import {CompatSwitch, type OpenISDProject} from '@openisd/design';

export const groups = [
  {name: 'Reproduce WinISD errors', settings: CompatSwitch.BUGS},
  {name: 'WinISD modelling and display options', settings: CompatSwitch.OPTIONS},
];

export type Preset = 'OpenISD' | 'WinISD compatibility';
export const presets: Preset[] = ['OpenISD', 'WinISD compatibility'];

// winisdValue is the shared engine's new-project default for each switch.
function target(setting: CompatSwitch, preset: Preset) {
  return preset === 'WinISD compatibility' || setting.winisdValue;
}

export function currentMode(project: OpenISDProject) {
  return presets.find(preset => CompatSwitch.ALL.every(setting =>
    setting.of(project).value === target(setting, preset))) ?? 'Custom';
}

export function applyMode(project: OpenISDProject, preset: Preset) {
  for (const setting of CompatSwitch.ALL) {
    const field = setting.of(project);
    const value = target(setting, preset);
    if (field.value !== value) field.set(value);
  }
}
