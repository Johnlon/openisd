/**
 * A share link carries the project and the chart view it was shared showing (the frequency range
 * and each chart's Y range). It does not carry the sender's Username setting, and a link that
 * holds one never puts it over the recipient's.
 */
import {afterEach, describe, expect, it, vi} from 'vitest';
import {gzipSync} from 'node:zlib';
import {ProjectBuilder, type OpenISDProject} from '@openisd/design';
import {createEngine} from '@openisd/design/engine';
import {createMemoryStorage} from '../src/storage/keyValueStorage.js';
import type {FileStorage} from '../src/storage/fileStorage.js';
import type {ViewSnapshot} from '../src/repos/projectRepo.js';
import {projectRepoOn} from './fixtures/repoOn.js';

const engine = createEngine();
const noFiles: FileStorage = {
  save: () => { throw new Error('no test writes files'); },
  saveAs: () => { throw new Error('no test writes files'); },
  openFileName: () => null,
  forget: () => { throw new Error('no test writes files'); },
};

function aProject(): OpenISDProject {
  const project = ProjectBuilder.empty(engine);
  project.name.set('probe-262626');
  project.save();
  return project;
}

/** Opens `url` in a browser that has nothing stored. */
async function opened(url: string): Promise<{project: OpenISDProject; view: ViewSnapshot}> {
  vi.stubGlobal('location', {origin: 'https://openisd.test', pathname: '/', hash: url.slice(url.indexOf('#'))});
  const loaded = await projectRepoOn(engine, noFiles, createMemoryStorage(), 'http://localhost').loadFromHash();
  if (loaded === null || Array.isArray(loaded)) throw new Error(`the link must load: ${String(loaded)}`);
  return loaded;
}

async function linkOf(view: ViewSnapshot): Promise<string> {
  vi.stubGlobal('location', {origin: 'https://openisd.test', pathname: '/', hash: ''});
  return projectRepoOn(engine, noFiles, createMemoryStorage(), 'http://localhost').stateToUrl(aProject(), view);
}

/** A link as an earlier build, or anyone, could have written it. */
function linkHolding(payload: unknown): string {
  return 'https://openisd.test/#s=' + gzipSync(JSON.stringify(payload)).toString('base64url');
}

afterEach(() => vi.unstubAllGlobals());

describe('a share link', () => {
  it('carries the chart view: the frequency range and the Y ranges it was shared showing', async () => {
    const chart = {sweepRange: {min: 2.5, max: 4321}, yRanges: {SPL: {min: 61, max: 97}}};

    const {project, view} = await opened(await linkOf({ui: {originalChartsHigh: 3}, chart}));

    expect(project.name.value).toBe('probe-262626');
    expect(view.chart).toEqual(chart);
    expect(view.ui).toEqual({originalChartsHigh: 3});
  });

  it('opens without a chart view when the link holds none, or one whose range is not a range', async () => {
    const project = aProject().toOwprText();

    expect((await opened(linkHolding({project, view: {ui: {}}}))).view).toEqual({ui: {}});
    expect((await opened(linkHolding({project, view: {ui: {}, chart: {sweepRange: {min: 'low', max: 9}, yRanges: {}}}}))).view).toEqual({ui: {}});
  });

  it('does not carry the sender\'s Username', async () => {
    const {view} = await opened(await linkOf({ui: {username: 'probe-sender-272727', originalChartsHigh: 2}}));

    expect(view.ui).toEqual({originalChartsHigh: 2});
  });

  it('drops a Username held by a link written before, so it never replaces the recipient\'s', async () => {
    const {view} = await opened(linkHolding({project: aProject().toOwprText(), view: {ui: {username: 'probe-sender-282828', originalChartsHigh: 2}}}));

    expect(view.ui).toEqual({originalChartsHigh: 2});
  });

  it('holds no trace of the sender\'s Username in its text', async () => {
    const url = await linkOf({ui: {username: 'probe-sender-292929'}});
    const {gunzipSync} = await import('node:zlib');

    expect(gunzipSync(Buffer.from(url.slice(url.indexOf('#s=') + 3), 'base64url')).toString()).not.toContain('probe-sender-292929');
  });
});

describe('a share link that cannot be decoded', () => {
  async function loadOf(hash: string) {
    vi.stubGlobal('location', {origin: 'https://openisd.test', pathname: '/', hash});
    return projectRepoOn(engine, noFiles, createMemoryStorage(), 'http://localhost').loadFromHash();
  }

  it('gives an error, not "no link", when the link is cut short', async () => {
    const link = await linkOf({ui: {}, chart: {sweepRange: {min: 2.5, max: 4321}, yRanges: {}}});
    const cut = link.slice(0, link.length - 14);

    const loaded = await loadOf(cut.slice(cut.indexOf('#')));

    expect(Array.isArray(loaded)).toBe(true);
  });

  it('gives an error for an empty or garbled link value', async () => {
    expect(Array.isArray(await loadOf('#s=!!!'))).toBe(true);
    expect(await loadOf('#other=1')).toBeNull();
  });

  it('refuses a link that expands past the decoded-size limit and keeps working afterwards', async () => {
    const huge = 'https://openisd.test/#s=' + gzipSync('a'.repeat(33 * 1024 * 1024)).toString('base64url');

    const loaded = await loadOf(huge.slice(huge.indexOf('#')));

    if (!Array.isArray(loaded)) throw new Error('a link over the limit opened');
    expect(String(loaded[0])).toMatch(/too large/);
  });

  it('still opens a link just under the limit as far as decoding goes', async () => {
    const ok = 'https://openisd.test/#s=' + gzipSync(JSON.stringify({junk: 'a'.repeat(1024 * 1024)})).toString('base64url');

    const loaded = await loadOf(ok.slice(ok.indexOf('#')));

    const problem: unknown = Array.isArray(loaded) ? loaded[0] : undefined;
    expect(String(problem ?? '')).not.toMatch(/too large/);
  });
});
