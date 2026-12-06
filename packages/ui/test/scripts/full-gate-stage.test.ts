/**
 * The full gate. `scripts/test.sh` with no arguments runs the unit suite, the worker's node:test files, every
 * scripts/ *.test.sh, then the browser suite;
 * `scripts/test-browser.sh` runs the browser suite once with no retry of its own (a flaky spec is
 * a red). Both run here from a temp copy beside fake collaborators, so no browser starts.
 */
import {describe, it, onTestFinished} from 'vitest';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';

const ROOT = join(fileURLToPath(import.meta.url), '..', '..', '..', '..', '..');

function tempDir(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'pre-push-stage-test-')));
  onTestFinished(() => rmSync(dir, {recursive: true, force: true}));
  return dir;
}

function lines(file: string): string[] {
  try {
    return readFileSync(file, 'utf8').split('\n').filter(l => l !== '');
  } catch {
    return [];
  }
}

describe('scripts/test.sh full gate', () => {
  it('runs the unit suite, the worker and shell tests, then the browser suite, and is red when any is red', () => {
    const dir = tempDir();
    const events = join(dir, 'events');
    mkdirSync(join(dir, 'scripts'), {recursive: true});
    copyFileSync(join(ROOT, 'scripts', 'test.sh'), join(dir, 'scripts', 'test.sh'));
    writeFileSync(join(dir, 'scripts', 'quiet-test.sh'), `#!/usr/bin/env bash\necho "quiet $*" >> '${events}'\n`);
    writeFileSync(join(dir, 'scripts', 'test-browser.sh'), `#!/usr/bin/env bash\necho "browser" >> '${events}'\nexit 3\n`);
    // No test file is left to run by hand: the worker's node:test files and every scripts/ *.test.sh run too.
    mkdirSync(join(dir, 'cloudflare', 'announcements', 'test'), {recursive: true});
    writeFileSync(join(dir, 'cloudflare', 'announcements', 'test', 'worker.test.mjs'), '');
    mkdirSync(join(dir, 'scripts', 'test'), {recursive: true});
    writeFileSync(join(dir, 'scripts', 'test', 'a.test.sh'), '');
    const done = spawnSync('bash', [join(dir, 'scripts', 'test.sh')], {
      cwd: dir, env: {...process.env, OPENISD_FULL_GATE: '1', OPENISD_RUNTIME_DIR: join(dir, 'runtime')}, encoding: 'utf8',
    });
    assert.equal(done.status, 1, done.stderr);
    assert.deepEqual(lines(events), [
      'quiet npx vitest run',
      'quiet node --test cloudflare/announcements/test/worker.test.mjs',
      'quiet bash scripts/test/a.test.sh',
      'browser',
    ]);
    assert.match(done.stdout, /SPEC END cloudflare\/announcements\/test\/worker\.test\.mjs status=passed/);
    assert.match(done.stdout, /SPEC END scripts\/test\/a\.test\.sh status=passed/);
  });
});

describe('scripts/test-browser.sh', () => {
  it('runs a failing playwright suite once and returns its exit code', () => {
    const dir = tempDir();
    const events = join(dir, 'events');
    const bin = join(dir, 'bin');
    mkdirSync(join(dir, 'scripts', 'lib'), {recursive: true});
    mkdirSync(bin);
    copyFileSync(join(ROOT, 'scripts', 'lib', 'ts-log.sh'), join(dir, 'scripts', 'lib', 'ts-log.sh'));
    for (const name of ['test-browser.sh', 'test-concurrency.sh']) {
      copyFileSync(join(ROOT, 'scripts', name), join(dir, 'scripts', name));
    }
    // Never the real kill-http.sh: this copy's port reservation is a scratch one, so the port it is given
    // can be a live run's (4100), and the real script killed that run's server mid-suite (17 Oct 2026).
    writeFileSync(join(dir, 'scripts', 'kill-http.sh'), `#!/usr/bin/env bash\necho "kill-http $*" >> '${events}'\n`);
    // The build before Playwright (T489) is recorded, not run: the real one is a full vite build.
    writeFileSync(join(dir, 'scripts', 'build-test-app.sh'), `#!/usr/bin/env bash\necho "build-test-app" >> '${events}'\n`);
    writeFileSync(join(bin, 'npx'), [
      '#!/usr/bin/env bash',
      'case "$*" in',
      '  *--list*) echo "Total: 1 test in 1 file" ;;',
      `  *) echo "$*" >> '${events}'; exit 3 ;;`,
      'esac',
      '',
    ].join('\n'));
    chmodSync(join(bin, 'npx'), 0o755);
    const done = spawnSync('bash', [join(dir, 'scripts', 'test-browser.sh')], {
      cwd: dir,
      env: {...process.env, PATH: `${bin}:${process.env.PATH}`, OPENISD_RUNTIME_DIR: join(dir, 'runtime'), OPENISD_RESERVATION_DIR: join(dir, 'reservations')},
      encoding: 'utf8',
    });
    const runs = lines(events);
    assert.equal(done.status, 3);
    assert.equal(runs.length, 3);
    assert.match(runs[0], /^kill-http 41\d\d$/);
    assert.equal(runs[1], 'build-test-app');
    assert.match(runs[2], /^playwright test/);
  });
});
