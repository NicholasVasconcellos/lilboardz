/**
 * Small pool of script workers. Each job gets a hard wall-clock kill on top of the
 * sandbox's own timeout; a killed worker is replaced. The queue is bounded.
 */
import { Worker } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { BoardError } from '../errors.js';
import type { ScriptJob, ScriptJobResult } from './worker.js';

export interface PoolOptions { size?: number; maxQueue?: number; graceMs?: number }

interface Slot { worker: Worker; busy: boolean }
interface Pending { user: string; job: Omit<ScriptJob, 'id'>; resolve: (r: ScriptJobResult) => void; reject: (e: unknown) => void }

const isTs = import.meta.url.endsWith('.ts');
const workerUrl = new URL(isTs ? './worker.ts' : './worker.js', import.meta.url);

export class ScriptPool {
  private slots: Slot[] = [];
  private queue: Pending[] = [];
  private nextId = 1;
  private closed = false;
  /** Users with a script queued or running. One at a time per user keeps the pool fair. */
  private active = new Set<string>();
  private readonly size: number;
  constructor(private readonly o: PoolOptions = {}) {
    this.size = o.size ?? Math.max(1, Math.min(4, availableParallelism() - 1));
  }

  private spawn(): Slot {
    const worker = new Worker(workerUrl, {
      execArgv: isTs ? ['--import', 'tsx'] : [],
      // Workers get no env: scripts can't reach it anyway, but keep secrets out of the heap entirely.
      env: {},
      resourceLimits: { maxOldGenerationSizeMb: 256, maxYoungGenerationSizeMb: 32, stackSizeMb: 4 },
    });
    worker.unref();
    const slot = { worker, busy: false };
    this.slots.push(slot);
    return slot;
  }

  run(user: string, job: Omit<ScriptJob, 'id'>): Promise<ScriptJobResult> {
    if (this.active.has(user)) return Promise.reject(new BoardError('rate_limited', 'you already have a script running; wait for it to finish'));
    if (this.closed) return Promise.reject(new BoardError('unavailable', 'shutting down'));
    if (this.queue.length >= (this.o.maxQueue ?? 50)) return Promise.reject(new BoardError('rate_limited', 'script queue full; retry shortly'));
    this.active.add(user);
    return new Promise<ScriptJobResult>((resolve, reject) => { this.queue.push({ user, job, resolve, reject }); this.pump(); })
      .finally(() => this.active.delete(user));
  }

  private pump() {
    while (this.queue.length) {
      let slot = this.slots.find((s) => !s.busy);
      if (!slot && this.slots.length < this.size) slot = this.spawn();
      if (!slot) return;
      this.dispatch(slot, this.queue.shift()!);
    }
  }

  private dispatch(slot: Slot, p: Pending) {
    slot.busy = true;
    const id = this.nextId++;
    const kill = setTimeout(() => {
      cleanup();
      void slot.worker.terminate();
      this.slots = this.slots.filter((s) => s !== slot);
      p.resolve({ id, ok: false, error: `timeout: script exceeded ${p.job.sandbox.timeoutMs} ms`, logs: '', ms: p.job.sandbox.timeoutMs, hostCalls: 0, writes: 0, deletes: 0, changed: 0 });
      this.pump();
    }, p.job.sandbox.timeoutMs + (this.o.graceMs ?? 1500));
    const onMessage = (r: ScriptJobResult) => {
      if (r.id !== id) return;
      cleanup(); slot.busy = false; p.resolve(r); this.pump();
    };
    const onError = (e: Error) => {
      cleanup();
      this.slots = this.slots.filter((s) => s !== slot);
      process.stderr.write(`[openboard-mcp] script worker crashed: ${e.message}\n`);
      p.resolve({ id, ok: false, error: 'script crashed (likely out of memory)', logs: '', ms: 0, hostCalls: 0, writes: 0, deletes: 0, changed: 0 });
      this.pump();
    };
    const cleanup = () => { clearTimeout(kill); slot.worker.off('message', onMessage); slot.worker.off('error', onError); };
    slot.worker.on('message', onMessage);
    slot.worker.on('error', onError);
    slot.worker.postMessage({ ...p.job, id });
  }

  async close() {
    this.closed = true;
    for (const p of this.queue.splice(0)) p.reject(new BoardError('unavailable', 'shutting down'));
    await Promise.all(this.slots.map((s) => s.worker.terminate()));
    this.slots = [];
  }
}
