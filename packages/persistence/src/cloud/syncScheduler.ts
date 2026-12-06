import type { CloudSession } from './cloudStore.js';
import type { AccountNamer } from './accountNamer.js';
import type { SyncLedger } from './syncLedger.js';
import type { RunOutcome, SyncEngine } from './syncRun.js';

export interface SyncTriggers {
  onOpen(): void;
  onFocus(): void;
  onSave(): void;
  onReconnect(): void;
  onTick(): void;
}

export interface Timer {
  after(ms: number, f: () => void): () => void;
  every(ms: number, f: () => void): () => void;
}

export interface RunLock {
  withLock<T>(name: string, f: () => Promise<T>): Promise<T>;
}

export interface SyncSchedulerDeps {
  readonly engine: SyncEngine;
  readonly session: CloudSession;
  readonly ledger: SyncLedger;
  /** Names an unnamed account before each run. */
  readonly namer: AccountNamer;
  readonly timer: Timer;
  readonly now: () => number;
  readonly lock: RunLock;
  readonly visible: () => boolean;
  readonly onOutcome: (outcome: RunOutcome) => void;
  readonly debounce_ms: number;
  readonly focusGap_ms: number;
  readonly tick_ms: number;
}

export type SyncScheduler = SyncTriggers & {
  syncNow(): Promise<void>;
  startSyncing(account: string): Promise<void>;
  /** When the next run is due: the end of a save debounce, or the next tick, whichever is sooner. */
  nextRunAt(): number | null;
};

export function createSyncScheduler(deps: SyncSchedulerDeps): SyncScheduler {
  let running = false;
  let queued = false;
  let saveTimerCancel: (() => void) | null = null;
  let focusCooldown = false;
  let saveDueAt: number | null = null;
  let nextTickAt = deps.now() + deps.tick_ms;

  let queuedResolvers: (() => void)[] = [];
  let queuedRejecters: ((err: unknown) => void)[] = [];

  async function executeOneRun(): Promise<void> {
    await deps.lock.withLock('openisd-cloud-sync', async () => {
      if (deps.session.grant().kind === 'none') {
        return;
      }
      await deps.namer.nameIfUnknown();
      const grant = deps.session.grant();
      const previous = deps.ledger.account();
      if (grant.kind === 'connected' && previous && grant.account !== previous) {
        deps.onOutcome({ kind: 'reconnect', pendingLocal: deps.engine.pendingLocal() });
        return;
      }
      const outcome = await deps.engine.run();
      const current = deps.session.grant();
      if (outcome.kind === 'synced' && grant.kind === 'connected' && grant.account !== '' &&
          current.kind === 'connected' && current.account === grant.account) {
        deps.ledger.useAccount(grant.account);
      }
      deps.onOutcome(outcome);
    });
  }

  function requestRun(): Promise<void> {
    if (deps.session.grant().kind === 'none') {
      return Promise.resolve();
    }

    if (running) {
      queued = true;
      return new Promise<void>((resolve, reject) => {
        queuedResolvers.push(resolve);
        queuedRejecters.push(reject);
      });
    }

    running = true;
    return (async () => {
      try {
        await executeOneRun();
        while (queued) {
          if (deps.session.grant().kind === 'none') {
            queued = false;
            const resolvers = queuedResolvers;
            queuedResolvers = [];
            queuedRejecters = [];
            for (const r of resolvers) {
              r();
            }
            break;
          }
          queued = false;
          const resolvers = queuedResolvers;
          const rejecters = queuedRejecters;
          queuedResolvers = [];
          queuedRejecters = [];
          try {
            await executeOneRun();
            for (const r of resolvers) {
              r();
            }
          } catch (err) {
            for (const rej of rejecters) {
              rej(err);
            }
            throw err;
          }
        }
      } finally {
        running = false;
      }
    })();
  }

  function onOpen(): void {
    if (deps.session.grant().kind === 'none') {
      return;
    }
    void requestRun();
  }

  function onFocus(): void {
    if (deps.session.grant().kind === 'none') {
      return;
    }
    if (focusCooldown) {
      return;
    }
    focusCooldown = true;
    deps.timer.after(deps.focusGap_ms, () => {
      focusCooldown = false;
    });
    void requestRun();
  }

  function onSave(): void {
    if (deps.session.grant().kind === 'none') {
      return;
    }
    if (saveTimerCancel !== null) {
      saveTimerCancel();
      saveTimerCancel = null;
    }
    saveDueAt = deps.now() + deps.debounce_ms;
    saveTimerCancel = deps.timer.after(deps.debounce_ms, () => {
      saveTimerCancel = null;
      saveDueAt = null;
      if (deps.session.grant().kind !== 'none') {
        void requestRun();
      }
    });
  }

  function onReconnect(): void {
    if (deps.session.grant().kind === 'none') {
      return;
    }
    void requestRun();
  }

  function onTick(): void {
    if (deps.session.grant().kind === 'none') {
      return;
    }
    if (!deps.visible()) {
      return;
    }
    if (running) {
      return;
    }
    void requestRun();
  }

  async function startSyncing(account: string): Promise<void> {
    const accepted = await deps.lock.withLock('openisd-cloud-sync', async () => {
      const grant = deps.session.grant();
      if (grant.kind === 'none' || grant.account !== account || account === '' ||
          !deps.ledger.useAccount(account)) return false;
      if (grant.kind === 'reconnect') {
        // Consent applies to this account. A different account chosen during sign-in will pause again.
        deps.session.beginConnect('reconnect');
        return false;
      }
      return true;
    });
    if (accepted) await requestRun();
  }

  deps.timer.every(deps.tick_ms, () => {
    nextTickAt = deps.now() + deps.tick_ms;
    onTick();
  });

  function nextRunAt(): number | null {
    if (deps.session.grant().kind === 'none') return null;
    return saveDueAt === null ? nextTickAt : Math.min(saveDueAt, nextTickAt);
  }

  return {
    onOpen,
    onFocus,
    onSave,
    onReconnect,
    onTick,
    syncNow: requestRun,
    startSyncing,
    nextRunAt,
  };
}
