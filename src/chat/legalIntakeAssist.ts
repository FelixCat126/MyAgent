import type { ChatSession } from '../types/session';
import type { Message } from '../types/message';
import type { LegalIntakeResult } from '../features/legalIntake/types';
import { extractUrls } from '../features/legalIntake/source';
import { lawyerEnabledSync } from '../features/entitlement/store';
import { useChatStore } from '../store/chatStore';
import { newId } from '../utils/newId';

const SUPPORTED = /\.(docx|pdf|md|markdown|txt|csv|png|jpe?g|webp|bmp|tiff?)$/i;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function messageResult(result: LegalIntakeResult): LegalIntakeResult {
  return {
    ...result,
    matter: { ...result.matter, sources: result.matter.sources.map((source) => ({ ...source, text: '' })) },
    ...(result.caseLaw ? { caseLaw: { ...result.caseLaw, guidingCases: result.caseLaw.guidingCases.map((match) => ({ ...match, case: { ...match.case, fullText: '' } })), extendedCases: result.caseLaw.extendedCases.map((match) => ({ ...match, case: { ...match.case, fullText: '' } })) } } : {}),
  };
}

export function shouldRunLegalIntake(session: ChatSession | undefined, message: Message): boolean {
  if (!session?.rolePackIds?.includes('lawyer-cn') || !lawyerEnabledSync()) return false;
  if (typeof window.electron?.legalIntakeRun !== 'function') return false;
  return Boolean(message.files?.some((file) => SUPPORTED.test(file.name)) || extractUrls(message.content).length);
}

/** Runs the durable main-process workflow instead of asking a model to paraphrase the attachments. */
export async function runLegalIntakeReply(sessionId: string, userMessage: Message): Promise<boolean> {
  const chat = useChatStore.getState();
  const session = chat.sessions.find((item) => item.id === sessionId);
  if (!shouldRunLegalIntake(session, userMessage)) return false;
  const assistantId = newId();
  chat.addMessage(sessionId, {
    id: assistantId,
    role: 'assistant',
    content: '正在固化材料并启动法律受理…',
    timestamp: Date.now(),
    model: '律师包 · 材料受理',
    meta: { legalIntake: { taskId: 'pending', status: 'running', currentStep: '等待任务创建' } },
  });
  try {
    const started = await window.electron.legalIntakeRun({
      sessionId,
      userMessageId: userMessage.id,
      text: userMessage.content,
      files: userMessage.files ?? [],
      urls: extractUrls(userMessage.content),
      ...(session?.workspaceId ? { workspaceId: session.workspaceId } : {}),
      matterName: session?.title === '新对话' || !session?.title ? undefined : session.title,
    });
    if (!started.ok || !started.taskId) throw new Error(started.error || '法律材料受理任务创建失败');
    const taskId = started.taskId;
    chat.updateMessage(sessionId, assistantId, { meta: { legalIntake: { taskId, status: 'running', currentStep: '任务已创建' } } });
    while (true) {
      const snapshot = await window.electron.runtimeGetState();
      const task = snapshot.tasks.find((item) => item.id === taskId);
      if (!task) throw new Error('法律材料受理任务不存在');
      const currentStep = [...task.steps].reverse().find((step) => step.status === 'running')?.title
        ?? task.steps.at(-1)?.title
        ?? (task.status === 'queued' ? '等待执行' : '整理输出');
      if (task.status === 'completed') {
        const result = task.result as LegalIntakeResult;
        chat.updateMessage(sessionId, assistantId, {
          content: `${result.summary}\n\n已生成要素式起诉状、计算明细、证据清单、缺失事项和字段来源对照。所有自动填写内容仍需承办律师复核。`,
          files: result.artifacts,
          meta: { legalIntake: { taskId, status: 'completed', result: messageResult(result) } },
        });
        break;
      }
      if (['failed', 'cancelled', 'interrupted'].includes(task.status)) {
        const status = task.status as 'failed' | 'cancelled' | 'interrupted';
        const error = task.error || (status === 'cancelled' ? '法律材料受理已取消' : '法律材料受理未完成，可从任务中心继续');
        chat.updateMessage(sessionId, assistantId, { content: error, meta: { taskError: error, legalIntake: { taskId, status, error } } });
        break;
      }
      chat.updateMessage(sessionId, assistantId, { content: `正在处理法律材料：${currentStep}`, meta: { legalIntake: { taskId, status: 'running', currentStep } } });
      await sleep(350);
    }
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    chat.updateMessage(sessionId, assistantId, { content: detail, meta: { taskError: detail, legalIntake: { taskId: 'unknown', status: 'failed', error: detail } } });
  } finally {
    chat.clearLoadingForSession(sessionId);
  }
  return true;
}
