import { ipcMain } from 'electron';
import type { Message, ModelConfig } from '../../src/types';
import type { RuntimeTask } from '../../src/features/runtime/api';
import { TEAM_ROLES, type TeamModelMap, type TeamRole, type TeamRoleResult } from '../../src/features/teams/types';
import { executeModelRequest } from './modelExecution';
import { callModelRequest } from './model';
import { estimateTextCost } from '../../src/features/routing/usageMetrics';
import { getRuntimeLedger, notifyRuntimeChanged, registerRuntimeTaskCanceller, registerRuntimeTaskExecutor } from '../workbench-runtime';

interface TeamCheckpoint {
  version: 1;
  goal: string;
  models: TeamModelMap;
  currentRoleIndex: number;
  roles: TeamRoleResult[];
  costs: Record<string, number>;
  submissionState: 'not-submitted' | 'submitting' | 'unknown' | 'completed';
}

const controllers = new Map<string, AbortController>();

function rolePrompt(role: TeamRole, goal: string, results: TeamRoleResult[]): string {
  const previous = results[results.length - 1]?.content ?? '';
  const analyst = results.find((item) => item.role === 'analyst')?.content ?? '';
  const critic = results.find((item) => item.role === 'critic')?.content ?? '';
  const reviewer = results.find((item) => item.role === 'reviewer')?.content ?? '';
  if (role === 'investigator') return `你是调查员。目标：${goal}\n只输出调查材料、原文依据和未覆盖项，不作最终结论。`;
  if (role === 'analyst') return `你是分析员。只整理以下调查材料，按事实、来源和待核查项分组，不添加外部信息：\n${previous}`;
  if (role === 'critic') return `你是质疑者。只检查以下分析中的矛盾、反证、缺口和可能误解，不迎合原结论：\n${previous}`;
  if (role === 'reviewer') return `你是复核员。复核以下分析与质疑，检查来源、计算和遗漏，输出可执行复核清单：\n${analyst}\n${critic}`;
  return `你是整理者。根据以下分析和复核清单生成最终交付文本，保留来源与未解决项，不新增事实：\n${analyst}\n${critic}\n${reviewer}`;
}

function modelForRole(checkpoint: TeamCheckpoint, role: TeamRole): ModelConfig {
  const model = checkpoint.models[role] ?? checkpoint.models.fallback;
  if (!model) throw new Error(`角色 ${role} 未配置模型`);
  return model;
}

async function executeTeamTask(task: RuntimeTask): Promise<void> {
  const ledger = await getRuntimeLedger();
  const checkpoint = task.checkpoint as unknown as TeamCheckpoint;
  if (!checkpoint || checkpoint.version !== 1 || !checkpoint.goal || !Array.isArray(checkpoint.roles)) throw new Error('团队任务检查点不完整');
  if (controllers.has(task.id)) throw new Error('团队任务正在运行');
  const controller = new AbortController();
  controllers.set(task.id, controller);
  const checkRunning = () => {
    if (controller.signal.aborted || ledger.task(task.id).status === 'cancelled') {
      controller.abort(new Error('团队任务已取消'));
      throw controller.signal.reason instanceof Error ? controller.signal.reason : new Error('团队任务已取消');
    }
  };
  try {
    while (checkpoint.currentRoleIndex < TEAM_ROLES.length) {
      checkRunning();
      const role = TEAM_ROLES[checkpoint.currentRoleIndex];
      const model = modelForRole(checkpoint, role);
      const startedAt = Date.now();
      checkpoint.submissionState = 'submitting';
      await ledger.checkpoint(task.id, { ...checkpoint });
      await ledger.step({ taskId: task.id, key: role, title: role, status: 'running' });
      notifyRuntimeChanged();
      try {
        const messages: Message[] = [{ id: `${task.id}-${role}`, role: 'user', content: rolePrompt(role, checkpoint.goal, checkpoint.roles), timestamp: startedAt, model: '' }];
        const response = await executeModelRequest(callModelRequest, messages, model, {
          requestId: `${task.id}:${role}`,
          taskId: task.id,
          parentTaskId: task.parentTaskId,
          kind: 'agent',
        });
        const estimate = estimateTextCost(response.usage, model.pricing);
        if (estimate) checkpoint.costs[estimate.currency] = (checkpoint.costs[estimate.currency] ?? 0) + estimate.cost;
        checkpoint.roles.push({
          role,
          modelId: model.id,
          modelName: model.name,
          status: 'completed',
          content: response.content,
          startedAt,
          completedAt: Date.now(),
          usage: response.usage,
          estimatedCost: estimate?.cost,
          currency: estimate?.currency,
        });
        checkpoint.currentRoleIndex += 1;
        checkpoint.submissionState = 'completed';
        await ledger.checkpoint(task.id, { ...checkpoint });
        await ledger.step({ taskId: task.id, key: role, title: role, status: 'completed', result: response.content });
        notifyRuntimeChanged();
      } catch (error) {
        checkpoint.roles.push({ role, modelId: model.id, modelName: model.name, status: 'failed', content: '', error: error instanceof Error ? error.message : String(error), startedAt, completedAt: Date.now() });
        throw error;
      }
    }
    const finalContent = checkpoint.roles.find((item) => item.role === 'editor')?.content ?? '';
    await ledger.finish(task.id, { roles: checkpoint.roles, finalContent, costByCurrency: checkpoint.costs });
    notifyRuntimeChanged();
  } catch (error) {
    if (checkpoint.submissionState === 'submitting') checkpoint.submissionState = 'unknown';
    if (!controller.signal.aborted) await ledger.checkpoint(task.id, { ...checkpoint }).catch(() => undefined);
    if (controller.signal.aborted) await ledger.cancel(task.id);
    else await ledger.finish(task.id, undefined, error instanceof Error ? error.message : String(error));
    notifyRuntimeChanged();
    throw error;
  } finally {
    controllers.delete(task.id);
  }
}

registerRuntimeTaskExecutor('team', async (task) => { await executeTeamTask(task); });
registerRuntimeTaskCanceller('team', (task) => { controllers.get(task.id)?.abort(new Error('团队任务已取消')); });

ipcMain.handle('team:run', async (_event, arg: { goal: string; models: TeamModelMap; parentTaskId?: string }) => {
  const goal = String(arg?.goal || '').trim();
  if (!goal) throw new Error('请输入团队任务目标');
  if (!arg.models || Object.values(arg.models).every((model) => !model)) throw new Error('请至少配置一个团队模型');
  const checkpoint: TeamCheckpoint = { version: 1, goal, models: arg.models, currentRoleIndex: 0, roles: [], costs: {}, submissionState: 'not-submitted' };
  const ledger = await getRuntimeLedger();
  const task = await ledger.create({ title: `Agent 团队：${goal.slice(0, 80)}`, kind: 'team', parentTaskId: arg.parentTaskId, checkpoint: { ...checkpoint } });
  await ledger.start(task.id);
  notifyRuntimeChanged();
  void executeTeamTask(task).catch(() => undefined);
  return { ok: true as const, taskId: task.id };
});
