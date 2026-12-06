import { type SyncActivity, ProjectId, CLOUD_SYNC_EVENTS_KEPT, type CloudAttempt, type CloudAttemptOutcome, type CloudFault, type CloudFaultRecord, type CloudSyncEvent, type CloudSyncReport, type ConflictCopy, type SyncStatus } from '@openisd/design/cloud';
import type { CloudSession } from './cloudStore.js';
import type { SyncLedger } from './syncLedger.js';
import type { RunOutcome, SyncEngine } from './syncRun.js';
import type { SyncScheduler } from './syncScheduler.js';

export interface CloudSync {
  status(): SyncStatus;
  conflicts(): ConflictCopy[];
  /** What sync moved lately, newest first; kept with the sync state across a reload. */
  activity(): readonly SyncActivity[];
  /** The ids of the saved projects Drive does not have as they are now. */
  projectsNotOnDrive(): ReadonlySet<string>;
  watch(onChange: () => void): () => void;
  connect(): void;
  reconnect(): void;
  disconnect(): Promise<void>;
  syncNow(): Promise<void>;
  startSyncing(account: string): Promise<void>;
  conflictSeen(id: ConflictCopy['id']): void;
  onOutcome(outcome: RunOutcome): void;
  /** A run has started. */
  runStarted(): void;
  /** The running run moved an item, or kept one twice. */
  runMoved(activity: SyncActivity): void;
  /** The running run has pushed `count` items so far. */
  runPushed(count: number): void;
  /** Google refused to name the signed-in account. */
  accountRefused(fault: CloudFault): void;
  /** A pulled edit took project `name` out of the Bin; `editedOn` names the device. */
  restoredFromBin(name: string, editedOn: string): void;
  /** An open project held edits a pull would have replaced: they were saved as copy `copyId`,
   *  named `name`; `item` is the project's own name and `otherDevice` the device the pull came from. */
  projectKeptBoth(copyId: string, name: string, item: string, otherDevice: string): void;
  /** The grant, the last run, the pending count and the last fault (kept until a run succeeds). */
  diagnostics(): CloudSyncReport;
}

export interface CloudSyncDeps {
  readonly session: CloudSession;
  readonly scheduler: SyncScheduler;
  readonly ledger: SyncLedger;
  readonly engine: SyncEngine;
  readonly now: () => number;
}

