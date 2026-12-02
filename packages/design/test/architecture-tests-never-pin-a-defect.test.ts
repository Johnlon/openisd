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
import {defectPinFindings, type TestFile} from './architecture-defect-pin-scan.js';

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
  it.each(['known defect', 'Known Bug', 'documents the bug', 'pins the bug', 'current (wrong)', 'asserts the throw'])('flags the phrase "%s"', (p) => {
    expect(defectPinFindings(at(`// ${p}`))).toHaveLength(1);
    expect(defectPinFindings(at(`// ${p} BUG_20261101_x`))).toEqual([]);
  });
});

/**
 * `input-limits-sweep.test.ts` keeps an `it.fails` branch for the cases its `BREAKING_TODAY` list names. The list is empty, so no
 * test reaches the branch. It is let through only while the list stays empty; delete this with the branch.
 */
const UNREACHED_BRANCH = {
  path: 'packages/design/test/domain/input-limits-sweep.test.ts',
  whileEmpty: /const BREAKING_TODAY: ReadonlySet<string> = new Set<string>\(\[\]\);/,
};

describe('no test in packages/ pins a defect', () => {
  it('no test is an expected fail or a skip, and none calls a defect "known"', () => {
    const own = ['architecture-defect-pin-scan.ts', 'architecture-tests-never-pin-a-defect.test.ts'];
    const paths = execFileSync('git', ['ls-files', 'packages/**/*.test.ts', 'packages/**/*.spec.ts', 'packages/**/test/**/*.ts'], {cwd: repoRoot, encoding: 'utf8'})
      .split('\n').filter((p) => p !== '' && !own.some((o) => p.endsWith(o)));
    const files = paths.map((path): TestFile => ({path, text: readFileSync(join(repoRoot, path), 'utf8')}));
    const unreached = files.some((f) => f.path === UNREACHED_BRANCH.path && UNREACHED_BRANCH.whileEmpty.test(f.text));
    const findings = defectPinFindings(files).filter((f) => !(unreached && f.startsWith(`${UNREACHED_BRANCH.path}:`) && f.includes('expected-fail test')));
    expect(findings).toEqual([]);
  });
});
