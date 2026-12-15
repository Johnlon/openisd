import assert from 'node:assert/strict';
import {expect, test} from '../fixtures.js';

test('a fresh secondary tab starts without welcome, announcements, feedback or storage prompts', async ({context}) => {
  const tab = await context.newPage();
  await tab.goto('/');
  await expect(tab.locator('.original-root')).toBeVisible();
  await expect(tab.locator('.sp, .ann-backdrop, [role="alertdialog"], [role="dialog"]')).toHaveCount(0);
  const state = await tab.evaluate(() => ({
    view: localStorage.getItem('openisd_view'),
    feedback: localStorage.getItem('openisd_feedback_ask_v1'),
    storageWarningSeen: localStorage.getItem('openisd_persist_warning_dismissed'),
    usageSeen: sessionStorage.getItem('openisd_usage_notice_shown'),
  }));
  const view: unknown = JSON.parse(state.view ?? '{}');
  const feedback: unknown = JSON.parse(state.feedback ?? '{}');
  expect(view).toMatchObject({ui: {splashSeen: true}});
  assert.ok(feedback && typeof feedback === 'object' && 'quietUntilMs' in feedback);
  expect(feedback.quietUntilMs).toBeGreaterThan(Date.now());
  expect(state.storageWarningSeen).toBeTruthy();
  expect(state.usageSeen).toBe('1');
});
