/**
 * A test asserts the RIGHT behaviour, never the current wrong one (for example
 * bugs/archive/BUG_20261030_parse-repairing-crashes-on-symbol-path.md). No test is an
 * expected fail or a skip: where another program is at fault, passing assertions state what
 * is right and prove the cause.
 */
import {describe, expect, it} from 'vitest';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {repoRoot} from './architecture-gate-support.js';
import {configFindings, defectPinFindings, isTestConfigPath, isTestFilePath, type TestFile} from './architecture-defect-pin-scan.js';

describe('the scan flags a test that holds a defect in place', () => {
  const at = (text: string): readonly TestFile[] => [{path: 'x.test.ts', text}];

  it.each(['it.fails(', 'test.fails(', 'it.concurrent.fails(', 'it.fails.each(cases)(', 'test.fails.each(cases)('])('flags the expected fail "%s"', (call) => {
    expect(defectPinFindings(at(`${call}'a thing', () => {});`))).toHaveLength(1);
  });
  it('flags an expected fail that names a BUG_ file, in its title or on the next line', () => {
    expect(defectPinFindings(at("it.fails('a BUG_20261101_x', () => {});"))).toHaveLength(1);
    expect(defectPinFindings(at("it.fails(`${t}`, () => {});\n// BUG_20261101_x"))).toHaveLength(1);
  });
  it('flags the fails option of a test', () => {
    expect(defectPinFindings(at("it('a thing', {fails: true}, () => {});"))).toHaveLength(1);
  });
  it('leaves a comment that mentions it.fails, and a passing test, alone', () => {
    expect(defectPinFindings(at("// was it.fails('a thing')\n * test.fails(\nit('a thing never fails', () => {});"))).toEqual([]);
  });
  it.each(['it.skip(', 'test.skip(', 'describe.skip(', 'xit(', 'xtest(', 'it.todo(', 'test.fixme('])('flags the skip "%s"', (call) => {
    expect(defectPinFindings(at(`${call}'a', () => {});`))).toHaveLength(1);
  });
  it.each(['test.fail()', "test.fail(isBroken, 'why')", 'test.fail.each(cases)('])('flags the Playwright expected fail "%s"', (call) => {
    expect(defectPinFindings(at(`  ${call}`))).toHaveLength(1);
  });
  it.each([
    'const KNOWN: ReadonlyMap<string, string> = new Map([]);',
    'const KNOWN_FAULTS = [];',
    'interface KnownFault {readonly bug: string}',
    'const BREAKING_TODAY: ReadonlySet<string> = new Set<string>([]);',
    'const EXPECTED_FAIL = new Set<string>();',
    'const EXPECTED_FAILURES = [];',
    "describe('every number box is swept or excused', () => {});",
    'const excused = new Set<string>();',
  ])('flags the excuse table "%s", even when it is empty', (line) => {
    expect(defectPinFindings(at(line))).toHaveLength(1);
  });
  it('flags a comment that documents an excuse table', () => {
    expect(defectPinFindings(at('/** A fault found by this gate is listed in KNOWN with its bug file. */'))).toHaveLength(1);
  });
  it.each(["test.only('a', () => {});", "it.only('a', () => {});", "describe.only('a', () => {});", "test.describe.only('a', () => {});", "fit('a', () => {});", "fdescribe('a', () => {});"])('flags the narrowing call "%s"', (line) => {
    expect(defectPinFindings(at(line))).toHaveLength(1);
  });
  it('flags a conditional skip', () => {
    expect(defectPinFindings(at("test.skip(browserName === 'webkit', 'not here');"))).toHaveLength(1);
  });
  it.each(['known defect', 'Known Bug', 'documents the bug', 'pins the bug', 'current (wrong)', 'asserts the throw'])('flags the phrase "%s"', (p) => {
    expect(defectPinFindings(at(`// ${p}`))).toHaveLength(1);
    expect(defectPinFindings(at(`// ${p} BUG_20261101_x`))).toEqual([]);
  });
});

describe('the scan flags a test config that filters tests out or retries', () => {
  const at = (text: string): TestFile => ({path: 'playwright.config.js', text});

  it.each([
    "  testIgnore: ['**/a.spec.ts'],",
    "  testIgnore: process.env.X === '1' ? [] : EXTERNAL,",
    "  grep: /@smoke/,",
    "  grepInvert: /@slow/,",
    '  retries: 1,',
    '  retries: process.env.CI ? 2 : 0,',
    '  retry: 2,',
  ])('flags "%s"', (line) => {
    expect(configFindings(at(line))).toHaveLength(1);
  });
  it('leaves retries 0 and comments that name the words alone', () => {
    expect(configFindings(at('  retries: 0,\n  // no testIgnore, no grep: here\n  forbidOnly: true,'))).toEqual([]);
  });
});

describe('the scan reaches every test file and every test config', () => {
  const tracked = execFileSync('git', ['ls-files'], {cwd: repoRoot, encoding: 'utf8'}).split('\n').filter((p) => p !== '');
  const scanned = (paths: readonly string[]): readonly string[] => paths.filter((p) => isTestFilePath(p) || isTestConfigPath(p));

  it('takes the Playwright browser specs, fixtures, unit tests and the config files', () => {
    const covered = scanned(tracked);
    for (const path of ['packages/ui/test/ui/view-layout-walk.browser.spec.ts', 'packages/ui/test/ui/field-layout-rules.browser.spec.ts', 'packages/ui/test/fixtures.ts', 'packages/design/test/domain/input-limits-sweep.test.ts', 'playwright.config.js', 'vitest.config.ts', 'packages/ui/vitest.coverage.config.ts', 'scripts/playwright.probe.config.mjs']) {
      expect(covered, path).toContain(path);
    }
  });
  it('takes every tracked browser spec and every tracked test file of every package', () => {
    const covered = new Set(scanned(tracked));
    const missed = tracked.filter((p) => /\.browser\.spec\.ts$/.test(p) || /^packages\/[^/]+\/test\/.*\.[cm]?[jt]s$/.test(p)).filter((p) => !covered.has(p));
    expect(missed).toEqual([]);
  });
});

describe('no test or test config pins a defect', () => {
  it('no test is an expected fail, a skip, a fixme or an only; none keeps a table of faults or calls a defect "known"; no config filters or retries', () => {
    const own = ['architecture-defect-pin-scan.ts', 'architecture-tests-never-pin-a-defect.test.ts'];
    const paths = execFileSync('git', ['ls-files'], {cwd: repoRoot, encoding: 'utf8'}).split('\n')
      .filter((p) => p !== '' && !own.some((o) => p.endsWith(o)));
    const read = (path: string): TestFile => ({path, text: readFileSync(join(repoRoot, path), 'utf8')});
    const tests = paths.filter(isTestFilePath).map(read);
    const configs = paths.filter(isTestConfigPath).map(read);
    expect([...defectPinFindings(tests), ...defectPinFindings(configs), ...configs.flatMap(configFindings)]).toEqual([]);
  });
});
