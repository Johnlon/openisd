/** Plain text, bold text, a coloured value or a line break. */
export type ReadoutPart = string | {bold: string} | {text: string; color: string} | {lineBreak: true};

/** What each box was last given, so a redraw with the same text leaves the box's elements alone. */
const lastShown = new WeakMap<HTMLElement, string>();

/** Keep the existing elements (and any text selection) when the readout is unchanged. */
export function showReadout(box: HTMLElement, parts: readonly ReadoutPart[]): void {
  const content = JSON.stringify(parts);
  if (lastShown.get(box) !== content) {
    const doc = box.ownerDocument;
    const nodes = parts.map(part => {
      if (typeof part === 'string') return part;
      if ('lineBreak' in part) return doc.createElement('br');
      if ('bold' in part) {
        const bold = doc.createElement('b');
        bold.textContent = part.bold;
        return bold;
      }
      const value = doc.createElement('span');
      value.style.color = part.color;
      value.textContent = part.text;
      return value;
    });
    box.replaceChildren(...nodes);
    lastShown.set(box, content);
  }
  box.style.display = 'block';
}
