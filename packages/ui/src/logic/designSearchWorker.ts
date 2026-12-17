import type {SweepJob} from '@openisd/design';
import type {SweepSolveResult} from '@openisd/design/engine';
import type {SweepRequest, SweepReply} from './sweepRequest.js';

// Isolate a search from the live chart. Await each trial before constructing the next one.
export function searchSweeps() {
  const worker = new Worker(new URL('./sweepWorker.ts',import.meta.url),{type:'module'});
  let id=0;
  let rejectPending: ((reason:Error)=>void) | undefined;
  function run(job:SweepJob):Promise<SweepSolveResult> {
    return new Promise((resolve,reject)=>{
      rejectPending=reject;
      const request:SweepRequest={id:++id,job,withMax:false};
      worker.onerror=()=>reject(Error('Simulation worker unavailable. Reload and retry.'));
      worker.onmessage=({data}:MessageEvent<SweepReply>)=>{
        if (data.id!==request.id) return;
        rejectPending=undefined;
        if (data.failed) reject(Error(data.failed));
        else resolve(data.sweep);
      };
      worker.postMessage(request);
    });
  }
  return {run,terminate() {
    worker.terminate();
    rejectPending?.(Error('Search cancelled'));
    rejectPending=undefined;
  }};
}
