import { ipcMain } from 'electron';
import type { TaskKind } from '../../src/features/runtime/api';
import {
  validateRunbookSteps,
  type RunbookCheckpoint,
  type RunbookRunRequest,
  type RunbookRunResponse,
} from '../../src/features/runbooks/types';
import {
  getRuntimeLedger,
  notifyRuntimeChanged,
  registerRuntimeTaskCanceller,
  registerRuntimeTaskExecutor,
} from '../workbench-runtime';
import { cancelRunbookExecution, executeRunbookTask } from './runbook/executor';

/** The main integration thread will add this literal to TaskKind and the ledger whitelist. */
export const RUNBOOK_TASK_KIND = 'runbook' as TaskKind;

export type { RunbookRunRequest, RunbookRunResponse } from '../../src/features/runbooks/types';
export { executeRunbookTask } from './runbook/executor';

registerRuntimeTaskExecutor(RUNBOOK_TASK_KIND, executeRunbookTask);
registerRuntimeTaskCanceller(RUNBOOK_TASK_KIND, cancelRunbookExecution);

function validateRunRequest(arg: RunbookRunRequest): string | null {
  if (!arg || typeof arg.templateId !== 'string' || !arg.templateId.trim()) return 'Runbook 模板 ID 无效';
  if (typeof arg.title !== 'string' || !arg.title.trim() || arg.title.length > 200) return 'Runbook 名称需要 1–200 字';
  if (!Array.isArray(arg.models) || arg.models.length > 100) return 'Runbook 模型配置无效';
  if (!arg.variables || typeof arg.variables !== 'object' || Array.isArray(arg.variables)) return 'Runbook 变量必须是字符串字典';
  let total = 0;
  for (const [key, value] of Object.entries(arg.variables)) {
    if (!key.trim() || key.length > 100 || typeof value !== 'string') return 'Runbook 变量名或值无效';
    total += key.length + value.length;
    if (value.length > 1_000_000 || total > 12_000_000) return 'Runbook 变量总大小超过限制';
  }
  if (arg.maxParallel !== undefined && (!Number.isInteger(arg.maxParallel) || arg.maxParallel < 1 || arg.maxParallel > 8)) return '并行批次大小必须为 1–8';
  return validateRunbookSteps(arg.steps, arg.models);
}

export async function startRunbook(arg: RunbookRunRequest): Promise<RunbookRunResponse> {
  const validation = validateRunRequest(arg);
  if (validation) throw new Error(validation);
  const maxParallel = arg.maxParallel ?? 2;
  const checkpoint: RunbookCheckpoint = {
    version: 1,
    templateId: arg.templateId.trim(),
    title: arg.title.trim(),
    steps: structuredClone(arg.steps),
    variables: { ...arg.variables },
    models: structuredClone(arg.models),
    outputs: {},
    completedStepIds: [],
    skippedStepIds: [],
    failedStepIds: [],
    activeStepIds: [],
    artifacts: [],
    childTaskIds: {},
    costs: {},
    maxParallel,
  };
  const ledger = await getRuntimeLedger();
  const task = await ledger.create({
    title: `Runbook：${arg.title.trim()}`,
    kind: RUNBOOK_TASK_KIND,
    parentTaskId: arg.parentTaskId,
    workspaceId: arg.workspaceId,
    checkpoint: { ...checkpoint },
    ...(arg.idempotencyKey ? { idempotencyKey: arg.idempotencyKey } : {}),
  });
  if (task.status === 'queued') {
    const running = await ledger.start(task.id);
    notifyRuntimeChanged();
    void executeRunbookTask(running).catch(() => undefined);
  } else if (['failed', 'cancelled', 'interrupted', 'awaiting_action'].includes(task.status)) {
    throw new Error('相同幂等键的 Runbook 已存在，请从任务中心继续原任务');
  }
  return { ok: true, taskId: task.id };
}

ipcMain.handle('runbook:run', async (_event, arg: RunbookRunRequest): Promise<RunbookRunResponse> => startRunbook(arg));
