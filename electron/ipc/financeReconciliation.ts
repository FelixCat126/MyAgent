import { app, ipcMain } from 'electron';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';
import {
  FINANCE_CN_IPC_CHANNELS,
  financeExceptionId,
  type FinanceReconciliationResult,
  type FinanceReconciliationRevisionInput,
  type FinanceReconciliationRunInput,
  type FinanceReviewInput,
} from '../../src/features/financeCn/api';
import {
  applyMappingOverrides,
  financeResultFingerprint,
  financeResultFromCheckpoint,
  financeSha256,
  freezeFinanceSource,
  initialFinanceCheckpoint,
  normalizeFinanceSource,
  reconcileFinanceCheckpoint,
  throwIfFinanceCancelled,
  validateFinanceRevisionArrays,
  validateFinanceRunInput,
  type FinanceReconciliationCheckpoint,
} from '../finance-reconciliation/source';
import { assertEntitlementEnabled } from './entitlement';
import {
  getRuntimeLedger,
  notifyRuntimeChanged,
  registerRuntimeTaskCanceller,
  registerRuntimeTaskExecutor,
} from '../workbench-runtime';

export const FINANCE_RECONCILIATION_TASK_KIND = 'finance-reconciliation' as TaskKind;
export const FINANCE_RECONCILIATION_REVISION_TASK_KIND = 'finance-reconciliation-revision' as TaskKind;
const controllers = new Map<string, AbortController>();

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function saveCheckpoint(taskId: string, checkpoint: FinanceReconciliationCheckpoint): Promise<void> {
  const ledger = await getRuntimeLedger();
  await ledger.checkpoint(taskId, checkpoint as unknown as Record<string, unknown>);
  notifyRuntimeChanged();
}

async function runningStep(taskId: string, key: string, title: string): Promise<void> {
  const ledger = await getRuntimeLedger();
  await ledger.step({ taskId, key, title, status: 'running' });
  notifyRuntimeChanged();
}

async function completedStep(taskId: string, key: string, title: string): Promise<void> {
  const ledger = await getRuntimeLedger();
  await ledger.step({ taskId, key, title, status: 'completed' });
  notifyRuntimeChanged();
}

export async function executeFinanceReconciliationTask(task: RuntimeTask): Promise<void> {
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as FinanceReconciliationCheckpoint;
  const controller = new AbortController();
  controllers.set(task.id, controller);
  try {
    if (!checkpoint || checkpoint.version !== 1 || !Array.isArray(checkpoint.sources) || !checkpoint.rootDirectory) {
      throw new Error('财务对账检查点不完整');
    }
    await assertEntitlementEnabled('finance-cn');
    for (let index = 0; index < checkpoint.sources.length; index += 1) {
      const source = checkpoint.sources[index];
      await assertEntitlementEnabled('finance-cn');
      throwIfFinanceCancelled(controller.signal);
      if (!source.snapshotPath) {
        const key = `source:${source.id}:snapshot:r${checkpoint.revision}`;
        await runningStep(task.id, key, `固化并校验 ${source.name}`);
        const destination = path.join(
          checkpoint.rootDirectory,
          'snapshots',
          checkpoint.lineageId,
          `${String(index + 1).padStart(2, '0')}-${source.id}-${randomUUID()}${path.extname(source.originalPath).toLowerCase()}`,
        );
        await freezeFinanceSource(source, destination, controller.signal);
        await saveCheckpoint(task.id, checkpoint);
        await completedStep(task.id, key, `固化并校验 ${source.name}`);
      }
      throwIfFinanceCancelled(controller.signal);
      if (!source.normalized) {
        const key = `source:${source.id}:normalize:r${checkpoint.revision}`;
        await runningStep(task.id, key, `严格读取 ${source.name} ${source.sheet}!${source.range}`);
        await normalizeFinanceSource(source, controller.signal);
        await saveCheckpoint(task.id, checkpoint);
        await completedStep(task.id, key, `严格读取 ${source.name} ${source.sheet}!${source.range}`);
      }
    }
    throwIfFinanceCancelled(controller.signal);
    if (!checkpoint.reconciliation) {
      await assertEntitlementEnabled('finance-cn');
      await runningStep(task.id, 'reconcile', '运行确定性财务对账引擎');
      checkpoint.reconciliation = reconcileFinanceCheckpoint(checkpoint);
      await saveCheckpoint(task.id, checkpoint);
      await completedStep(task.id, 'reconcile', '运行确定性财务对账引擎');
    }
    throwIfFinanceCancelled(controller.signal);
    const result = financeResultFromCheckpoint(task, checkpoint);
    checkpoint.fingerprint = result.fingerprint;
    await saveCheckpoint(task.id, checkpoint);
    await ledger.finish(task.id, result);
    notifyRuntimeChanged();
  } catch (error) {
    const current = ledger.task(task.id);
    if ((error as Error & { code?: string }).code === 'ENTITLEMENT_REQUIRED') {
      current.error = errorMessage(error);
      await ledger.awaitAction(task.id);
    } else if (current.status !== 'cancelled') {
      await ledger.finish(task.id, undefined, errorMessage(error));
    }
    notifyRuntimeChanged();
  } finally {
    controllers.delete(task.id);
  }
}

