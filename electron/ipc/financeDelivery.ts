import { ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { RuntimeTask, TaskKind } from '../../src/features/runtime/api';
import {
  FINANCE_CN_IPC_CHANNELS,
  type FinanceDeliveryRequest,
  type FinanceDeliveryResult,
  type FinanceReconciliationResult,
} from '../../src/features/financeCn/api';
import {
  createFinanceGeneration,
  readPublishedFinanceGeneration,
} from '../finance-reconciliation/delivery';
import {
  financeResultFingerprint,
  throwIfFinanceCancelled,
  type FinanceReconciliationCheckpoint,
} from '../finance-reconciliation/source';
import { assertEntitlementEnabled } from './entitlement';
import {
  FINANCE_RECONCILIATION_REVISION_TASK_KIND,
  FINANCE_RECONCILIATION_TASK_KIND,
} from './financeReconciliation';
import {
  getRuntimeLedger,
  notifyRuntimeChanged,
  registerRuntimeTaskCanceller,
  registerRuntimeTaskExecutor,
} from '../workbench-runtime';

export const FINANCE_DELIVERY_TASK_KIND = 'finance-delivery' as TaskKind;
const controllers = new Map<string, AbortController>();

interface FinanceDeliveryCheckpoint {
  version: 1;
  sourceTaskId: string;
  sourceFingerprint: string;
  generationId: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function pathExists(filePath: string): Promise<boolean> {
  try { await fs.lstat(filePath); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function recordDelivery(sourceTaskId: string, delivery: FinanceDeliveryResult): Promise<void> {
  const ledger = await getRuntimeLedger();
  const sourceTask = ledger.task(sourceTaskId);
  if (sourceTask.status !== 'completed') throw new Error('来源对账任务已变化，拒绝登记交付');
  const result = sourceTask.result as FinanceReconciliationResult;
  if (financeResultFingerprint(result) !== delivery.manifest.sourceFingerprint) {
    throw new Error('来源对账已变化，请基于最新修订或复核状态重新交付');
  }
  const deliveries = [...(result.deliveries ?? []).filter((item) => item.generationId !== delivery.record.generationId), delivery.record];
  sourceTask.result = { ...result, deliveries };
  sourceTask.updatedAt = Date.now();
  const checkpoint = sourceTask.checkpoint as unknown as FinanceReconciliationCheckpoint;
  checkpoint.deliveries = structuredClone(deliveries);
  await ledger.save();
}

export async function executeFinanceDeliveryTask(task: RuntimeTask): Promise<void> {
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as FinanceDeliveryCheckpoint;
  const controller = new AbortController();
  controllers.set(task.id, controller);
  let staging = '';
  try {
    if (!checkpoint || checkpoint.version !== 1 || !checkpoint.sourceTaskId || !checkpoint.generationId) {
      throw new Error('财务交付检查点不完整');
    }
    await assertEntitlementEnabled('finance-cn');
    const sourceTask = ledger.task(checkpoint.sourceTaskId);
    if (![FINANCE_RECONCILIATION_TASK_KIND, FINANCE_RECONCILIATION_REVISION_TASK_KIND].includes(sourceTask.kind as TaskKind)
      || sourceTask.status !== 'completed') throw new Error('只能交付已完成的对账版本');
    const result = sourceTask.result as FinanceReconciliationResult;
    if (!result?.reconciliation || financeResultFingerprint(result) !== checkpoint.sourceFingerprint) {
      throw new Error('来源对账已变化，请基于最新版本重新生成交付');
    }
    const sourceCheckpoint = sourceTask.checkpoint as unknown as FinanceReconciliationCheckpoint;
    if (!sourceCheckpoint?.rootDirectory) throw new Error('来源对账缺少持久化目录');
    const root = path.join(sourceCheckpoint.rootDirectory, 'deliveries');
    const final = path.join(root, checkpoint.generationId);
    staging = path.join(root, `.staging-${checkpoint.generationId}`);
    await fs.mkdir(root, { recursive: true, mode: 0o700 });
    throwIfFinanceCancelled(controller.signal);

    let delivery: FinanceDeliveryResult;
    if (await pathExists(final)) {
      delivery = await readPublishedFinanceGeneration({
        final,
        generationId: checkpoint.generationId,
        sourceTaskId: sourceTask.id,
        sourceFingerprint: checkpoint.sourceFingerprint,
      });
    } else {
      await fs.rm(staging, { recursive: true, force: true });
      await fs.mkdir(staging, { recursive: false, mode: 0o700 });
      await assertEntitlementEnabled('finance-cn');
      delivery = await createFinanceGeneration({
        staging,
        final,
        generationId: checkpoint.generationId,
        sourceTask,
        result,
        signal: controller.signal,
      });
    }
    throwIfFinanceCancelled(controller.signal);
    await recordDelivery(sourceTask.id, delivery);
    await ledger.finish(task.id, delivery);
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
    if (staging) await fs.rm(staging, { recursive: true, force: true }).catch(() => undefined);
    controllers.delete(task.id);
  }
}

registerRuntimeTaskExecutor(FINANCE_DELIVERY_TASK_KIND, executeFinanceDeliveryTask);
registerRuntimeTaskCanceller(FINANCE_DELIVERY_TASK_KIND, (task) => {
  controllers.get(task.id)?.abort(new Error('财务交付已取消'));
});

export async function startFinanceDelivery(input: FinanceDeliveryRequest): Promise<{ ok: true; taskId: string }> {
  await assertEntitlementEnabled('finance-cn');
  if (!input || typeof input.taskId !== 'string' || !input.taskId.trim()) throw new Error('财务交付缺少来源任务');
  const ledger = await getRuntimeLedger();
  const sourceTask = ledger.task(input.taskId);
  if (![FINANCE_RECONCILIATION_TASK_KIND, FINANCE_RECONCILIATION_REVISION_TASK_KIND].includes(sourceTask.kind as TaskKind)
    || sourceTask.status !== 'completed') throw new Error('只能为已完成的对账版本生成交付包');
  const result = sourceTask.result as FinanceReconciliationResult | undefined;
  if (!result?.reconciliation) throw new Error('来源对账成果不完整');
  const sourceFingerprint = financeResultFingerprint(result);
  if (sourceFingerprint !== result.fingerprint) throw new Error('来源对账指纹无效');
  const task = await ledger.create({
    title: `${sourceTask.title} · 交付 v${result.revision}`,
    kind: FINANCE_DELIVERY_TASK_KIND,
    ...(sourceTask.workspaceId ? { workspaceId: sourceTask.workspaceId } : {}),
    parentTaskId: sourceTask.id,
    idempotencyKey: `finance-delivery:${sourceTask.id}:${sourceFingerprint}`,
    checkpoint: {
      version: 1,
      sourceTaskId: sourceTask.id,
      sourceFingerprint,
      generationId: randomUUID(),
    } satisfies FinanceDeliveryCheckpoint,
  });
  if (task.status !== 'queued') {
    if (['failed', 'cancelled', 'interrupted', 'awaiting_action'].includes(task.status)) {
      throw new Error('相同交付任务已存在，请从任务中心继续原任务');
    }
    return { ok: true, taskId: task.id };
  }
  const running = await ledger.start(task.id);
  notifyRuntimeChanged();
  void executeFinanceDeliveryTask(running);
  return { ok: true, taskId: task.id };
}

ipcMain.handle(FINANCE_CN_IPC_CHANNELS.deliver, async (_event, input: FinanceDeliveryRequest) => {
  try { return await startFinanceDelivery(input); }
  catch (error) { return { ok: false as const, error: errorMessage(error) }; }
});
