import React from 'react';
import { FiFileText } from 'react-icons/fi';
import type { RuntimeTask } from '../runtime/api';
import type { RunbookCheckpoint, RunbookOutputs, RunbookTaskResult } from './types';

function outputsOf(task: RuntimeTask, checkpoint?: RunbookCheckpoint): RunbookOutputs {
  if (checkpoint?.outputs) return checkpoint.outputs;
  const result = task.result as RunbookTaskResult | undefined;
  return result?.outputs ?? {};
}

export const RunbookTaskDetails: React.FC<{
  task: RuntimeTask;
  onOpenArtifact?: (path: string) => void;
}> = ({ task, onOpenArtifact }) => {
  const checkpoint = task.checkpoint as unknown as RunbookCheckpoint | undefined;
  if (!checkpoint?.steps) return null;
  const outputs = outputsOf(task, checkpoint);
  const completed = new Set(checkpoint.completedStepIds ?? []);
  const skipped = new Set(checkpoint.skippedStepIds ?? []);
  const failed = new Set(checkpoint.failedStepIds ?? []);
  const active = new Set(checkpoint.activeStepIds ?? []);
  const statusOf = (id: string) => checkpoint.awaitingReviewStepId === id
    ? 'awaiting_action'
    : completed.has(id) ? 'completed'
      : skipped.has(id) ? 'skipped'
        : failed.has(id) ? 'failed'
          : active.has(id) ? 'running' : 'queued';
  return (
    <div className="space-y-3" data-testid="runbook-task-details">
      <div className="flex flex-wrap items-center gap-2 text-xs text-stone-500 dark:text-slate-400">
        <span>进度 {completed.size + skipped.size}/{checkpoint.steps.length}</span>
        <span>· 并行 {checkpoint.maxParallel}</span>
        {checkpoint.awaitingReviewStepId ? <span className="text-amber-600">· 等待人工审核：{checkpoint.awaitingReviewStepId}</span> : null}
        {Object.entries(checkpoint.costs ?? {}).map(([currency, cost]) => <span key={currency}>· {currency} {cost.toFixed(6)}</span>)}
      </div>
      <div className="space-y-2">
        {checkpoint.steps.map((step) => {
          const output = outputs[step.id];
          const status = statusOf(step.id);
          return (
            <details key={step.id} className="rounded-lg border border-stone-200 bg-white px-3 py-2 dark:border-slate-700 dark:bg-slate-900/40" open={status === 'failed' || status === 'awaiting_action'}>
              <summary className="cursor-pointer text-xs font-medium">
                <span className={status === 'failed' ? 'text-rose-600' : status === 'completed' ? 'text-emerald-600' : status === 'awaiting_action' ? 'text-amber-600' : ''}>{status}</span>
                <span className="ml-2">{step.title}</span>
                <span className="ml-2 font-normal text-stone-400">{step.kind} · {step.id}</span>
              </summary>
              <div className="mt-3 space-y-2">
                {step.review?.instructions ? <p className="text-xs text-amber-700 dark:text-amber-300">{step.review.instructions}</p> : null}
                {output ? <>
                  <pre className="max-h-72 overflow-auto whitespace-pre-wrap rounded bg-stone-50 p-2 font-sans text-xs text-stone-700 dark:bg-slate-950/60 dark:text-slate-300" data-testid={`runbook-output-${step.id}`}>{output.text}</pre>
                  <details>
                    <summary className="cursor-pointer text-[11px] text-stone-500">结构化结果 · {step.kind}</summary>
                    <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap text-[11px] text-stone-500 dark:text-slate-400">{JSON.stringify(output.data, null, 2)}</pre>
                  </details>
                </> : <p className="text-xs text-stone-400">尚未产生节点输出</p>}
                {output?.childTaskIds.length ? <p className="break-all text-[11px] text-stone-400">子任务：{output.childTaskIds.join('、')}</p> : null}
                {output?.artifacts.length ? <div className="flex flex-wrap gap-1.5">{output.artifacts.map((artifact) => <button key={`${artifact.path}-${artifact.kind}`} type="button" className="inline-flex items-center gap-1 rounded border border-stone-300 px-2 py-1 text-[11px] dark:border-slate-600" onClick={() => onOpenArtifact?.(artifact.path)}><FiFileText />{artifact.name}{artifact.bytes !== undefined ? ` · ${artifact.bytes} B` : ''}</button>)}</div> : null}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
};