export function createCloudSync(deps: CloudSyncDeps): CloudSync {
  const clock = deps.now;
  let lastRunOutcome: RunOutcome | null = null;
  let lastSyncAt_ms: number | null = null;
  let lastFault: CloudFaultRecord | null = null;
  let lastAttempt: CloudAttempt | null = null;
  let accountFault: CloudFaultRecord | null = null;
  const listeners = new Set<() => void>();
  /** Newest first, at most CLOUD_SYNC_EVENTS_KEPT; this page session only, never stored. */
  let events: readonly CloudSyncEvent[] = [];

  function record(event: CloudSyncEvent): void {
    events = [event, ...events].slice(0, CLOUD_SYNC_EVENTS_KEPT);
  }

  function noteActivity(activity: SyncActivity): void {
    deps.ledger.addActivity([activity]);
    record({ kind: 'activity', at_ms: activity.at_ms, activity });
  }

  function notify(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  function attemptOutcome(outcome: RunOutcome): CloudAttemptOutcome {
    switch (outcome.kind) {
      case 'synced': return { kind: 'synced', left: outcome.left, removedDuplicates: outcome.removedDuplicates };
      case 'stopped': return { kind: 'stopped', reason: outcome.reason, pushedSoFar: outcome.pushedSoFar };
      case 'notConnected': return { kind: 'notConnected' };
      case 'reconnect': return { kind: 'reconnect' };
      case 'refused':
        return outcome.reason === 'noRoom'
          ? { kind: 'refused', reason: 'noRoom', copyChars: outcome.shortfall.copyChars, storeChars: outcome.shortfall.storeChars }
          : { kind: 'refused', reason: 'bucketUnreadable' };
      case 'failed': return { kind: 'failed' };
    }
  }

  function onOutcome(outcome: RunOutcome): void {
    lastRunOutcome = outcome;
    const ended_ms = clock();
    const started_ms = lastAttempt?.kind === 'running' ? lastAttempt.started_ms : ended_ms;
    lastAttempt = { kind: 'ended', started_ms, ended_ms, outcome: attemptOutcome(outcome) };
    if (outcome.kind === 'failed') record({ kind: 'error', at_ms: ended_ms, fault: outcome.fault });
    if (outcome.kind === 'synced' && outcome.skippedNewer > 0) record({ kind: 'skipped', at_ms: ended_ms, count: outcome.skippedNewer });
    record({ kind: 'ended', at_ms: ended_ms, outcome: lastAttempt.outcome });
    if (outcome.kind === 'synced') {
      lastSyncAt_ms = clock();
      lastFault = null;
    }
    if (outcome.kind === 'failed') {
      lastFault = { fault: outcome.fault, at_ms: clock() };
    }
    notify();
  }

  function pendingChanges(): number {
    const local = deps.engine.pendingLocal();
    if (local > 0) {
      return local;
    }
    if (lastRunOutcome !== null) {
      switch (lastRunOutcome.kind) {
        case 'stopped':
        case 'reconnect':
        case 'refused':
        case 'failed':
          return lastRunOutcome.pendingLocal;
        case 'synced':
        case 'notConnected':
          break;
      }
    }
    return 0;
  }

  function status(): SyncStatus {
    const grant = deps.session.grant();
    if (grant.kind === 'none') {
      return { kind: 'off' };
    }

    const previous = deps.ledger.account();
    if (previous !== null && grant.account !== '' && grant.account !== previous) {
      return { kind: 'accountPaused', account: grant.account };
    }

    if (grant.kind === 'reconnect') {
      return {
        kind: 'reconnect',
        account: grant.account,
        changes: pendingChanges(),
      };
    }

    const account = grant.account;

    if (lastAttempt?.kind === 'running') {
      return { kind: 'syncing', account };
    }

    if (lastRunOutcome === null) {
      const pending = pendingChanges();
      return {
        kind: 'pending',
        account,
        at_ms: null,
        changes: pending,
        nextAt_ms: deps.scheduler.nextRunAt(),
      };
    }

    switch (lastRunOutcome.kind) {
      case 'synced': {
        if (lastRunOutcome.held > 0) {
          return {
            kind: 'held',
            account,
            at_ms: lastSyncAt_ms,
            heldDocs: lastRunOutcome.held,
          };
        }
        const pending = deps.engine.pendingLocal();
        if (pending > 0) {
          return {
            kind: 'pending',
            account,
            at_ms: lastSyncAt_ms,
            changes: pending,
            nextAt_ms: deps.scheduler.nextRunAt(),
          };
        }
        return {
          kind: 'synced',
          account,
          at_ms: lastSyncAt_ms ?? clock(),
          conflicts: deps.ledger.conflicts().length,
        };
      }

      case 'stopped': {
        // Offline only when the browser says so (the request layer decides); Drive asking to
        // slow down is a wait for the next run, not a lost connection.
        switch (lastRunOutcome.reason) {
          case 'offline':
            return { kind: 'offline', account, at_ms: lastSyncAt_ms, changes: pendingChanges() };
          case 'quota':
            return { kind: 'pending', account, at_ms: lastSyncAt_ms, changes: pendingChanges(), nextAt_ms: deps.scheduler.nextRunAt() };
        }
        break;
      }

      case 'notConnected': {
        return { kind: 'off' };
      }

      case 'reconnect': {
        return {
          kind: 'reconnect',
          account,
          changes: pendingChanges(),
        };
      }

      case 'refused': {
        return {
          kind: 'refused',
          account,
          reason: lastRunOutcome.reason,
        };
      }

      case 'failed': {
        return {
          kind: 'failed',
          account,
          fault: lastRunOutcome.fault,
          retryAt_ms: deps.scheduler.nextRunAt(),
        };
      }
    }
  }

  function conflicts(): ConflictCopy[] {
    return deps.ledger.conflicts();
  }

  function watch(onChange: () => void): () => void {
    listeners.add(onChange);
    return () => {
      listeners.delete(onChange);
    };
  }

  // Older ledgers have Drive metadata but no account field. Keep the current grant's
  // account before a user action replaces that grant.
  function rememberLegacyAccount(): void {
    if (deps.ledger.account() !== null) return;
    const grant = deps.session.grant();
    if (grant.kind !== 'none' && grant.account !== '' &&
        (deps.ledger.cursor() !== null || deps.ledger.rows().length > 0)) {
      deps.ledger.useAccount(grant.account);
    }
  }

  function connect(): void {
    rememberLegacyAccount();
    deps.session.beginConnect('connect');
  }

  function reconnect(): void {
    rememberLegacyAccount();
    deps.session.beginConnect('reconnect');
  }

  async function disconnect(): Promise<void> {
    rememberLegacyAccount();
    await deps.session.disconnect();
    deps.ledger.forgetAll();
    lastRunOutcome = null;
    lastSyncAt_ms = null;
    lastAttempt = null;
    lastFault = null;
    accountFault = null;
    notify();
  }

  async function syncNow(): Promise<void> {
    await deps.scheduler.syncNow();
  }

  function conflictSeen(id: ConflictCopy['id']): void {
    deps.ledger.clearConflict(id);
    notify();
  }

  return {
    status,
    conflicts,
    watch,
    connect,
    reconnect,
    disconnect,
    syncNow,
    startSyncing: account => deps.scheduler.startSyncing(account),
    conflictSeen,
    onOutcome,
    accountRefused: (fault) => {
      accountFault = { fault, at_ms: clock() };
      record({ kind: 'error', at_ms: accountFault.at_ms, fault });
      notify();
    },
    restoredFromBin: (name, editedOn) => {
      record({ kind: 'restoredFromBin', at_ms: clock(), name, editedOn });
      notify();
    },
    projectKeptBoth: (copyId, name, item, otherDevice) => {
      const id = ProjectId.of(copyId);
      if (id === null) return;
      const copy: ConflictCopy = { id, name, item, otherDevice, from: deps.ledger.deviceId(), at_ms: clock() };
      deps.ledger.addConflict(copy);
      noteActivity({ kind: 'keptBoth', at_ms: copy.at_ms, item: 'project', name: item, copyName: name, device: otherDevice });
      notify();
    },
    activity: () => deps.ledger.activity(),
    projectsNotOnDrive: () => new Set(deps.engine.notOnDrive().flatMap(id => id.kind === 'project' ? [id.uuid] : [])),
    runMoved: (activity) => {
      noteActivity(activity);
      notify();
    },
    runStarted: () => {
      lastAttempt = { kind: 'running', started_ms: clock(), pushed: 0 };
      record({ kind: 'started', at_ms: lastAttempt.started_ms });
      notify();
    },
    runPushed: (count) => {
      if (lastAttempt?.kind !== 'running') return;
      lastAttempt = { ...lastAttempt, pushed: count };
      notify();
    },
    diagnostics: () => ({
      grant: deps.session.grant(),
      lastAttempt,
      pendingChanges: pendingChanges(),
      lastFault,
      accountFault,
      events,
    }),
  };
}
