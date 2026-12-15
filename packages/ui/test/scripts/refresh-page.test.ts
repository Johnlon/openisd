/**
 * The standalone recovery page (/about/refresh/) must keep the working offline install when the
 * replacement shell cannot be fetched. The page's own script runs here against doubles for the
 * worker registrations, the caches, fetch and the document.
 */

import {describe, it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const html = readFileSync(join(ROOT, 'packages/ui/public/about/refresh/index.html'), 'utf8');
const script = /<script>([\s\S]*)<\/script>/.exec(html)?.[1] ?? '';

interface Outcome {unregistered: number; deleted: string[]; status: string; openShown: boolean; written: string}

async function run(fetchResult: 'ok' | '503' | 'offline'): Promise<Outcome> {
  const out: Outcome = {unregistered: 0, deleted: [], status: '', openShown: false, written: ''};
  const status = {textContent: ''};
  const open = {hidden: true};
  const sandbox = {
    location: {origin: 'https://openisd.test'},
    navigator: {serviceWorker: {getRegistrations: () => Promise.resolve([
      {scope: 'https://openisd.test/', unregister: () => { out.unregistered += 1; return Promise.resolve(true); }},
    ])}},
    caches: {
      keys: () => Promise.resolve(['workbox-precache-v2-https://openisd.test/']),
      delete: (name: string) => { out.deleted.push(name); return Promise.resolve(true); },
    },
    fetch: () => {
      if (fetchResult === 'offline') return Promise.reject(new TypeError('Failed to fetch'));
      if (fetchResult === '503') return Promise.resolve({ok: false, text: () => Promise.resolve('')});
      return Promise.resolve({ok: true, text: () => Promise.resolve('<html><head></head><body>app</body></html>')});
    },
    document: {
      querySelector: (selector: string) => (selector === '#status' ? status : open),
      open: () => undefined,
      write: (text: string) => { out.written += text; },
      close: () => undefined,
    },
    history: {replaceState: () => undefined},
    Date,
    URL,
  };
  vm.runInNewContext(`${script}`, {...sandbox, window: sandbox});
  for (let i = 0; i < 20; i += 1) await new Promise(resolve => setTimeout(resolve, 0));
  out.status = status.textContent;
  out.openShown = !open.hidden;
  return out;
}

describe('recovery page keeps the offline install until a replacement shell is in hand', () => {
  it('keeps the worker and caches when the replacement fetch returns 503', async () => {
    const out = await run('503');
    assert.equal(out.unregistered, 0);
    assert.deepEqual(out.deleted, []);
    assert.equal(out.openShown, true);
  });

  it('keeps the worker and caches when the replacement fetch fails offline', async () => {
    const out = await run('offline');
    assert.equal(out.unregistered, 0);
    assert.deepEqual(out.deleted, []);
  });

  it('retires the old install and shows the new shell when the fetch succeeds', async () => {
    const out = await run('ok');
    assert.equal(out.unregistered, 1);
    assert.deepEqual(out.deleted, ['workbox-precache-v2-https://openisd.test/']);
    assert.match(out.written, /app/);
  });
});
