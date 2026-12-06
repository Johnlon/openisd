/**
 * The scan behind `architecture-tests-never-pin-a-defect.test.ts`: finds test text that holds a
 * defect in place. Pure: it takes file text and returns findings.
 */
export interface TestFile {
  readonly path: string;
  readonly text: string;
}

const BUG_FILE = /BUG_/;
const PIN_PHRASES: readonly RegExp[] = [
  /known defect/i, /known bug/i, /documents the bug/i, /pins the bug/i, /current \(wrong\)/i, /asserts the throw/i,
];
const COMMENT_LINE = /^\s*(\/\/|\*|\/\*)/;

/**
 * Vitest `it.fails` / `test.fails` (also chained, as in `it.concurrent.fails`), the `{fails: true}` test option, and the
 * Playwright `test.fail(` / `test.fail.each` forms (also chained). `fixme` is a skip, found by `skippedTests`.
 */
const FAILS_CALL = /\b(?:it|test)(?:\.\w+)*\.(?:fails|fail)\b|\bfails\s*:\s*true\b/;

/** No test is an expected fail, whatever it names: it only says two things disagree. A test asserts what is right and passes. */
export function expectedFailTests(file: TestFile): readonly string[] {
  const found: string[] = [];
  file.text.split('\n').forEach((line, i) => {
    if (FAILS_CALL.test(line) && !COMMENT_LINE.test(line)) found.push(`${file.path}:${i + 1}: expected-fail test (assert the right behaviour in a passing test)`);
  });
  return found;
}

/** A line using a "this is a known defect" phrase must name the `BUG_` file on that same line. */
export function pinPhrasesWithoutBugFile(file: TestFile): readonly string[] {
  const found: string[] = [];
  file.text.split('\n').forEach((line, i) => {
    if (PIN_PHRASES.some((p) => p.test(line)) && !BUG_FILE.test(line)) found.push(`${file.path}:${i + 1}: defect-pinning phrase without a BUG_ file`);
  });
  return found;
}

/** A skip is a fail (TESTING_STRATEGY): a skipped, todo or fixme test is deleted or fixed. */
const SKIP_CALL = /\b(?:it|test|describe)\.(?:skip|todo|fixme)\b|\b(?:xit|xtest|xdescribe)\s*\(/;

export function skippedTests(file: TestFile): readonly string[] {
  const found: string[] = [];
  file.text.split('\n').forEach((line, i) => {
    if (SKIP_CALL.test(line) && !COMMENT_LINE.test(line)) found.push(`${file.path}:${i + 1}: skipped test (a skip is a fail)`);
  });
  return found;
}

/**
 * A table of faults a test lets through (`KNOWN`, `KnownFault`, `BREAKING_TODAY`, `EXPECTED_FAIL...`), whether or not it has
 * entries, and the word "excused" in code or a test name. The match is on comment lines too: a comment that explains an excuse table
 * means one exists.
 */
const EXCUSE_TABLE = /\b(?:KNOWN|KNOWN_\w+|KnownFault\w*|BREAKING_TODAY\w*|EXPECTED_FAIL\w*)\b/;
const EXCUSED_WORD = /\bexcused\b/i;

export function excuseTables(file: TestFile): readonly string[] {
  const found: string[] = [];
  file.text.split('\n').forEach((line, i) => {
    if (EXCUSE_TABLE.test(line) || (EXCUSED_WORD.test(line) && !COMMENT_LINE.test(line))) found.push(`${file.path}:${i + 1}: excuse table or "excused" (a fault fails its test; there is no list of faults to let through)`);
  });
  return found;
}

/** `.only` narrows the run to a few tests; `fit` and `fdescribe` are the Jasmine forms. */
const ONLY_CALL = /\b(?:it|test|describe)(?:\.\w+)*\.only\b|\b(?:fit|fdescribe)\s*\(/;

export function onlyTests(file: TestFile): readonly string[] {
  const found: string[] = [];
  file.text.split('\n').forEach((line, i) => {
    if (ONLY_CALL.test(line) && !COMMENT_LINE.test(line)) found.push(`${file.path}:${i + 1}: .only narrows the run (remove it)`);
  });
  return found;
}

export function defectPinFindings(files: readonly TestFile[]): readonly string[] {
  return files.flatMap((f) => [...expectedFailTests(f), ...pinPhrasesWithoutBugFile(f), ...skippedTests(f), ...excuseTables(f), ...onlyTests(f)]);
}

/** A test runner config file: Playwright, Vitest or Vite configs anywhere, and any `*.config.*` under `scripts/`. */
export function isTestConfigPath(path: string): boolean {
  return /(?:^|\/)(?:playwright|vitest|vite)[^/]*\.config\.[cm]?[jt]s$/.test(path) || /^scripts\/[^/]*\.config\.[cm]?[jt]s$/.test(path);
}

/** A test file: any script under a `test/` folder of a package, or named `*.test.*` / `*.spec.*`. */
export function isTestFilePath(path: string): boolean {
  return /\.(?:[cm]?[jt]s|tsx)$/.test(path) && (/\.(?:test|spec)\.[cm]?[jt]sx?$/.test(path) || /(?:^|\/)test\//.test(path));
}

const CONFIG_FILTER = /\b(?:testIgnore|grepInvert|grep)\s*:/;
const CONFIG_RETRY = /\b(?:retries|retry)\s*:\s*(?!0\s*[,}]?\s*(?:\/\/.*)?$)\S/;

/** A test config never filters tests out (`testIgnore`, `grep`, `grepInvert`) and never retries (`retries` or `retry` above 0). */
export function configFindings(file: TestFile): readonly string[] {
  const found: string[] = [];
  file.text.split('\n').forEach((line, i) => {
    if (COMMENT_LINE.test(line)) return;
    if (CONFIG_FILTER.test(line)) found.push(`${file.path}:${i + 1}: test filter in a test config (every test runs, always)`);
    if (CONFIG_RETRY.test(line)) found.push(`${file.path}:${i + 1}: retries in a test config (a flaky test is a bug, not a retry)`);
  });
  return found;
}
