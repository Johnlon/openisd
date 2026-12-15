/**
 * Sends a `SweepRequest` to the sweep worker and hands its reply back. Where there is no Worker
 * (Node tests) or the worker fails to load, the request runs on this thread instead, still
 * answered asynchronously as the worker would.
 */
import {failedSweepReply, type SweepComputer, type SweepReply, type SweepRequest} from './sweepRequest.js';
import {locationOf, placeOf} from './telemetry/browserListeners.js';

/** @param onWorkerFault told once when the worker fails to load or throws, with its message and place;
 *  the event stops at the worker, so the window never sees it as a masked "Script error.". Also told of a
 *  calculation that throws on this thread; that request is answered as failed (`SweepReply.failed`). */
export function sweepTransport(
  local: SweepComputer,
  onReply: (reply: SweepReply) => void,
  onWorkerFault: (fault: Error) => void = () => {},
): (req: SweepRequest) => void {
  // A calculation that throws is answered as failed, never left unanswered: the runner sends nothing more until the
  // request in flight has its reply. Each distinct fault is reported once, not once per step of a held spinner.
  const reported = new Set<string>();
  const runLocal = (req: SweepRequest): SweepReply => {
    try {
      return local.run(req);
    } catch (thrown) {
      const fault = thrown instanceof Error ? thrown : new Error(String(thrown));
      if (!reported.has(fault.message)) {
        reported.add(fault.message);
        onWorkerFault(fault);
      }
      return failedSweepReply(req.id, fault.message);
    }
  };
  const inThread = (req: SweepRequest) => queueMicrotask(() => onReply(runLocal(req)));
  if (typeof Worker === 'undefined') return inThread;

  let worker: Worker | null;
  try {
    worker = new Worker(new URL('./sweepWorker.ts', import.meta.url), {type: 'module'});
  } catch (thrown) {
    onWorkerFault(thrown instanceof Error ? thrown : new Error(String(thrown)));
    return inThread;
  }
  let sent: SweepRequest | null = null;
  worker.addEventListener('message', (e: MessageEvent<SweepReply>) => {
    sent = null;
    onReply(e.data);
  });
  worker.addEventListener('error', e => {
    e.preventDefault();
    const fault = e.error instanceof Error
      ? e.error
      : new Error(`sweep worker failed: ${placeOf(e.message, e.filename, e.lineno, e.colno)}`);
    const workerLocation = locationOf(e.filename, e.lineno, e.colno);
    if (!(e.error instanceof Error) && workerLocation !== '') {
      fault.stack = `${fault.name}: ${fault.message}\n    at ${workerLocation}`;
    }
    onWorkerFault(fault);
    worker?.terminate();
    worker = null;
    if (sent !== null) inThread(sent);
  });
  return req => {
    if (worker === null) { inThread(req); return; }
    sent = req;
    worker.postMessage(req);
  };
}
