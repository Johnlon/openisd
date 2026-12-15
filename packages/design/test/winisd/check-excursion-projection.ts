/** Read-only bridge check. Pass pairs of a corpus directory and its expected file count. */
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import '../../winisd/bridge.js';
import {driverDeviceJsonSchema, radiatorDeviceJsonSchema} from '../../domain/openisdSchema.js';
import {parseBridgeProjectionResult} from './bridge-projection-result.js';

const args = process.argv.slice(2);
if (args.length === 0 || args.length % 2 !== 0) {
  throw new Error('Pass a corpus directory and expected file count for each corpus');
}

for (let index = 0; index < args.length; index += 2) {
  const directory = args[index];
  const expected = Number(args[index + 1]);
  const files = readdirSync(directory, {withFileTypes: true})
    .filter(entry => entry.isDirectory())
    .flatMap(entry => {
      const subdirectory = join(directory, entry.name);
      return readdirSync(subdirectory).includes('driver.json') ? [join(subdirectory, 'driver.json')] : [];
    })
    .sort();
  const conventions = {
    Xmax_convention: {E: 0, N: 0, other: 0},
    Xlim_convention: {E: 0, N: 0, other: 0},
  };
  const refused: {file: string; reasons: string[]}[] = [];
  for (const file of files) {
    try {
      const result = parseBridgeProjectionResult(globalThis.driverYmlToOpenisdAndWdr(readFileSync(file, 'utf8')));
      const reasons = result.errors.filter(error => error.level === 'error')
        .map(error => `${error.field}: ${error.message}`);
      if (result.openisd === null) reasons.push('No OpenISD projection');
      if (reasons.length > 0 || result.openisd === null) {
        refused.push({file, reasons});
        continue;
      }
      const record: unknown = JSON.parse(Buffer.from(result.openisd, 'base64').toString('utf8'));
      const driver = driverDeviceJsonSchema.safeParse(record);
      const device = driver.success ? driver : radiatorDeviceJsonSchema.safeParse(record);
      if (!device.success) {
        refused.push({file, reasons: device.error.issues.map(issue => `${issue.path.join('.')}: ${issue.message}`)});
        continue;
      }
      if (driver.success && result.wdr === null) {
        refused.push({file, reasons: ['No WinISD projection for driver']});
        continue;
      }
      for (const section of Object.values(device.data.specs)) {
        if (!section) continue;
        for (const key of ['Xmax_convention', 'Xlim_convention'] as const) {
          const state = section[key]?.state;
          if (state !== undefined) conventions[key][state === 'E' || state === 'N' ? state : 'other']++;
        }
      }
    } catch (error) {
      refused.push({file, reasons: [String(error)]});
    }
  }

  console.log(JSON.stringify({
    directory, expected, found: files.length, projected: files.length - refused.length,
    refused: refused.length, conventions, refusals: refused,
  }, null, 2));
  if (files.length !== expected || refused.length > 0) process.exitCode = 1;
}
