import {expect, test} from '../fixtures.js';

test('a fresh secondary tab starts without welcome, announcements, feedback or storage prompts', async ({context}) => {
  const tab = await context.newPage();
  await tab.goto('/');
  await expect(tab.locator('.original-root')).toBeVisible();
  await expect(tab.locator('.sp, .ann-backdrop, [role="alertdialog"], [role="dialog"]')).toHaveCount(0);
  const state = await tab.evaluate(() => ({
    welcomeSeen: JSON.parse(localStorage.getItem('openisd_view') ?? '{}').ui?.splashSeen,
    feedbackQuietUntil: JSON.parse(localStorage.getItem('openisd_feedback_ask_v1') ?? '{}').quietUntilMs,
    storageWarningSeen: localStorage.getItem('openisd_persist_warning_dismissed'),
    usageSeen: sessionStorage.getItem('openisd_usage_notice_shown'),
  }));
  expect(state.welcomeSeen).toBe(true);
  expect(state.feedbackQuietUntil).toBeGreaterThan(Date.now());
  expect(state.storageWarningSeen).toBeTruthy();
  expect(state.usageSeen).toBe('1');
});
