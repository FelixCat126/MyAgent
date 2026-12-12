import type { Message, FileInfo } from '../types';
import type { ChatSession } from '../types/session';
import type { ProfessionalPackActiveDetails, ProfessionalPackRunInput } from '../features/packs/api';
import type { RuntimeTask } from '../features/runtime/api';
import { projectProfessionalPackTask } from '../features/packs/taskProjection';
import { useChatStore } from '../store/chatStore';
import { packEntitledSync, useEntitlementStore } from '../features/entitlement/store';

function urls(text: string): string[] {
  return [...new Set(text.match(/https?:\/\/[^\s<>()\[\]{}'"，。；]+/gi) ?? [])].slice(0, 20);
}

function eligible(details: ProfessionalPackActiveDetails | null, message: Message): details is ProfessionalPackActiveDetails {
  const trigger = details?.manifest.workspace.chat;
  if (!trigger) return false;
  return Boolean((trigger.attachments && message.files?.length) || (trigger.urls && urls(message.content).length));
}

function artifactFiles(task: RuntimeTask): FileInfo[] {
  return projectProfessionalPackTask(task).artifacts.map((file) => ({
    name: file.name,
    path: file.path,
    size: file.size ?? 0,
    type: file.type ?? 'application/octet-stream',
  }));
}

async function triggerFor(session: ChatSession | undefined, message: Message): Promise<ProfessionalPackActiveDetails | undefined> {
  for (const packId of session?.rolePackIds ?? []) {
    let details: ProfessionalPackActiveDetails | null = null;
    try { details = await window.electron.professionalPackActive(packId); } catch { continue; }
    if (!eligible(details, message)) continue;
    await useEntitlementStore.getState().refresh([packId]);
    if (packEntitledSync(packId)) return details;
  }
  return undefined;
}

export interface ProfessionalPackChatTaskOptions {
  sessionId: string;
  userMessage: Message;
  details: ProfessionalPackActiveDetails;
  request: ProfessionalPackRunInput | (() => Promise<ProfessionalPackRunInput>);
  assistantId?: string;
  model?: string;
  messages: {
    initial: string;
    running: (currentStep?: string) => string;
    completed: string;
    failed?: string;
  };
}

/**
 * Shared renderer runner for signed-pack chat tasks. Both entry points use the
 * same subscription race handling and receipt-only publication projection.
 */
export async function runProfessionalPackChatTask(options: ProfessionalPackChatTaskOptions): Promise<void> {
  const { sessionId, userMessage, details } = options;
  const chat = useChatStore.getState();
  const assistantId = options.assistantId ?? `${userMessage.id}-professional-pack`;
  const model = options.model ?? details.manifest.rolePack.name;
  chat.addMessage(sessionId, {
    id: assistantId, role: 'assistant', content: options.messages.initial,
    timestamp: Date.now(), model,
    meta: { professionalPack: { packId: details.origin.packId, taskId: 'pending', status: 'running' } },
  });
  try {
    const request = typeof options.request === 'function' ? await options.request() : options.request;
    const started = await window.electron.professionalPackRun(request);
    if (!started.ok) throw new Error(started.error);
    chat.updateMessage(sessionId, assistantId, { meta: { runtimeTaskId: started.taskId, professionalPack: { packId: details.origin.packId, taskId: started.taskId, status: 'running' } } });
    let terminal = false;
    let unsubscribe: (() => void) | undefined;
    const applyTask = (task: RuntimeTask) => {
      if (terminal) return;
      const projection = projectProfessionalPackTask(task);
      // Message metadata predates queued status; the card still shows the exact queued projection.
      const status = projection.status === 'queued' ? 'running' : projection.status;
      const professionalPack = {
        packId: details.origin.packId,
        taskId: task.id,
        status,
        ...(projection.currentStep ? { currentStep: projection.currentStep } : {}),
      };
      if (projection.status === 'completed') {
        terminal = true;
        chat.updateMessage(sessionId, assistantId, {
          content: options.messages.completed,
          files: artifactFiles(task),
          meta: { runtimeTaskId: task.id, professionalPack },
        });
        unsubscribe?.();
      } else if (projection.status === 'awaiting_action') {
        const content = projection.error || (projection.pendingReview
          ? '需要人工复核后才能继续；待复核内容尚未作为正式成果交付。'
          : '需要人工处理或授权，请在任务中心继续。');
        chat.updateMessage(sessionId, assistantId, {
          content,
          meta: { runtimeTaskId: task.id, ...(projection.error ? { taskError: projection.error } : {}), professionalPack },
        });
      } else if (['failed', 'cancelled', 'interrupted'].includes(projection.status)) {
        const content = projection.error || options.messages.failed || '职业包任务未完成，可从任务中心继续。';
        chat.updateMessage(sessionId, assistantId, {
          content,
          meta: { runtimeTaskId: task.id, taskError: content, professionalPack },
        });
        // Do not unsubscribe: an explicit safe retry reuses this RuntimeTask id.
      } else {
        chat.updateMessage(sessionId, assistantId, {
          content: options.messages.running(projection.currentStep),
          meta: { runtimeTaskId: task.id, professionalPack },
        });
      }
    };
    unsubscribe = window.electron.onRuntimeChanged((snapshot) => {
      const task = snapshot.tasks.find((item) => item.id === started.taskId);
      if (task) applyTask(task);
    });
    // Also cover a synchronous event emitted while the subscription is being installed.
    if (terminal) unsubscribe();
    try {
      // The task may have finished between professionalPackRun resolving and the event subscription.
      const snapshot = await window.electron.runtimeGetState();
      const task = snapshot.tasks.find((item) => item.id === started.taskId);
      if (task) applyTask(task);
    } catch {
      // A snapshot failure must not misreport an already-started task; later runtime events can still update it.
    }
  } catch (error) {
    const content = error instanceof Error ? error.message : String(error);
    chat.updateMessage(sessionId, assistantId, { content, meta: { taskError: content, professionalPack: { packId: details.origin.packId, taskId: 'unknown', status: 'failed' } } });
  } finally {
    chat.clearLoadingForSession(sessionId);
  }
}

/** Generic signed-pack chat intake. No professional UI or engine is imported into the base sender. */
export async function runProfessionalPackIntakeReply(sessionId: string, userMessage: Message): Promise<boolean> {
  const session = useChatStore.getState().sessions.find((item) => item.id === sessionId);
  const details = await triggerFor(session, userMessage);
  if (!details) return false;
  const trigger = details.manifest.workspace.chat!;
  await runProfessionalPackChatTask({
    sessionId,
    userMessage,
    details,
    request: async () => {
      const sourceGrant = userMessage.files?.length
        ? await window.electron.professionalPackGrantSources({ packId: details.origin.packId, files: userMessage.files })
        : { files: [], grantIds: [] };
      const requestId = `chat-${userMessage.id}`;
      const input = {
        requestId, operation: 'run' as const, revision: 1,
        title: session?.title && session.title !== '新对话' ? session.title : details.manifest.rolePack.name,
        matterName: session?.title, text: userMessage.content,
        files: sourceGrant.files.length ? sourceGrant.files : userMessage.files ?? [],
        urls: urls(userMessage.content), searchedAt: Date.now(),
      };
      return {
        requestId, packId: details.origin.packId, executionId: trigger.executionId, actionId: trigger.actionId,
        operation: 'run', input, grantIds: sourceGrant.grantIds,
        ...(session?.workspaceId ? { workspaceId: session.workspaceId } : {}), expectedOrigin: details.origin,
      };
    },
    messages: {
      initial: `正在使用${details.manifest.rolePack.name}处理材料…`,
      running: (currentStep) => currentStep
        ? `正在使用${details.manifest.rolePack.name}处理材料：${currentStep}`
        : `正在使用${details.manifest.rolePack.name}处理材料…`,
      completed: `${details.manifest.rolePack.name}已完成材料处理；请复核来源、待确认事项和生成文件。`,
    },
  });
  return true;
}
