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

/** `it.fails`, `test.fails` (also chained, as in `it.concurrent.fails`) and the `{fails: true}` test option. */
const FAILS_CALL = /\b(?:it|test)(?:\.\w+)*\.fails\b|\bfails\s*:\s*true\b/;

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

export function defectPinFindings(files: readonly TestFile[]): readonly string[] {
  return files.flatMap((f) => [...expectedFailTests(f), ...pinPhrasesWithoutBugFile(f), ...skippedTests(f)]);
}
