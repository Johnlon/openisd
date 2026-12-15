import type {ConfirmPort} from './confirmPort.js';

const STALE_STORE_PREFIX = "A newer OpenISD has updated this browser's saved data.";

export interface StaleStoreWriteDeps {
  readonly ask: ConfirmPort['ask'];
  readonly reload: () => void;
}

/** Whether an old tab's guarded storage write was refused after a newer build updated the store. */
export function isStaleStoreWrite(error: unknown): boolean {
  return error instanceof Error && (error.message.startsWith(STALE_STORE_PREFIX) || error.message.startsWith(`Error: ${STALE_STORE_PREFIX}`));
}

/** Ask once for a reload when this tab can no longer safely write to browser storage. */
export function handleStaleStoreWrite(deps: StaleStoreWriteDeps): (error: unknown) => boolean {
  let prompted = false;
  return error => {
    if (!isStaleStoreWrite(error)) return false;
    if (!prompted) {
      prompted = true;
      void deps.ask({
        title: 'Reload this tab',
        message: 'A newer OpenISD has updated your saved data. Reload this tab to continue editing.',
        confirmLabel: 'Reload',
        cancelLabel: 'Stay here',
      }).then(confirmed => { if (confirmed) deps.reload(); });
    }
    return true;
  };
}
