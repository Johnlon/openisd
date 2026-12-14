/**
 * `scripts/hosting/releaseNotes.mjs` — user-facing release notes from the commits since the last
 * release. What it pins: commits map to tasks by subject prefix and by touched task files; New and
 * Fixed sections; resolved bugs add their symptom; duplicates collapse; internal work is counted,
 * never described; and no hash or id ever reaches the output.
 */
import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {bugSentenceOf, headlineOf, landedShaOf, leaks, notesOf, releaseNoteOf, taskKeysOf} from '../../../../scripts/hosting/releaseNotes.mjs';

const TASKS: Record<string, string> = {
  T012: 'id: T012\nstatus: done\nrelease_note: "Bandpass boxes are available."\ngoal: x\n',
  T013: 'id: T013\nrelease_note: internal\n',
  T014: 'id: T014\nstatus: done\nrelease_note: "Bandpass boxes are available."\n',
  T015: 'id: T015\nstatus: done\nrelease_note: "Dialogs are clearer."\n',
  T016: 'id: T016\nstatus: done\nrelease_note: "Fixed in T012 by abc1234def."\n',
  T017: 'id: T017\ngoal: no note\n',
  'F5-fix': 'id: F5-fix\nstatus: done\nrelease_note: "The loading icon no longer blocks clicks."\n',
};
const BUG = '# BUG_x\n\n**Status:** RESOLVED\n\n## Symptom\nClearing a field stores 0. The user never typed it.\n\n## Cause\nx\n';
const taskKeys = (): string[] => Object.keys(TASKS);
const readTask = (k: string): string | null => TASKS[k] ?? null;
const readBug = (p: string): string | null => (p === 'bugs/BUG_x.md' ? BUG : p === 'bugs/BUG_open.md' ? BUG.replace('RESOLVED', 'OPEN') : null);

describe('taskKeysOf', () => {
  it('reads the ids a subject starts with', () => {
    assert.deepEqual(taskKeysOf('T012: wizard'), ['T012']);
    assert.deepEqual(taskKeysOf('(auto) T055/T056: x'), ['T055', 'T056']);
    assert.deepEqual(taskKeysOf('T055 T056 T058: x'), ['T055', 'T056', 'T058']);
    assert.deepEqual(taskKeysOf('F5: loading'), ['F5-fix']);
    assert.deepEqual(taskKeysOf('Merge branch x'), []);
  });
});

describe('releaseNoteOf / bugSentenceOf / headlineOf', () => {
  it('takes the quoted sentence; internal and absent give null', () => {
    assert.equal(releaseNoteOf(TASKS.T012 ?? ''), 'Bandpass boxes are available.');
    assert.equal(releaseNoteOf(TASKS.T013 ?? ''), null);
    assert.equal(releaseNoteOf(TASKS.T017 ?? ''), null);
  });

  it('takes the first Symptom sentence of a resolved bug only', () => {
    assert.equal(bugSentenceOf(BUG), 'Clearing a field stores 0.');
    assert.equal(bugSentenceOf(BUG.replace('RESOLVED', 'OPEN')), null);
  });

  it('the headline is the first bullet, skipping headings', () => {
    assert.equal(headlineOf('## New\n\n- First thing.\n- Second.\n'), 'First thing.');
    assert.equal(headlineOf('Internal changes only (3).\n'), 'Internal changes only (3).');
  });
});

