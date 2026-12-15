// @vitest-environment jsdom
import {describe, expect, it, vi} from 'vitest';
import {showReadout} from '../../src/ui/readout.js';

function box(): HTMLDivElement {
  const el = globalThis.document.createElement('div');
  el.style.display = 'none';
  return el;
}

describe('showReadout', () => {
  it('shows the text and the box', () => {
    const el = box();
    showReadout(el, [{bold: '100 Hz'}]);
    expect(el.innerHTML).toBe('<b>100 Hz</b>');
    expect(el.style.display).toBe('block');
  });

  it('does not rebuild the readout when a redraw has the same text', () => {
    const el = box();
    const writes = vi.spyOn(el, 'replaceChildren');
    showReadout(el, [{bold: '100 Hz'}, ' ', {text: '-3.0 dB', color: '#fff'}]);
    showReadout(el, [{bold: '100 Hz'}, ' ', {text: '-3.0 dB', color: '#fff'}]);
    expect(writes).toHaveBeenCalledTimes(1);
    expect(el.querySelector('span')?.textContent).toBe('-3.0 dB');
    expect(el.querySelector('span')?.style.color).toBe('rgb(255, 255, 255)');
  });

  it('rebuilds it when the text changes', () => {
    const el = box();
    const writes = vi.spyOn(el, 'replaceChildren');
    showReadout(el, [{bold: '100 Hz'}]);
    showReadout(el, [{bold: '200 Hz'}]);
    expect(writes).toHaveBeenCalledTimes(2);
    expect(el.innerHTML).toBe('<b>200 Hz</b>');
  });

  it('shows the box again after it was hidden, without rebuilding the same text', () => {
    const el = box();
    const writes = vi.spyOn(el, 'replaceChildren');
    showReadout(el, [{bold: '100 Hz'}]);
    el.style.display = 'none';
    showReadout(el, [{bold: '100 Hz'}]);
    expect(el.style.display).toBe('block');
    expect(writes).toHaveBeenCalledTimes(1);
  });

  it('a hostile trace colour or text from a project file stays text: no element is made from it (TASK-2280)', () => {
    const el = box();
    const hostile = 'red"><img src=x onerror="globalThis.hit=1">';
    showReadout(el, [{bold: '<b>100 Hz</b>'}, ' ', {text: '<img src=x>', color: hostile}]);
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelectorAll('b, span').length).toBe(2);
    expect(el.querySelector('b')?.textContent).toBe('<b>100 Hz</b>');
    expect(el.querySelector('span')?.textContent).toBe('<img src=x>');
    expect(el.querySelector('span')?.getAttribute('style') ?? '').not.toContain('onerror');
  });
});