registerRuntimeTaskExecutor(FINANCE_RECONCILIATION_TASK_KIND, executeFinanceReconciliationTask);
registerRuntimeTaskExecutor(FINANCE_RECONCILIATION_REVISION_TASK_KIND, executeFinanceReconciliationTask);
registerRuntimeTaskCanceller(FINANCE_RECONCILIATION_TASK_KIND, (task) => {
  controllers.get(task.id)?.abort(new Error('财务对账已取消'));
});
registerRuntimeTaskCanceller(FINANCE_RECONCILIATION_REVISION_TASK_KIND, (task) => {
  controllers.get(task.id)?.abort(new Error('财务对账修订已取消'));
});

function existingTaskResponse(task: RuntimeTask): { ok: true; taskId: string } {
  if (['failed', 'cancelled', 'interrupted', 'awaiting_action'].includes(task.status)) {
    throw new Error('相同财务任务已存在，请从任务中心继续原任务');
  }
  return { ok: true, taskId: task.id };
}

export async function startFinanceReconciliation(input: FinanceReconciliationRunInput): Promise<{ ok: true; taskId: string }> {
  await assertEntitlementEnabled('finance-cn');
  const request = validateFinanceRunInput(input);
  const ledger = await getRuntimeLedger();
  const idempotencyKey = `finance-reconciliation:${request.requestId}:${financeSha256({
    sources: request.sources,
    title: request.title,
    workspaceId: request.workspaceId,
  })}`;
  const task = await ledger.create({
    title: request.title?.trim() || '财务对账',
    kind: FINANCE_RECONCILIATION_TASK_KIND,
    ...(request.workspaceId ? { workspaceId: request.workspaceId } : {}),
    idempotencyKey,
    checkpoint: { placeholder: true },
  });
  if (task.status !== 'queued') return existingTaskResponse(task);
  const rootDirectory = process.env.MYAGENT_TEST_MODE === '1' && request.outputDirectory
    ? path.resolve(request.outputDirectory)
    : path.join(app.getPath('documents'), 'MyAgent', 'FinanceCn', task.id);
  const checkpoint = initialFinanceCheckpoint(task.id, request, rootDirectory);
  const running = await ledger.start(task.id);
  await ledger.checkpoint(task.id, checkpoint as unknown as Record<string, unknown>);
  notifyRuntimeChanged();
  void executeFinanceReconciliationTask(running);
  return { ok: true, taskId: task.id };
}

ipcMain.handle(FINANCE_CN_IPC_CHANNELS.run, async (_event, input: FinanceReconciliationRunInput) => {
  try { return await startFinanceReconciliation(input); }
  catch (error) { return { ok: false as const, error: errorMessage(error) }; }
});