describe('notesOf', () => {
  it('groups New and Fixed, counts internal work, and prints no id or hash', () => {
    const md = notesOf([
      {sha: 'a'.repeat(40), subject: '(auto) T012: wizard', files: ['a.ts']},
      {sha: 'a'.repeat(40), subject: 'T013: gates', files: []},
      {sha: 'a'.repeat(40), subject: 'F5: loading', files: []},
      {sha: 'a'.repeat(40), subject: 'tidy docs', files: ['README.md']},
      {sha: 'a'.repeat(40), subject: 'Fix clearing', files: ['bugs/BUG_x.md']},
    ], readTask, readBug, taskKeys);
    assert.equal(md, [
      '## New', '', '- Bandpass boxes are available.', '',
      '## Fixed', '', '- The loading icon no longer blocks clicks.', '- Clearing a field stores 0.', '',
      'and 2 internal changes.', '',
    ].join('\n'));
    assert.equal(leaks(md), false);
  });

  it('a commit that edits many task files contributes nothing by itself', () => {
    const md = notesOf([{sha: 'c'.repeat(40), subject: 'task housekeeping', files: Object.keys(TASKS).map(k => `tasks/${k}.yml`)}], readTask, readBug, taskKeys);
    assert.equal(md, 'Internal change only (1).\n');
  });

  it('a claimed or held task never contributes, even when a commit names it', () => {
    const held = {T015: 'id: T015\nstatus: held\nrelease_note: "Dialogs are clearer."\n', T012: 'id: T012\nstatus: claimed\nrelease_note: "Bandpass boxes."\n'};
    const read = (k: string): string | null => (k === 'T015' || k === 'T012' ? held[k] : null);
    const md = notesOf([{sha: 'a'.repeat(40), subject: 'T015: x', files: []}, {sha: 'b'.repeat(40), subject: 'T012: y', files: []}], read, readBug, () => ['T015', 'T012']);
    assert.equal(md, 'Internal changes only (2).\n');
  });

  it('a done task contributes when its landed sha is a commit in the range, and not otherwise', () => {
    const landed: Record<string, string> = {...TASKS, T015: 'id: T015\nstatus: done\nlanded: 1234567abc (green)\nrelease_note: "Dialogs are clearer."\n'};
    const read = (k: string): string | null => landed[k] ?? null;
    const keys = (): string[] => Object.keys(landed);
    const inRange = notesOf([{sha: '1234567abcdef0123456789012345678901234567', subject: 'land it', files: []}], read, readBug, keys);
    assert.ok(inRange.includes('- Dialogs are clearer.'));
    const outside = notesOf([{sha: '9999999abcdef0123456789012345678901234567', subject: 'other', files: []}], read, readBug, keys);
    assert.ok(!outside.includes('Dialogs'));
    assert.equal(landedShaOf('status: claimed\nlanded: 1234567abc'), null);
  });

  it('collapses duplicate sentences', () => {
    const md = notesOf([{sha: 'a'.repeat(40), subject: 'T012: a', files: []}, {sha: 'a'.repeat(40), subject: 'T014: b', files: []}], readTask, readBug, taskKeys);
    assert.equal(md.match(/Bandpass boxes/g)?.length, 1);
  });

  it('drops a sentence that holds an id or a hash, and counts that commit as internal', () => {
    const md = notesOf([{sha: 'a'.repeat(40), subject: 'T016: x', files: []}], readTask, readBug, taskKeys);
    assert.ok(!md.includes('T012') && !md.includes('abc1234'));
    assert.equal(md, 'Internal change only (1).\n');
  });

  it('treats a task with no note, an unknown task and an open bug as internal', () => {
    const md = notesOf([
      {sha: 'a'.repeat(40), subject: 'T017: x', files: []}, {sha: 'a'.repeat(40), subject: 'T999: y', files: []}, {sha: 'a'.repeat(40), subject: 'z', files: ['bugs/BUG_open.md']},
    ], readTask, readBug, taskKeys);
    assert.equal(md, 'Internal changes only (3).\n');
  });

  it('says so when nothing changed', () => {
    assert.equal(notesOf([], readTask, readBug, taskKeys), 'No changes.\n');
  });
});

describe('leaks', () => {
  it('flags task ids, question ids and hashes, not ordinary words', () => {
    for (const bad of ['see T012.', 'fixes F5', 'QO177 says', 'commit 009cb130', 'abc1234def']) assert.equal(leaks(bad), true, bad);
    for (const ok of ['Effaced text', 'Bandpass 6th-order boxes', 'Sd 143 cm2', 'v20260101T0102Z']) assert.equal(leaks(ok), false, ok);
  });
});

describe('releaseNotes.mjs command line', () => {
  it('a repository with no tasks folder gives notes with no task lines', () => {
    const dir = mkdtempSync(join(tmpdir(), 'release-notes-'));
    try {
      const env = {...process.env};
      for (const key of execFileSync('git', ['rev-parse', '--local-env-vars'], {encoding: 'utf8'}).trim().split('\n')) {
        delete env[key];
      }
      const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {cwd: dir, env, encoding: 'utf8'});
      git('init', '-q');
      writeFileSync(join(dir, 'a.txt'), 'a');
      git('add', 'a.txt');
      git('commit', '-q', '-m', 'first');
      writeFileSync(join(dir, 'a.txt'), 'b');
      git('commit', '-q', '-am', 'second');
      const out = execFileSync('node', [resolve(__dirname, '../../../../scripts/hosting/releaseNotes.mjs'), 'notes', 'HEAD~1', 'HEAD'], {cwd: dir, env, encoding: 'utf8'});
      assert.equal(out, 'Internal change only (1).\n');
    } finally {
      rmSync(dir, {recursive: true, force: true});
    }
  });
});
