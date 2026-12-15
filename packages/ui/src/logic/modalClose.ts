import {useEscToClose} from './useEscToClose.js';

/** Shared Escape and backdrop dismissal. The press must begin and end on the backdrop. */
export function useModalClose(isOpen: () => boolean, close: () => void, canCloseFromBackdrop = true) {
  useEscToClose(isOpen, close);
  let startedOnBackdrop = false;
  return {
    close,
    onPointerDown(event: PointerEvent): void {
      startedOnBackdrop = event.target === event.currentTarget;
    },
    onPointerUp(event: PointerEvent): void {
      if (canCloseFromBackdrop && startedOnBackdrop && event.target === event.currentTarget) close();
      startedOnBackdrop = false;
    },
  };
}
