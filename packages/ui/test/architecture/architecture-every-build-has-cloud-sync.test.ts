// THIS GATE EXISTS TO CATCH THE AI. THAT IS ITS WHOLE PURPOSE.
//
// A red result IS the finding. Name the defect and repair it, or STOP and report. Never loosen,
// exempt or delete this test to make it pass. See AGENTS.md "Every architecture test exists to catch the AI".

/**
 * Every build is the same app.
 * The Google client id decides whether cloud sync is built in, so it lives in the repo, read by
 * every build (Vite reads packages/ui/.env), and never comes from a CI-only variable.
 * Bug: bugs/archive/BUG_20261029_preview-builds-hide-cloud-sync.md.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, inject, it, vi } from 'vitest';
import { loadEnv } from 'vite';

declare module 'vitest' {
  export interface ProvidedContext {
    googleClientIdFromShell: string | null;
  }
}

const REPO = join(__dirname, '..', '..', '..', '..');

describe('every build has cloud sync', () => {
  it('packages/ui/.env holds the public Google client id', () => {
    const env = readFileSync(join(REPO, 'packages', 'ui', '.env'), 'utf8');
    expect(env).toMatch(/^VITE_GOOGLE_CLIENT_ID=\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/m);
  });

  it('only the browser suite build, `--mode test`, starts without the client id', () => {
    const env = readFileSync(join(REPO, 'packages', 'ui', '.env.test'), 'utf8');
    expect(env).toMatch(/^VITE_GOOGLE_CLIENT_ID=$/m);
    const config = readFileSync(join(REPO, 'playwright.config.js'), 'utf8');
    expect(config).toMatch(/BUILD_TEST_APP = `[^`]*vite build --mode test /);
  });

  it('the normal production build loads the committed Google client id', () => {
    const envDir = join(REPO, 'packages', 'ui');
    const committed = /^VITE_GOOGLE_CLIENT_ID=(.+)$/m.exec(readFileSync(join(envDir, '.env'), 'utf8'))?.[1];
    expect(committed).toMatch(/^\d+-[a-z0-9]+\.apps\.googleusercontent\.com$/);
    vi.stubEnv('VITE_GOOGLE_CLIENT_ID', inject('googleClientIdFromShell') ?? undefined);
    try {
      expect(loadEnv('production', envDir).VITE_GOOGLE_CLIENT_ID).toBe(committed);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('no file under .github sets the client id', () => {
    const dir = join(REPO, '.github');
    const files = existsSync(dir) ? readdirSync(dir, { recursive: true, withFileTypes: true }) : [];
    for (const f of files.filter((e) => e.isFile())) {
      const path = join(f.parentPath, f.name);
      expect(readFileSync(path, 'utf8'), path).not.toMatch(/VITE_GOOGLE_CLIENT_ID/);
    }
  });
});
