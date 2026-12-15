import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';
import worker, {ANNOUNCEMENTS} from '../src/index.js';

const env = {ALLOWED_ORIGINS: 'https://openisd.app,https://test.openisd.app'};
const cacheHeaders = ['Cache-Control', 'CDN-Cache-Control', 'Cloudflare-CDN-Cache-Control'];

for (const path of ['/announcements', '/', '/refresh?site=test', '/missing']) {
  test(`${path} response is never cached`, async () => {
    const response = await worker.fetch(new Request(`https://example.workers.dev${path}`), env);
    for (const header of cacheHeaders) assert.equal(response.headers.get(header), header === 'Cache-Control' ? 'no-store, no-cache, max-age=0, must-revalidate' : 'no-store');
    assert.equal(response.headers.get('Pragma'), 'no-cache');
    assert.equal(response.headers.get('Expires'), '0');
  });
}

test('feed preserves versioned announcement records and allows only configured app origins', async () => {
  const request = new Request('https://example.workers.dev/announcements', {headers: {Origin: 'https://test.openisd.app'}});
  const response = await worker.fetch(request, env);
  const payload = await response.json();
  assert.equal(payload.version, 1);
  assert.deepEqual(payload.announcements, ANNOUNCEMENTS.filter(item => !item.unpublished));
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://test.openisd.app');
  const rejected = await worker.fetch(new Request(request.url, {headers: {Origin: 'https://attacker.example'}}), env);
  assert.equal(rejected.headers.get('Access-Control-Allow-Origin'), null);
});

test('production feed allows archived snapshots to fetch the announcement archive', async () => {
  const config = await readFile(new URL('../wrangler.production.toml', import.meta.url), 'utf8');
  const match = config.match(/^ALLOWED_ORIGINS\s*=\s*"([^"]*)"/m);
  assert.ok(match, 'production ALLOWED_ORIGINS must be configured');
  const origins = match[1].split(',').map(origin => origin.trim());
  assert.ok(origins.includes('https://openisd.app'));
  assert.ok(origins.includes('https://snapshots.openisd.app'));

  const productionEnv = {ALLOWED_ORIGINS: match[1]};
  const request = new Request('https://example.workers.dev/announcements', {
    headers: {Origin: 'https://snapshots.openisd.app'},
  });
  const response = await worker.fetch(request, productionEnv);
  assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://snapshots.openisd.app');
});

test('refresh links point to the worker-bypassing about recovery path', async () => {
  const testResponse = await worker.fetch(new Request('https://example.workers.dev/refresh?site=test'), env);
  assert.equal(testResponse.status, 302);
  assert.equal(testResponse.headers.get('Location'), 'https://test.openisd.app/about/refresh/');
  const liveResponse = await worker.fetch(new Request('https://example.workers.dev/refresh'), env);
  assert.equal(liveResponse.headers.get('Location'), 'https://openisd.app/about/refresh/');
});

test('the review page exposes the short refresh link for its own app host', async () => {
  const testPage = await worker.fetch(new Request('https://test-worker.example/?site=test'), env);
  const testHtml = await testPage.text();
  assert.match(testHtml, /href="https:\/\/test-worker\.example\/refresh\?site=test">Update OpenISD on this device/);

  const productionPage = await worker.fetch(new Request('https://production-worker.example/'), env);
  const productionHtml = await productionPage.text();
  assert.match(productionHtml, /href="https:\/\/production-worker\.example\/refresh">Update OpenISD on this device/);
});

test('the latest published update announces the expanded driver catalogue', async () => {
  const response = await worker.fetch(new Request('https://example.workers.dev/announcements'), {});
  const first = (await response.json()).announcements[0];
  assert.equal(first.id, 'openisd-7.0.965');
  assert.equal(first.version, '7.0.965');
  assert.equal(first.title, '1,910 more drivers and 33 new manufacturers');
  assert.match(first.summary, /4,765 drivers/);
  assert.match(first.body.join(' '), /Eighteen Sound/);
});

test('the 7.0.963 announcement includes the catalogue counts and six other changes', () => {
  const { id, version, title, summary, body } = ANNOUNCEMENTS[1];
  assert.equal(id, 'openisd-7.0.963');
  assert.equal(version, '7.0.963');
  assert.equal(title, '929 more drivers and 11 new driver makers');
  const counts = [...summary.matchAll(/\((\d+)\)/g)].map(match => Number(match[1]));
  assert.equal(counts.length, 11);
  assert.equal(counts.reduce((total, count) => total + count, 0), 923);
  assert.match(summary, /Volt adds 6 more drivers/);
  assert.equal(body.length, 6);
  assert.doesNotMatch(body.join(" "), /\*\*/);
  assert.match(body[0], /one-way travel/);
  assert.match(body[5], /driver editor controls/);
});

test('the feed leaves out 7.0.962, a bug-fix release with no announcement of its own', async () => {
  const response = await worker.fetch(new Request('https://x.example/announcements'), {});
  const ids = (await response.json()).announcements.map(item => item.id);
  assert.deepEqual(ids.slice(0, 3), ['openisd-7.0.965', 'openisd-7.0.963', 'openisd-7.0.961']);
});

test('the 7.0.962 announcement describes compact, dismissible messages', () => {
  assert.equal(ANNOUNCEMENTS[2].id, 'openisd-7.0.962');
  assert.equal(ANNOUNCEMENTS[2].summary, 'Project messages take up less space and have a close button.');
});

test('the 7.0.961 announcement retains its four lines', () => {
  const [, , , feedback, previous] = ANNOUNCEMENTS;
  assert.equal(feedback.id, 'openisd-7.0.961');
  assert.equal(feedback.version, '7.0.961');
  assert.equal(feedback.published, '2026-11-19');
  assert.equal(feedback.title, 'Tell us what you think');
  assert.equal(feedback.summary, 'Send feedback in one tap, and Cloud sync now carries unsaved edits too.');
  assert.deepEqual(feedback.body, [
    'Send feedback from the Info menu: one tap on a face, an optional comment.',
    'Cloud sync sends the whole project, unsaved edits included.',
    "Number boxes refuse impossible values and say why; charts say why they can't draw.",
    'The Box tab and the alignment pickers count the number of drivers, as WinISD.',
  ]);
  assert.equal(feedback.href, 'https://openisd.app/');
  assert.equal(previous.id, 'openisd-7.0.960');
});
