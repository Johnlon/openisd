#!/usr/bin/env node
// Refuses a redrawn baseline picture that is not explained and approved.
//   node scripts/visual/redraw-check.mjs --base <rev> --head <rev> --reasons <file> (--approved <file> | --approved-file <path>) [--repo <dir>]
// --approved names the list as committed in this repo at <head>; --approved-file reads it from disk instead, for a list
// kept outside this repo (the release evidence repo, where the approval tool writes it).
// Every picture under a *-snapshots/ folder that is added, changed or deleted between <base> and <head> must
//   (a) be found by this diff of the committed files (the bytes are compared, never the pixels),
//   (b) have exactly one line in the reasons list as committed at <head>, and the reasons list itself must be
//       changed in the range:        <picture path><TAB><reason>
//   (c) have a line in the human-approved screen-change list as committed at <head>:
//                                    <picture path><TAB><sha256 of the approved picture, or "deleted"><TAB><what changed on screen>
// A missing list counts as an empty list, so a changed picture then fails. Exit 0 when nothing is refused.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i], process.argv[i + 1]);
const need = (k) => { const v = args.get(k); if (!v) { console.error(`redraw-check: missing ${k}`); process.exit(2); } return v; };
const base = need('--base'), head = need('--head'), reasonsPath = need('--reasons');
const approvedFile = args.get('--approved-file');
const approvedPath = approvedFile ?? need('--approved');
const repo = args.get('--repo') ?? '.';
const git = (...a) => execFileSync('git', ['-C', repo, ...a], {encoding: 'buffer', maxBuffer: 1 << 28});
const text = (...a) => git(...a).toString('utf8');

const isPicture = (p) => /-snapshots\/[^/]+\.png$/.test(p);
const changed = [];
for (const line of text('diff', '--raw', '--no-renames', '-z', '--no-abbrev', base, head).split('\0')) {
  if (line.startsWith(':')) { changed.push({status: line.split(/\s+/)[4]?.[0] ?? line.split(' ')[4]?.[0], path: ''}); } else if (line && changed.length && !changed.at(-1).path) changed.at(-1).path = line;
}
const pictures = changed.filter((c) => isPicture(c.path));

const fileAt = (rev, path) => { try { return git('show', `${rev}:${path}`).toString('utf8'); } catch { return null; } };
const rows = (src) => (src ?? '').split('\n').filter((l) => l.trim() && !l.startsWith('#')).map((l) => l.split('\t'));
const reasons = rows(fileAt(head, reasonsPath));
const readFile = (path) => { try { return readFileSync(path, 'utf8'); } catch { return null; } };
const approved = rows(approvedFile === undefined ? fileAt(head, approvedPath) : readFile(approvedFile));
const reasonsChanged = changed.some((c) => c.path === reasonsPath);
const problems = [];

for (const pic of pictures) {
  const rs = reasons.filter((r) => r[0] === pic.path);
  if (!reasonsChanged) problems.push(`${pic.path}: changed, but ${reasonsPath} is not changed in this range`);
  if (rs.length === 0) problems.push(`${pic.path}: changed, no line in ${reasonsPath}`);
  else if (rs.length > 1) problems.push(`${pic.path}: ${rs.length} lines in ${reasonsPath}, one is allowed`);
  else if (!(rs[0][1] ?? '').trim()) problems.push(`${pic.path}: the line in ${reasonsPath} has no reason`);
  const sha = pic.status === 'D' ? 'deleted' : createHash('sha256').update(git('show', `${head}:${pic.path}`)).digest('hex');
  if (!approved.some((a) => a[0] === pic.path && a[1] === sha && (a[2] ?? '').trim())) {
    problems.push(`${pic.path}: this picture (${sha.slice(0, 12)}) is not on the approved screen-change list ${approvedPath}`);
  }
}
for (const p of problems) console.error(`redraw-check: ${p}`);
console.log(`redraw-check: ${pictures.length} changed picture(s), ${problems.length} problem(s)`);
process.exit(problems.length ? 1 : 0);
