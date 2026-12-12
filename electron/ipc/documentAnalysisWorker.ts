import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import type { SemanticDiffResult, SemanticDocument } from '../../src/features/semanticDiff/types';
import type { RedlineReport } from '../../src/features/redline/types';

const MAX_DOCUMENT_WORKERS = 2;
let activeWorkers = 0;
const waiters: Array<() => void> = [];

async function acquireWorkerSlot(signal?: AbortSignal): Promise<() => void> {
  if (signal?.aborted) throw new Error('DOCUMENT_CANCELED');
  if (activeWorkers >= MAX_DOCUMENT_WORKERS) {
    await new Promise<void>((resolve, reject) => {
      const start = () => { signal?.removeEventListener('abort', abort); resolve(); };
      const abort = () => {
        const index = waiters.indexOf(start);
        if (index >= 0) waiters.splice(index, 1);
        signal?.removeEventListener('abort', abort);
        reject(new Error('DOCUMENT_CANCELED'));
      };
      waiters.push(start);
      signal?.addEventListener('abort', abort, { once: true });
    });
  }
  activeWorkers += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    activeWorkers = Math.max(0, activeWorkers - 1);
    waiters.shift()?.();
  };
}

interface WorkerResponse { ok: boolean; result?: unknown; error?: string }

async function runDocumentWorker<T>(workerData: Record<string, unknown>, signal?: AbortSignal): Promise<T> {
  const release = await acquireWorkerSlot(signal);
  try {
    return await new Promise<T>((resolve, reject) => {
      let settled = false;
      let worker: Worker | undefined;
      const abort = () => finish(new Error('DOCUMENT_CANCELED'));
      const finish = (error?: Error, result?: T) => {
        if (settled) return;
        settled = true;
        signal?.removeEventListener('abort', abort);
        if (worker) void worker.terminate();
        if (error) reject(error); else resolve(result as T);
      };
      try {
        worker = new Worker(fileURLToPath(new URL('./documentAnalysisWorker.js', import.meta.url)), {
          workerData,
          resourceLimits: { maxOldGenerationSizeMb: 1024, stackSizeMb: 32 },
        });
      } catch (error) {
        finish(error instanceof Error ? error : new Error(String(error)));
        return;
      }
      worker.once('message', (message: WorkerResponse) => {
        if (message.ok) finish(undefined, message.result as T);
        else finish(new Error(message.error || '文档分析 Worker 执行失败'));
      });
      worker.once('error', (error) => finish(error));
      worker.once('exit', () => { if (!settled) finish(new Error('文档分析 Worker 未返回结果')); });
      signal?.addEventListener('abort', abort, { once: true });
    });
  } finally {
    release();
  }
}

export function compareSemanticDocumentsInWorker(left: SemanticDocument, right: SemanticDocument, signal?: AbortSignal): Promise<SemanticDiffResult> {
  return runDocumentWorker({ kind: 'semantic-diff', left, right }, signal);
}

export function buildRedlineReportInWorker(documents: SemanticDocument[], signal?: AbortSignal): Promise<RedlineReport> {
  return runDocumentWorker({ kind: 'redline', documents }, signal);
}