export async function startFinanceRevision(input: FinanceReconciliationRevisionInput): Promise<{ ok: true; taskId: string }> {
  await assertEntitlementEnabled('finance-cn');
  if (!input || typeof input.taskId !== 'string' || !input.taskId.trim()) throw new Error('修订缺少来源任务');
  validateFinanceRevisionArrays(input);
  const ledger = await getRuntimeLedger();
  const baseTask = ledger.task(input.taskId);
  if (![FINANCE_RECONCILIATION_TASK_KIND, FINANCE_RECONCILIATION_REVISION_TASK_KIND].includes(baseTask.kind as TaskKind)
    || baseTask.status !== 'completed') throw new Error('只能从已完成的对账版本创建修订');
  const base = baseTask.checkpoint as unknown as FinanceReconciliationCheckpoint;
  if (!base || base.version !== 1 || !base.reconciliation || !base.sources.every((source) => source.snapshotPath && source.sha256)) {
    throw new Error('原对账版本缺少来源快照或结果');
  }
  const lineageId = base.lineageId || baseTask.id;
  const idempotencyKey = `finance-reconciliation-revision:${baseTask.id}:${financeSha256({
    amountOverrides: input.amountOverrides ?? [],
    mappingOverrides: input.mappingOverrides ?? [],
    manualAllocations: input.manualAllocations ?? [],
  })}`;
  const existing = ledger.state.tasks.find((task) => task.idempotencyKey === idempotencyKey);
  if (existing) return existingTaskResponse(existing);
  const active = ledger.state.tasks.some((task) => task.kind === FINANCE_RECONCILIATION_REVISION_TASK_KIND
    && ['queued', 'running', 'awaiting_action', 'interrupted'].includes(task.status)
    && (task.checkpoint as unknown as FinanceReconciliationCheckpoint | undefined)?.lineageId === lineageId);
  if (active) throw new Error('该对账已有修订任务在进行，请先继续或停止原任务');
  const task = await ledger.create({
    title: `${baseTask.title} · 修订 v${base.revision + 1}`,
    kind: FINANCE_RECONCILIATION_REVISION_TASK_KIND,
    ...(baseTask.workspaceId ? { workspaceId: baseTask.workspaceId } : {}),
    parentTaskId: baseTask.id,
    idempotencyKey,
    checkpoint: { placeholder: true },
  });
  if (task.status !== 'queued') return existingTaskResponse(task);
  const now = Date.now();
  const checkpoint = structuredClone(base);
  checkpoint.parentTaskId = baseTask.id;
  checkpoint.revision = base.revision + 1;
  checkpoint.lineageId = lineageId;
  checkpoint.amountOverrides = [
    ...checkpoint.amountOverrides,
    ...(input.amountOverrides ?? []).map((item) => ({ ...structuredClone(item), createdAt: now })),
  ];
  const mappingOverrides = (input.mappingOverrides ?? []).map((item) => ({ ...structuredClone(item), createdAt: now }));
  checkpoint.mappingOverrides = [...checkpoint.mappingOverrides, ...mappingOverrides];
  checkpoint.manualAllocations = [
    ...checkpoint.manualAllocations,
    ...(input.manualAllocations ?? []).map((item) => ({ ...structuredClone(item), createdAt: now })),
  ];
  checkpoint.reviewDecisions = [];
  checkpoint.reconciliation = undefined;
  checkpoint.fingerprint = undefined;
  checkpoint.deliveries = [];
  applyMappingOverrides(checkpoint, mappingOverrides);
  const running = await ledger.start(task.id);
  await ledger.checkpoint(task.id, checkpoint as unknown as Record<string, unknown>);
  notifyRuntimeChanged();
  void executeFinanceReconciliationTask(running);
  return { ok: true, taskId: task.id };
}

ipcMain.handle(FINANCE_CN_IPC_CHANNELS.revise, async (_event, input: FinanceReconciliationRevisionInput) => {
  try { return await startFinanceRevision(input); }
  catch (error) { return { ok: false as const, error: errorMessage(error) }; }
});

ipcMain.handle(FINANCE_CN_IPC_CHANNELS.review, async (_event, input: FinanceReviewInput) => {
  try {
    await assertEntitlementEnabled('finance-cn');
    if (!input || !['reviewed', 'rejected'].includes(input.decision)
      || typeof input.reason !== 'string' || !input.reason.trim() || input.reason.length > 500) {
      throw new Error('复核决定或理由无效');
    }
    const exceptionIds = [...new Set(input.exceptionIds?.filter((id) => typeof id === 'string' && id.trim()).map((id) => id.trim()) ?? [])];
    if (!exceptionIds.length || exceptionIds.length > 500) throw new Error('复核事项为空或过多');
    const ledger = await getRuntimeLedger();
    const task = ledger.task(input.taskId);
    if (![FINANCE_RECONCILIATION_TASK_KIND, FINANCE_RECONCILIATION_REVISION_TASK_KIND].includes(task.kind as TaskKind)
      || task.status !== 'completed') throw new Error('只能复核已完成的对账版本');
    const result = task.result as FinanceReconciliationResult;
    const available = new Set(result.reconciliation.exceptions.map(financeExceptionId));
    if (exceptionIds.some((id) => !available.has(id))) throw new Error('复核事项不存在或已随修订变化');
    const decisions = [
      ...result.reviewDecisions.filter((decision) => !exceptionIds.includes(decision.exceptionId)),
      ...exceptionIds.map((exceptionId) => ({
        exceptionId,
        decision: input.decision,
        reason: input.reason.trim(),
        decidedAt: Date.now(),
      })),
    ];
    const next: FinanceReconciliationResult = { ...result, reviewDecisions: decisions, fingerprint: '' };
    next.fingerprint = financeResultFingerprint(next);
    task.result = next;
    task.updatedAt = Date.now();
    const checkpoint = task.checkpoint as unknown as FinanceReconciliationCheckpoint;
    checkpoint.reviewDecisions = structuredClone(decisions);
    checkpoint.fingerprint = next.fingerprint;
    await ledger.save();
    notifyRuntimeChanged();
    return { ok: true as const };
  } catch (error) {
    return { ok: false as const, error: errorMessage(error) };
  }
});
