import type { RuntimeTask } from '../../../src/features/runtime/api';
import { getRuntimeLedger, notifyRuntimeChanged } from '../../workbench-runtime';
import {
  runbookConditionAllows,
  runbookStepDependencies,
  type RunbookCheckpoint,
  type RunbookStep,
  type RunbookStepOutput,
  type RunbookTaskResult,
} from '../../../src/features/runbooks/types';
import { completedRunbookOutput, executeRunbookNode, RunbookApprovalRequiredError, throwIfRunbookAborted } from './nodes';

const controllers = new Map<string, AbortController>();
const restarting = new Set<string>();

function validCheckpoint(value: unknown): value is RunbookCheckpoint {
  if (!value || typeof value !== 'object') return false;
  const checkpoint = value as Partial<RunbookCheckpoint>;
  return checkpoint.version === 1
    && Array.isArray(checkpoint.steps)
    && Array.isArray(checkpoint.models)
    && Boolean(checkpoint.variables && typeof checkpoint.variables === 'object')
    && Boolean(checkpoint.outputs && typeof checkpoint.outputs === 'object')
    && Array.isArray(checkpoint.completedStepIds)
    && Array.isArray(checkpoint.skippedStepIds)
    && Array.isArray(checkpoint.artifacts)
    && Boolean(checkpoint.childTaskIds && typeof checkpoint.childTaskIds === 'object');
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function mergeCosts(target: Record<string, number>, source?: Record<string, number>): void {
  for (const [currency, cost] of Object.entries(source ?? {})) target[currency] = (target[currency] ?? 0) + cost;
}

function finalResult(checkpoint: RunbookCheckpoint): RunbookTaskResult {
  const currencies = Object.keys(checkpoint.costs);
  return {
    outputs: checkpoint.outputs,
    artifacts: checkpoint.artifacts,
    files: checkpoint.artifacts,
    childTaskIds: checkpoint.childTaskIds,
    costByCurrency: checkpoint.costs,
    ...(currencies.length === 1 ? { estimatedCost: checkpoint.costs[currencies[0]], currency: currencies[0] } : {}),
  };
}

function checkpointAfterReview(checkpoint: RunbookCheckpoint, step: RunbookStep): RunbookStepOutput {
  const now = Date.now();
  return {
    stepId: step.id,
    kind: 'review',
    text: '已人工确认，允许后续步骤继续。',
    data: { approved: true, approvedAt: now, instructions: step.review?.instructions ?? step.prompt ?? '' },
    artifacts: [],
    childTaskIds: [],
    startedAt: checkpoint.outputs[step.id]?.startedAt ?? now,
    completedAt: now,
  };
}

export function cancelRunbookExecution(task: RuntimeTask): void {
  controllers.get(task.id)?.abort(new Error('Runbook 已取消'));
}

export async function executeRunbookTask(task: RuntimeTask): Promise<void> {
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as RunbookCheckpoint;
  if (!validCheckpoint(checkpoint)) throw new Error('Runbook 检查点不完整');
  const previous = controllers.get(task.id);
  if (previous) {
    if (!previous.signal.aborted) throw new Error('Runbook 正在运行');
    restarting.add(task.id);
    try {
      for (let index = 0; index < 100 && controllers.get(task.id) === previous; index += 1) {
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      if (controllers.get(task.id) === previous) throw new Error('上一次 Runbook 执行仍在清理，请稍后恢复');
    } finally {
      restarting.delete(task.id);
    }
  }
  checkpoint.failedStepIds ??= [];
  checkpoint.activeStepIds ??= [];
  checkpoint.costs ??= {};
  checkpoint.maxParallel = Math.max(1, Math.min(8, Math.floor(checkpoint.maxParallel || 2)));
  checkpoint.activeStepIds = [];
  const controller = new AbortController();
  controllers.set(task.id, controller);
  const completed = new Set(checkpoint.completedStepIds);
  const skipped = new Set(checkpoint.skippedStepIds);
  const failed = new Set(checkpoint.failedStepIds);

  const checkRunning = () => {
    if (controller.signal.aborted || ledger.task(task.id).status === 'cancelled') {
      if (!controller.signal.aborted) controller.abort(new Error('Runbook 已取消'));
      throwIfRunbookAborted(controller.signal);
    }
  };
  const saveCheckpoint = async () => {
    checkpoint.completedStepIds = [...completed];
    checkpoint.skippedStepIds = [...skipped];
    checkpoint.failedStepIds = [...failed];
    await ledger.checkpoint(task.id, { ...checkpoint });
  };
  const changed = () => notifyRuntimeChanged();

  const completeReview = async (step: RunbookStep) => {
    const output = checkpointAfterReview(checkpoint, step);
    checkpoint.outputs[step.id] = output;
    checkpoint.awaitingReviewStepId = undefined;
    completed.add(step.id);
    failed.delete(step.id);
    await saveCheckpoint();
    await ledger.step({ taskId: task.id, key: step.id, title: step.title, status: 'completed', result: output });
    changed();
  };

  const skipStep = async (step: RunbookStep, reason: string) => {
    skipped.add(step.id);
    failed.delete(step.id);
    checkpoint.activeStepIds = checkpoint.activeStepIds.filter((id) => id !== step.id);
    await saveCheckpoint();
    await ledger.step({ taskId: task.id, key: step.id, title: step.title, status: 'completed', result: { skipped: true, reason } });
    changed();
  };

  const runStep = async (step: RunbookStep) => {
    const startedAt = Date.now();
    failed.delete(step.id);
    checkpoint.activeStepIds = [...new Set([...checkpoint.activeStepIds, step.id])];
    await ledger.step({ taskId: task.id, key: step.id, title: step.title, status: 'running' });
    await saveCheckpoint();
    changed();
    try {
      checkRunning();
      const result = await executeRunbookNode({ task, step, checkpoint, ledger, signal: controller.signal, changed });
      checkRunning();
      const output = completedRunbookOutput(step, result, startedAt);
      checkpoint.outputs[step.id] = output;
      checkpoint.artifacts.push(...output.artifacts);
      mergeCosts(checkpoint.costs, output.costByCurrency);
      completed.add(step.id);
      failed.delete(step.id);
      checkpoint.activeStepIds = checkpoint.activeStepIds.filter((id) => id !== step.id);
      await ledger.step({ taskId: task.id, key: step.id, title: step.title, status: 'completed', result: output });
      await saveCheckpoint();
      changed();
    } catch (error) {
      checkpoint.activeStepIds = checkpoint.activeStepIds.filter((id) => id !== step.id);
      if (error instanceof RunbookApprovalRequiredError) {
        checkpoint.awaitingReviewStepId = step.id;
        await ledger.step({ taskId: task.id, key: step.id, title: step.title, status: 'running', result: { approvalRequired: true, pluginId: step.plugin?.id } });
        await saveCheckpoint();
        await ledger.awaitAction(task.id);
        changed();
        return;
      }
      if (!controller.signal.aborted && ledger.task(task.id).status !== 'cancelled') {
        failed.add(step.id);
        await ledger.step({ taskId: task.id, key: step.id, title: step.title, status: 'failed', error: errorMessage(error) }).catch(() => undefined);
        await saveCheckpoint().catch(() => undefined);
        changed();
      }
      throw error;
    }
  };

  try {
    if (checkpoint.awaitingReviewStepId) {
      const awaiting = checkpoint.steps.find((step) => step.id === checkpoint.awaitingReviewStepId && (step.kind === 'review' || step.kind === 'plugin'));
      if (!awaiting) throw new Error('等待恢复的人工审核步骤不存在');
      if (awaiting.kind === 'plugin') {
        checkpoint.approvedStepIds = [...new Set([...(checkpoint.approvedStepIds ?? []), awaiting.id])];
        checkpoint.awaitingReviewStepId = undefined;
        failed.delete(awaiting.id);
        await ledger.step({ taskId: task.id, key: awaiting.id, title: awaiting.title, status: 'completed', result: { approved: true, pluginId: awaiting.plugin?.id } });
        await saveCheckpoint();
        changed();
      } else {
        await completeReview(awaiting);
      }
    }

    while (completed.size + skipped.size < checkpoint.steps.length) {
      checkRunning();
      const unfinished = checkpoint.steps.filter((step) => !completed.has(step.id) && !skipped.has(step.id));
      const ready = unfinished.filter((step) => runbookStepDependencies(step).every((id) => completed.has(id) || skipped.has(id)));
      if (!ready.length) throw new Error('Runbook 没有可执行步骤，请检查依赖、条件或上次失败节点');

      const executable: RunbookStep[] = [];
      for (const step of ready) {
        if (step.enabled === false) {
          await skipStep(step, '步骤已禁用');
          continue;
        }
        if (!runbookConditionAllows(step.condition, checkpoint.variables, checkpoint.outputs)) {
          await skipStep(step, '执行条件不满足');
          continue;
        }
        executable.push(step);
      }
      if (!executable.length) continue;

      const nonReview = executable.filter((step) => step.kind !== 'review');
      if (!nonReview.length) {
        const review = executable[0];
        checkpoint.awaitingReviewStepId = review.id;
        checkpoint.activeStepIds = [];
        await ledger.step({ taskId: task.id, key: review.id, title: review.title, status: 'running' });
        await saveCheckpoint();
        await ledger.awaitAction(task.id);
        changed();
        return;
      }

      const batch = nonReview.slice(0, checkpoint.maxParallel);
      const settled = await Promise.allSettled(batch.map(runStep));
      if (checkpoint.awaitingReviewStepId) return;
      const rejection = settled.find((result): result is PromiseRejectedResult => result.status === 'rejected');
      if (rejection) throw rejection.reason;
    }

    checkRunning();
    await ledger.finish(task.id, finalResult(checkpoint));
    changed();
  } catch (error) {
    checkpoint.activeStepIds = [];
    if (controller.signal.aborted || ledger.task(task.id).status === 'cancelled') {
      if (!controller.signal.aborted) controller.abort(new Error('Runbook 已取消'));
      if (!restarting.has(task.id)) await ledger.cancel(task.id).catch(() => undefined);
    } else {
      await saveCheckpoint().catch(() => undefined);
      await ledger.finish(task.id, undefined, errorMessage(error));
    }
    changed();
    throw error;
  } finally {
    controllers.delete(task.id);
  }
}
