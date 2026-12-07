import {describe, it, expect, vi} from 'vitest';
import {windowOpenHandler} from '../../../../electron/windowOpen.cjs';

// The desktop shell (electron/main.cjs) hands links that open a new window to the operating system. Only web
// pages may go there: any other scheme (file:, a custom handler, javascript:) is refused (TASK-2556).

describe('desktop shell new-window links', () => {
  it('opens an https or http datasheet link in the browser and keeps the app window', () => {
    const open = vi.fn();
    const handle = windowOpenHandler(open);
    expect(handle({url: 'https://www.example.com/datasheet.pdf'})).toEqual({action: 'deny'});
    expect(handle({url: 'http://www.example.com/page'})).toEqual({action: 'deny'});
    expect(open.mock.calls).toEqual([['https://www.example.com/datasheet.pdf'], ['http://www.example.com/page']]);
  });

  it('never forwards any other scheme to the operating system', () => {
    const open = vi.fn();
    const handle = windowOpenHandler(open);
    for (const url of ['file:///etc/passwd', 'javascript:alert(1)', 'ms-settings:privacy', 'smb://host/share', 'not a url']) {
      expect(handle({url})).toEqual({action: 'deny'});
    }
    expect(open).not.toHaveBeenCalled();
  });
});
