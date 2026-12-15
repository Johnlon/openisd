import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import config from '../../playwright.config.js';

const repo = fileURLToPath(new URL('../../', import.meta.url));
const out = process.env.OPENISD_VISUAL_OUTPUT;
if (!out) throw new Error('OPENISD_VISUAL_OUTPUT is required');

export default {
  ...config,
  testDir: join(repo, 'packages/ui/test'),
  snapshotPathTemplate: join(out, 'references', '{arg}{ext}'),
  reporter: [
    ['list'],
    ['json', {outputFile: join(out, 'test-results.json')}],
    [join(repo, 'scripts/test-reporters/no-skips-playwright.js')],
  ],
  webServer: {...config.webServer, cwd: repo},
};
