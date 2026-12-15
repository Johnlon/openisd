import type { IndexedVersion } from './syncLedger.js';
import type {RoomShortfall} from '../repos/storageBackup.js';
import { newUuid } from '@openisd/design';
import { VersionId, type CloudError, type CloudFault, type ConflictCopy, type DocId, type FileId,
  type SyncActivity, type VersionDocId } from '@openisd/design/cloud';

/** Allocate once when capturing a user action. Keep this ID on retry. */
export function createVersionActionId(): VersionId {
  const id = VersionId.of(newUuid());
  if (id === null) throw new Error('Invalid generated version ID');
  return id;
}

interface CapturedAction {
  readonly actionId: VersionId;
  readonly doc: VersionDocId;
  readonly displayedBase: VersionId | null;
  /** Outcome of the originating operation, which has already attempted the local write. */
  readonly localWrite: 'done' | 'refused';
}

export type VersionAction = CapturedAction & (
  | { readonly action: 'save'; readonly payload: string; readonly newDocument: boolean }
  | { readonly action: 'delete'; readonly payload: null; readonly displayedBase: VersionId }
  | { readonly action: 'restore'; readonly payload: string; readonly displayedBase: VersionId; readonly source: VersionId }
  | { readonly action: 'choose'; readonly payload: string | null; readonly source: VersionId; readonly presentedTips: readonly VersionId[] }
);

export type VersionActionOutcome =
  | Extract<RunOutcome, { kind: 'reconnect' }>
  | { readonly kind: 'saved'; readonly version: VersionId; readonly fileId: FileId }
  | { readonly kind: 'refused'; readonly reason: 'legacyOwned' | 'localWrite' | 'invalidAction' }
  | { readonly kind: 'held'; readonly reason: 'accountUnknown' | 'inventoryIncomplete' | 'ownershipCollision' |
      'parentUnavailable' | 'dependencyFailed' }
  | { readonly kind: 'failed'; readonly reason: 'append' | 'readBack' | 'ledgerWrite'; readonly error?: CloudError };

export type RunOutcome =
  | {
      readonly kind: 'synced';
      readonly pulled: number;
      readonly pushed: number;
      readonly conflicts: readonly ConflictCopy[];
      readonly held: number;
      /** Local changes still not on Drive after the run. */
      readonly left: number;
      /** Duplicate Drive copies of a doc deleted by this run (the newest copy stays). */
      readonly removedDuplicates: number;
      /** Drive files of a kind this build does not know, left alone. */
      readonly skippedNewer: number;
    }
  | {
      readonly kind: 'stopped';
      readonly reason: 'offline' | 'quota';
      readonly pushedSoFar: number;
      readonly pendingLocal: number;
    }
  | { readonly kind: 'notConnected' }
  | { readonly kind: 'reconnect'; readonly pendingLocal: number }
  | {
      readonly kind: 'refused';
      readonly reason: 'noRoom';
      /** What the backup taken first saw when it did not fit. */
      readonly shortfall: RoomShortfall;
      readonly pendingLocal: number;
    }
  | {
      readonly kind: 'refused';
      readonly reason: 'bucketUnreadable';
      readonly pendingLocal: number;
    }
  | {
      readonly kind: 'failed';
      readonly fault: CloudFault;
      readonly pendingLocal: number;
    };

export interface SyncEngine {
  run(): Promise<RunOutcome>;
  pendingLocal(): number;
  /** The local docs Drive does not have as they are now. */
  notOnDrive(): readonly DocId[];
}

export interface VersionSyncEngine extends SyncEngine {
  /** The last verified tips for this document in the connected account. */
  readTips(id: DocId): readonly IndexedVersion[];
  /** Bind a local action to the current credential before handing it to a delivery queue. */
  captureVersionAction(action: VersionAction): () => Promise<VersionActionOutcome>;
  submitVersionAction(action: VersionAction): Promise<VersionActionOutcome>;
}

/** What a run says while it runs: that it started, and each push as it lands. */
export interface SyncProgress {
  started(): void;
  pushed(count: number): void;
  /** An item went to or came from Drive, or was kept twice. */
  moved(activity: SyncActivity): void;
}
