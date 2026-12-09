import {onBeforeUnmount, onMounted, shallowRef, watch, type Ref} from 'vue';

interface DriverNameHint {
  readonly text: string;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly above: boolean;
}

const HINT_GAP = 4;
const VIEWPORT_MARGIN = 8;
const MAX_HINT_WIDTH = 448;
const BELOW_SPACE_NEEDED = 64;

/** One floating name for the desktop list, outside the list's scrolling frame. */
export function useDriverLibraryNameHint(list: Ref<HTMLElement | null>) {
  const nameHint = shallowRef<DriverNameHint | null>(null);
  let hoveredName: HTMLElement | null = null;
  let focusedName: HTMLElement | null = null;

  function refreshNameHint(): void {
    const name = hoveredName ?? focusedName;
    const viewport = list.value;
    if (name === null || viewport === null || !viewport.contains(name) || name.scrollWidth <= name.clientWidth) {
      nameHint.value = null;
      return;
    }
    const rect = name.getBoundingClientRect();
    const visible = viewport.getBoundingClientRect();
    if (rect.bottom <= visible.top || rect.top >= visible.bottom) {
      nameHint.value = null;
      return;
    }
    const width = Math.min(MAX_HINT_WIDTH, document.documentElement.clientWidth - VIEWPORT_MARGIN * 2);
    const left = Math.max(VIEWPORT_MARGIN, Math.min(rect.left, document.documentElement.clientWidth - width - VIEWPORT_MARGIN));
    const above = window.innerHeight - rect.bottom < BELOW_SPACE_NEEDED;
    nameHint.value = {text: name.textContent ?? '', left, top: above ? rect.top - HINT_GAP : rect.bottom + HINT_GAP, width, above};
  }

  function labelOf(event: Event): HTMLElement | null {
    const button = event.currentTarget;
    return button instanceof HTMLElement ? button.querySelector('b') : null;
  }

  function hoverName(event: MouseEvent): void {
    hoveredName = event.type === 'mouseenter' ? labelOf(event) : null;
    refreshNameHint();
  }

  function focusName(event: FocusEvent): void {
    focusedName = event.type === 'focus' ? labelOf(event) : null;
    refreshNameHint();
  }

  watch(list, () => {
    hoveredName = null;
    focusedName = null;
    refreshNameHint();
  });
  onMounted(() => window.addEventListener('resize', refreshNameHint));
  onBeforeUnmount(() => window.removeEventListener('resize', refreshNameHint));

  return {nameHint, refreshNameHint, hoverName, focusName};
}
