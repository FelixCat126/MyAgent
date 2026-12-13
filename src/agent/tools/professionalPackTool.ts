import type { FileInfo } from '../../types';
import type { RuntimeTask } from '../../features/runtime/api';
import { useMatterStore } from '../../features/matters/store';
import { useChatStore } from '../../store/chatStore';
import { createAgentCancelledError } from '../browser/agentBrowserController';

export const ALLOWED_AGENT_PACK_IDS = new Set([
  'finance-cn',
  'ip-cn',
  'lawyer-cn',
  'medical-research-cn',
] as const);

export type AllowedAgentPackId = 'finance-cn' | 'ip-cn' | 'lawyer-cn' | 'medical-research-cn';

export interface ProfessionalPackToolCall {
  packId: string;
  executionId?: string;
  input: Record<string, unknown>;
}

const DEFAULT_TASK_TIMEOUT_MS = 45_000;

async function waitForPackTask(
  taskId: string,
  shouldCancel?: () => boolean,
  timeoutMs = DEFAULT_TASK_TIMEOUT_MS,
): Promise<RuntimeTask | undefined> {
  const isTerminal = (task?: RuntimeTask): boolean =>
    Boolean(task && ['completed', 'failed', 'cancelled', 'awaiting_action'].includes(task.status));

  const initial = await window.electron.runtimeGetState();
  const existing = initial.tasks.find((task) => task.id === taskId);
  if (isTerminal(existing)) return existing;

  return new Promise<RuntimeTask | undefined>((resolve, reject) => {
    let settled = false;
    let unsubscribe = () => {};
    let timer: ReturnType<typeof setTimeout> | undefined;
    let poll: ReturnType<typeof setInterval> | undefined;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      unsubscribe();
      if (timer) clearTimeout(timer);
      if (poll) clearInterval(poll);
      fn();
    };

    if (typeof window.electron.onRuntimeChanged === 'function') {
      unsubscribe = window.electron.onRuntimeChanged((snapshot) => {
        const found = snapshot.tasks.find((task) => task.id === taskId);
        if (isTerminal(found)) finish(() => resolve(found));
      });
    }

    poll = setInterval(() => {
      if (shouldCancel?.()) {
        void window.electron.runtimeCancelTask?.(taskId);
        finish(() => reject(createAgentCancelledError()));
        return;
      }
      void window.electron.runtimeGetState().then((snapshot) => {
        const found = snapshot.tasks.find((task) => task.id === taskId);
        if (isTerminal(found)) finish(() => resolve(found));
      }).catch(() => undefined);
    }, 180);

    timer = setTimeout(() => {
      finish(() => resolve(undefined));
    }, timeoutMs);
  });
}

/**
 * Brokered bridge allowing the Chat Agent to invoke any of the 4 signed QuickJS professional packs
 * strictly through `window.electron.professionalPackRun` (read-only / deterministic `run` operation only).
 * Automatically binds the active Matter (`workspaceId`) so artifacts and results stay linked to the project.
 */
export async function executeProfessionalPackTool(
  call: ProfessionalPackToolCall,
  shouldCancel?: () => boolean,
): Promise<{ text: string; files: FileInfo[]; notExecuted?: boolean }> {
  if (!ALLOWED_AGENT_PACK_IDS.has(call.packId as AllowedAgentPackId)) {
    return {
      text: `错误：仅允许通过受控沙箱调用四大官方职业包（finance-cn / ip-cn / lawyer-cn / medical-research-cn），拒绝 ${call.packId}`,
      files: [],
      notExecuted: true,
    };
  }
  if (!window.electron.professionalPackActive || !window.electron.professionalPackRun) {
    return { text: '错误：当前环境未启用职业包沙箱运行桥', files: [], notExecuted: true };
  }

  const active = await window.electron.professionalPackActive(call.packId);
  if (!active) {
    return { text: `错误：职业包 ${call.packId} 尚未安装或未启用`, files: [], notExecuted: true };
  }

  const runExecutions = active.manifest.executions.filter((item) => item.operation === 'run');
  const selected = call.executionId
    ? runExecutions.find((item) => item.id === call.executionId)
    : runExecutions[0];
  if (!selected) {
    const available = runExecutions.map((item) => item.id).join(', ');
    return {
      text: `错误：职业包 ${call.packId}@${active.origin.version} 不存在只读确定性执行入口 ${call.executionId ?? '(default)'}；可用入口：${available || '无'}`,
      files: [],
      notExecuted: true,
    };
  }

  if (shouldCancel?.()) throw createAgentCancelledError();
  const activeMatterId = useMatterStore.getState().activeMatterId ?? undefined;
  const started = await window.electron.professionalPackRun({
    requestId: `agent-pack:${crypto.randomUUID()}`,
    packId: call.packId,
    executionId: selected.id,
    operation: 'run',
    input: call.input,
    workspaceId: activeMatterId,
    expectedOrigin: active.origin,
  });

  if (!started.ok) {
    return { text: `错误：${started.error}`, files: [], notExecuted: true };
  }

  const attachPackCardToActiveMessage = (status: 'running' | 'awaiting_action' | 'completed' | 'failed' | 'cancelled' | 'interrupted', currentStep?: string) => {
    const chatState = useChatStore.getState();
    const session = chatState.sessions.find((s) => s.id === chatState.currentSessionId);
    const lastAssistant = session?.messages.slice().reverse().find((m) => m.role === 'assistant');
    if (session && lastAssistant) {
      chatState.updateMessage(session.id, lastAssistant.id, {
        meta: {
          ...lastAssistant.meta,
          professionalPack: {
            packId: call.packId,
            taskId: started.taskId,
            status,
            ...(currentStep ? { currentStep } : {}),
          },
        },
      });
    }
  };

  attachPackCardToActiveMessage('running', selected.id);
  const settled = await waitForPackTask(started.taskId, shouldCancel);
  if (!settled) {
    return {
      text: JSON.stringify({
        packId: call.packId,
        version: active.origin.version,
        executionId: selected.id,
        taskId: started.taskId,
        status: 'running',
        note: '职业包任务仍在后台沙箱执行中，可在职业工作区查看完整进度与底稿。',
      }),
      files: [],
    };
  }

  if (settled.status === 'failed' || settled.status === 'cancelled') {
    attachPackCardToActiveMessage(settled.status, settled.error || selected.id);
    return {
      text: `错误：职业包 ${call.packId} 执行${settled.status === 'cancelled' ? '已取消' : '失败'}：${settled.error || '未知错误'}`,
      files: [],
    };
  }

  attachPackCardToActiveMessage(
    settled.status === 'awaiting_action' ? 'awaiting_action' : 'completed',
    `${active.manifest.rolePack.name} v${active.origin.version}`,
  );

  const resultPayload = {
    packId: call.packId,
    packName: active.manifest.rolePack.name,
    version: active.origin.version,
    executionId: selected.id,
    taskId: settled.id,
    matterId: activeMatterId ?? null,
    status: settled.status,
    deterministic: true,
    result: settled.result ?? null,
  };
  return {
    text: JSON.stringify(resultPayload).slice(0, 24_000),
    files: [],
  };
}
