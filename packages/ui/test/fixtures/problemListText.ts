import type {Page} from '@playwright/test';

/** A driver-editor list item as the page shows it: on a wide window the ways to enter a figure sit side by side after "Enter one of:", on a phone one per line. */
export function listItemText(page: Page, perLine: string): string {
  const wide = (page.viewportSize()?.width ?? 0) > 700;
  return wide ? perLine.replace(/of:\n/, 'of: ').replace(/\n/g, ' · ') : perLine;
}
