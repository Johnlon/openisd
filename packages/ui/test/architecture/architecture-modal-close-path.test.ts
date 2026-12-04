import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join, dirname} from 'node:path';
import {describe, it, expect} from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'ui', 'components');

describe('modal close path', () => {
  it('keeps confirmation, Options and passive-radiator dismissals on the shared path', () => {
    const confirm = readFileSync(join(root, 'ConfirmDialog.vue'), 'utf8');
    const options = readFileSync(join(root, 'OptionsModal.vue'), 'utf8');
    const radiator = readFileSync(join(root, 'PREditorDialog.vue'), 'utf8');

    expect(confirm).toMatch(/useModalClose\(/);
    expect(confirm).toMatch(/@pointerdown="modalClose\.onPointerDown"/);
    expect(confirm).toMatch(/@pointerup="modalClose\.onPointerUp"/);
    expect(options).toMatch(/useModalClose\(/);
    expect(options).toMatch(/@pointerdown="modalClose\.onPointerDown"/);
    expect(options).toMatch(/@pointerup="modalClose\.onPointerUp"/);
    expect(options).toMatch(/@click="modalClose\.close"/);
    expect(radiator).toMatch(/useModalClose\([^\n]*false\)/);
    expect(radiator).toMatch(/@click="modalClose\.close"/);
  });
});
