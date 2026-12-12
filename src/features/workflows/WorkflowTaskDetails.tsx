import React from 'react';
import type { RuntimeTask } from '../runtime/api';
import type { WorkflowOutputs, WorkflowStep } from './types';

export const WorkflowTaskDetails: React.FC<{ task: RuntimeTask }> = ({ task }) => {
  const checkpoint = task.checkpoint as {
    steps?: WorkflowStep[];
    currentStepIndex?: number;
    outputs?: WorkflowOutputs;
    costs?: Record<string, number>;
    awaitingReviewStepId?: string;
  } | undefined;
  if (!checkpoint?.steps) return null;
  return (
    <div className="space-y-2 rounded-lg border border-primary-200 bg-primary-50/50 p-3 dark:border-primary-900/50 dark:bg-primary-950/20" data-testid="workflow-task-details">
      <p className="text-xs font-medium">工作流进度 {Math.min(checkpoint.currentStepIndex ?? 0, checkpoint.steps.length)}/{checkpoint.steps.length}{checkpoint.awaitingReviewStepId ? ' · 等待人工确认' : ''}</p>
      {Object.entries(checkpoint.costs ?? {}).map(([currency, cost]) => <p key={currency} className="text-xs text-stone-500 dark:text-slate-400">估算费用 {currency} {cost.toFixed(6)}</p>)}
      <div className="space-y-1">{checkpoint.steps.map((step) => {
        const runtimeStep = task.steps.find((item) => item.key === step.id);
        const output = checkpoint.outputs?.[step.id];
        return <details key={step.id} className="rounded border border-stone-200 bg-white px-2 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900/40"><summary className="cursor-pointer">{runtimeStep?.status ?? 'queued'} · {step.title} · {step.kind}</summary>{output ? <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap font-sans text-stone-600 dark:text-slate-300">{output.text}</pre> : <p className="mt-1 text-stone-400 dark:text-slate-500">尚未完成</p>}{output?.candidates?.length ? <div className="mt-2 space-y-1">{output.candidates.map((candidate) => <p key={candidate.modelId} className={candidate.status === 'success' ? 'text-emerald-600' : 'text-rose-600'}>{candidate.modelName}: {candidate.status}</p>)}</div> : null}</details>;
      })}</div>
    </div>
  );
};
