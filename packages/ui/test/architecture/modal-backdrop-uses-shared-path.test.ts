import {it} from 'vitest';
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {dirname, join, relative} from 'node:path';

const UI_SOURCE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'src', 'ui');
const SHARED_PATH = /useModalClose\s*\(/;
const RAW_BACKDROP_CLOSE = /@click\.self\s*=|@click\s*=\s*["']onBackdrop/;

// These older overlays have no editable draft to lose and are kept visible here so a new
// backdrop-dismissable dialog cannot silently add its own close handler.
const EXISTING_SIMPLE_OVERLAYS = new Set([
  'components/AnnouncementsModal.vue', 'components/SplashModal.vue', 'components/PRBrowser.vue',
  'components/PRInfoDialog.vue', 'components/WizardHelpSheet.vue', 'components/FeedbackDialog.vue',
  'components/ChartDataDialog.vue', 'components/SaveToLibraryDialog.vue',
  'components/WinisdDifferencesModal.vue', 'shells/original/OriginalShell.vue',
  'components/DriverEditorModal.vue', 'shells/mobile/MobileBoxTab.vue', 'shells/mobile/PhoneHelpSheet.vue',
]);

function vueFiles(directory: string): string[] {
  return readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? vueFiles(path) : entry.name.endsWith('.vue') ? [path] : [];
  });
}

it('routes modal backdrop dismissal through the shared close path', () => {
  const rawClosers = vueFiles(UI_SOURCE).filter(path => RAW_BACKDROP_CLOSE.test(readFileSync(path, 'utf8')));
  const unapproved = rawClosers.filter(path => {
    const source = readFileSync(path, 'utf8');
    return !SHARED_PATH.test(source) && !EXISTING_SIMPLE_OVERLAYS.has(relative(UI_SOURCE, path));
  }).map(path => relative(UI_SOURCE, path));
  assert.deepEqual(unapproved, [], 'new backdrop dismissals must use useModalClose; keep its Escape, backdrop and Cancel behavior together');
  for (const component of ['components/ConfirmDialog.vue', 'components/OptionsModal.vue', 'components/PREditorDialog.vue']) {
    assert.match(readFileSync(join(UI_SOURCE, component), 'utf8'), SHARED_PATH, `${component} must use the shared close path`);
  }
});
