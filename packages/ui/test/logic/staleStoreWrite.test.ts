import {describe, expect, it, vi} from 'vitest';
import {handleStaleStoreWrite} from '../../src/logic/staleStoreWrite.js';

describe('stale store writes', () => {
  it('prompts once when repeated edits are refused and reloads when accepted', async () => {
    const ask = vi.fn().mockResolvedValue(true);
    const reload = vi.fn();
    const handle = handleStaleStoreWrite({ask, reload});
    const staleWrite = new Error("A newer OpenISD has updated this browser's saved data. Reload this tab to keep working; nothing was lost.");

    expect(handle(staleWrite)).toBe(true);
    expect(handle(staleWrite)).toBe(true);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask).toHaveBeenCalledWith({
      title: 'Reload this tab',
      message: 'A newer OpenISD has updated your saved data. Reload this tab to continue editing.',
      confirmLabel: 'Reload',
      cancelLabel: 'Stay here',
    });
    await Promise.resolve();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('leaves unrelated errors to the normal error handler', () => {
    const ask = vi.fn();
    const handle = handleStaleStoreWrite({ask, reload: vi.fn()});

    expect(handle(new Error('another failure'))).toBe(false);
    expect(ask).not.toHaveBeenCalled();
  });
});
