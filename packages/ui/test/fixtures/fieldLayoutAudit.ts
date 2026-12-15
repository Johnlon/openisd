/**
 * Rules 2 to 7 of .claude/rules/field-layout.md, measured on what is painted in `root`. Runs inside
 * the page. A fault is one line naming the rule, the group and the controls. No field CSS assumed.
 * A strip marked `data-carousel` is designed to scroll sideways inside itself (a carousel, not a bug): what lies beyond its frame is reached by scrolling it, so it is not cut (rule 2).
 */
export function measureFieldLayoutRules(root: Element, minStepperGapPx: number): string[] {
  const issues: string[] = [];
  const doc = root.ownerDocument;
  const view = doc.defaultView;
  if (view === null) throw new Error('Field layout rules need a live document');
  const shown = (el: Element) => el.checkVisibility({visibilityProperty: true, opacityProperty: true}) && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
  const name = (el: Element) => `${el.tagName.toLowerCase()}${el.id === '' ? '' : '#' + el.id}`;

  // Rule 2: every painted part against every overflow ancestor, its scroll panel and the window.
  const parts = [...root.querySelectorAll('input,select,button,label,.ui-field-unit,.num-stepper-btn')].filter(shown);
  for (const part of parts) {
    const box = part.getBoundingClientRect();
    const text = (part.textContent ?? '').trim().slice(0, 16);
    if (part.closest('[data-carousel]') !== null) continue;
    if (box.left < -0.5 || box.right > view.innerWidth + 0.5) issues.push(`R2 ${name(part)} "${text}" leaves the window sideways (${Math.round(box.left)}..${Math.round(box.right)})`);
    let scrollsDown = false; // a part inside a vertical scroller is reached by scrolling, not cut by a frame around the scroller
    for (let ancestor = part.parentElement; ancestor !== null && ancestor !== doc.body; ancestor = ancestor.parentElement) {
      const style = view.getComputedStyle(ancestor);
      if (style.position === 'fixed') break;
      const wasScrolling = scrollsDown;
      if (/^(auto|scroll)$/.test(style.overflowY)) scrollsDown = true;
      const clipsSideways = /^(hidden|clip|auto|scroll)$/.test(style.overflowX);
      const clipsUpDown = /^(hidden|clip)$/.test(style.overflowY) && !wasScrolling;
      if (!clipsSideways && !clipsUpDown) continue;
      const frame = ancestor.getBoundingClientRect();
      const sideways = clipsSideways && (box.left < frame.left - 0.5 || box.right > frame.right + 0.5);
      const upDown = clipsUpDown && (box.top < frame.top - 0.5 || box.bottom > frame.bottom + 0.5);
      const painted = (() => { const top = doc.elementFromPoint(Math.min(Math.max(box.left + box.width / 2, 0), view.innerWidth - 1), Math.min(Math.max(box.top + box.height / 2, 0), view.innerHeight - 1)); return top !== null && (top === part || part.contains(top) || top.contains(part)) && box.bottom <= view.innerHeight && box.top >= 0; })();
      if ((sideways || upDown) && !painted) { issues.push(`R2 ${name(part)} "${text}" is cut by ${ancestor.tagName.toLowerCase()}.${String(ancestor.className).slice(0, 24)}`); break; }
    }
    if ((part.tagName === 'INPUT' || part.classList.contains('ui-field-unit')) && part.scrollWidth > part.clientWidth + 1) issues.push(`R2 ${name(part)} "${part instanceof HTMLInputElement ? part.value : text}" text is cut ${part.scrollWidth - part.clientWidth}px`);
    if (part.tagName === 'LABEL' && part.scrollWidth > part.clientWidth + 1 && view.getComputedStyle(part).overflow !== 'visible') issues.push(`R2 label "${text}" is cut`);
  }
  for (const scroller of [root, ...root.querySelectorAll('*')]) {
    if (!shown(scroller)) continue;
    const style = view.getComputedStyle(scroller);
    if (/^(auto|scroll)$/.test(style.overflowX) && !scroller.hasAttribute('data-carousel') && scroller.scrollWidth > scroller.clientWidth + 1) issues.push(`R2 ${scroller.tagName.toLowerCase()}.${String(scroller.className).slice(0, 24)} scrolls sideways ${scroller.scrollWidth - scroller.clientWidth}px`);
    if (/^(auto|scroll)$/.test(style.overflowY) && scroller.scrollHeight > scroller.clientHeight + 1 && scroller.matches('.tab-section,.content-panel,.what-if-panel,.modal-body')) issues.push(`R2 ${scroller.tagName.toLowerCase()}.${String(scroller.className).slice(0, 24)} scrolls up and down ${scroller.scrollHeight - scroller.clientHeight}px`);
  }

  // Rule 10: a visible gap between a number box (its unit chip is inside it) and its up/down buttons.
  for (const field of root.querySelectorAll<HTMLInputElement>('.ui-field input[data-numinput]')) {
    const button = field.closest('.ui-field')?.querySelector('.num-stepper-btn');
    if (button === null || button === undefined || !shown(field) || !shown(button)) continue;
    const gap = button.getBoundingClientRect().left - field.getBoundingClientRect().right;
    if (gap < minStepperGapPx - 0.5) issues.push(`R10 ${field.closest('.ui-field')?.querySelector('label')?.textContent?.trim().slice(0, 16)} box to buttons gap is ${Math.round(gap)}px, needs ${minStepperGapPx}px`);
  }

  // Groups: inline controls share a label edge; a dropdown below its label has its own alignment.
  // The rules cover number boxes, counts and dropdowns; the radiator's free-text name is none of these.
  const columnSelector = '.vent-col,.pr-controls > div,.driver-columns > div,.box-fields-col,.what-if-panel,[role=dialog],.mob-np-body,.modal-body,.mob-content,.mob-sheet-body';
  const fields = [...root.querySelectorAll<HTMLElement>('.ui-field input:not([type=checkbox]):not([type=radio]):not([type=file]):not(.np-pr-name),select')].filter(shown).map(control => {
    const row = control.closest('.ui-field,.field,.mob-crow,.vpf-row,.what-if-fld,.ui-pick-field');
    const label = row?.querySelector('label');
    const box = control.getBoundingClientRect();
    const labelBox = label?.getBoundingClientRect();
    const stacked = row?.classList.contains('mob-crow-stack') === true
      && control instanceof HTMLSelectElement && labelBox !== undefined && box.top >= labelBox.bottom - 0.5;
    if (stacked && labelBox !== undefined && Math.round(box.x) !== Math.round(labelBox.x)) {
      issues.push('R3 stacked dropdown ' + name(control) + ' does not start at its label edge');
    }
    const wide = control.matches('select.mob-cselect-wide') && row !== null;
    if (wide) {
      const rowRight = row.getBoundingClientRect().right - parseFloat(view.getComputedStyle(row).paddingRight);
      if (Math.abs(box.right - rowRight) > 1) issues.push(`R4 wide dropdown ${name(control)} must extend to the row's right inset`);
    }
    const column = control.closest(columnSelector);
    return {
      stacked, wide, control, tag: control.tagName, label: (label?.textContent ?? '').trim().slice(0, 22), labelX: label === null || label === undefined ? -1 : Math.round(label.getBoundingClientRect().x),
      column: column === null ? 'root' : `${column.className}`.slice(0, 20), x: Math.round(box.x), right: Math.round(box.right), width: Math.round(box.width), height: Math.round(box.height), y: Math.round(box.y),
    };
  });
  const groups = new Map<string, typeof fields>();
  for (const f of fields) {
    if (f.labelX < 0) continue;
    const key = `${f.column}@${f.labelX}` + (f.stacked ? ' stacked' : '') + (f.wide ? ' full-width dropdowns' : '');
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  const needsMore = (select: HTMLSelectElement, width: number) => {
    const context = doc.createElement('canvas').getContext('2d');
    if (context === null) return false;
    const style = view.getComputedStyle(select);
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`; // the font shorthand reads back empty
    return context.measureText(select.selectedOptions[0]?.text ?? '').width + 42 > width; // text, the 16 px gutter, the arrow and the border
  };
  for (const [key, group] of groups) {
    if (group.length < 2) continue;
    const list = (pick: (f: (typeof group)[number]) => string) => group.map(f => `${f.label}:${pick(f)}`).join(', ');
    if (new Set(group.map(f => f.x)).size > 1) issues.push(`R3 ${key} value left edges differ: ${list(f => String(f.x))}`);
    if (root.matches('.what-if-panel')) {
      for (const f of group) {
        const expected = 102;
        if (f.width !== expected) issues.push(`R4 ${key} ${f.label} is ${f.width}px wide, needs ${expected}px`);
        const wrapper = f.control.closest('.num-input-wrap');
        if (wrapper !== null) {
          const width = Math.round(wrapper.getBoundingClientRect().width);
          if (width !== expected) issues.push(`R4 ${key} ${f.label} input wrapper is ${width}px wide, needs ${expected}px`);
        }
      }
    } else {
      const narrow = Math.min(...group.map(f => f.width));
      const widest = Math.max(...group.map(f => f.width));
      // A pick list may be wider than the narrowest box when its text needs it, or narrower than the widest when its text still fits (the 90 px short dropdowns, QO428).
      const sameEdge = group.filter(f => !(f.control instanceof HTMLSelectElement && ((f.width > narrow && needsMore(f.control, narrow)) || (f.width < widest && !needsMore(f.control, f.width)))));
      if (new Set(sameEdge.map(f => f.right)).size > 1 || new Set(sameEdge.map(f => f.width)).size > 1) issues.push(`R4 ${key} value widths differ: ${list(f => `${f.width}/${f.right}`)}`);
    }
    for (const tag of ['INPUT', 'SELECT']) {
      const same = group.filter(f => f.tag === tag);
      if (new Set(same.map(f => f.height)).size > 1) issues.push(`R5 ${key} ${tag.toLowerCase()} heights differ: ${same.map(f => `${f.label}:${f.height}`).join(', ')}`);
    }
  }
  // Rule 6: the same label in columns side by side sits at one y.
  const byLabel = new Map<string, typeof fields>();
  for (const f of fields) if (f.label !== '') byLabel.set(f.label, [...(byLabel.get(f.label) ?? []), f]);
  for (const [label, same] of byLabel) {
    const sideBySide = new Set(same.map(f => f.labelX)).size > 1 && new Set(same.map(f => f.column)).size === 1;
    if (sideBySide && Math.max(...same.map(f => f.y)) - Math.min(...same.map(f => f.y)) > 1) issues.push(`R6 "${label}" sits at different y in columns side by side: ${same.map(f => f.y).join(', ')}`);
  }
  // Rule 7: no two painted parts overlap, other than the parts joined inside one field.
  const owner = (el: Element) => el.closest('.ui-field') ?? el.closest('.num-input-wrap');
  // The painted part of a box: cut to the frame of every scrolling or clipping ancestor (a sheet's rows below its fold are not painted, so they overlap nothing).
  const painted = (part: Element) => {
    const box = part.getBoundingClientRect();
    let top = box.top, bottom = box.bottom, left = box.left, right = box.right;
    for (let ancestor = part.parentElement; ancestor !== null && ancestor !== doc.body; ancestor = ancestor.parentElement) {
      const style = view.getComputedStyle(ancestor);
      if (!/^(auto|scroll|hidden|clip)$/.test(style.overflowY)) continue;
      const frame = ancestor.getBoundingClientRect();
      top = Math.max(top, frame.top); bottom = Math.min(bottom, frame.bottom);
      if (/^(auto|scroll|hidden|clip)$/.test(style.overflowX)) { left = Math.max(left, frame.left); right = Math.min(right, frame.right); }
    }
    return {left, right, top, bottom};
  };
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const a = parts[i], b = parts[j];
    if (a === undefined || b === undefined || a.contains(b) || b.contains(a)) continue;
    if (owner(a) !== null && owner(a) === owner(b)) continue;
    const p = painted(a), q = painted(b);
    const across = Math.min(p.right, q.right) - Math.max(p.left, q.left), down = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
    if (across > 2 && down > 2) issues.push(`R7 ${name(a)} "${(a.textContent ?? '').trim().slice(0, 12)}" overlaps ${name(b)} "${(b.textContent ?? '').trim().slice(0, 12)}" by ${Math.round(across)}x${Math.round(down)}`);
  }
  return issues;
}

/**
 * The label gap (QO466.c12, QO449.c16: input fields must not sit far from their labels): in each group of fields (one column, one label edge), the blank between the end of the longest label's
 * text and its box is at most `maxGapPx`, and no label wraps onto a second line. A fault is one line naming the group.
 */
export function measureLabelGaps(root: Element, maxGapPx: number): string[] {
  const doc = root.ownerDocument;
  /** A box the charts read has a red dot after its label's text (QO532): the dot, its gap before and the same gap after count as text. */
  const dotRoom = (label: Element): number => {
    const dot = doc.defaultView?.getComputedStyle(label, '::after');
    if (dot === undefined) return 0;
    return dot.content === 'none' || dot.position !== 'absolute' ? 0 : 2 * parseFloat(dot.marginLeft) + parseFloat(dot.width);
  };
  const issues: string[] = [];
  const shown = (el: Element) => el.checkVisibility({visibilityProperty: true, opacityProperty: true}) && el.getBoundingClientRect().width > 0;
  const columnSelector = '.vent-col,.pr-controls > div,.driver-columns > div,.box-fields-col,.what-if-panel,[role=dialog],.modal-body,.two-col > div,.tab-section';
  const rows = [...root.querySelectorAll<HTMLElement>('.ui-field,.field,.mob-crow')].filter(shown).flatMap(row => {
    const label = row.querySelector<HTMLElement>(':scope > label');
    const control = row.querySelector<HTMLElement>('input:not([type=checkbox]):not([type=radio]):not([type=file]),select');
    if (label === null || control === null || !shown(label) || !shown(control) || (label.textContent ?? '').trim() === '') return [];
    const text = doc.createRange();
    text.selectNodeContents(label);
    const lines = new Set([...text.getClientRects()].filter(r => r.width > 0).map(r => Math.round(r.top))).size;
    const column = row.closest(columnSelector);
    return [{
      label: (label.textContent ?? '').trim().slice(0, 24), labelX: Math.round(label.getBoundingClientRect().x), textRight: text.getBoundingClientRect().right + dotRoom(label),
      boxX: control.getBoundingClientRect().x, lines, column: column === null ? 'root' : `${column.className}`.slice(0, 20),
    }];
  });
  const groups = new Map<string, typeof rows>();
  for (const r of rows) groups.set(`${r.column}@${r.labelX}`, [...(groups.get(`${r.column}@${r.labelX}`) ?? []), r]);
  for (const [key, group] of groups) {
    for (const r of group) if (r.lines > 1) issues.push(`G ${key} label "${r.label}" wraps onto ${r.lines} lines`);
    // A label stacked above its box (box starts left of the text's end) has no gap beside it.
    const beside = group.filter(r => r.boxX >= r.textRight - 0.5);
    if (beside.length === 0) continue;
    const longest = beside.reduce((a, b) => (b.textRight > a.textRight ? b : a));
    const gap = Math.min(...beside.map(r => r.boxX)) - longest.textRight;
    if (gap > maxGapPx + 0.5) issues.push(`G ${key} "${longest.label}" ends ${Math.round(gap)}px before its box (at most ${maxGapPx})`);
  }
  return issues;
}
