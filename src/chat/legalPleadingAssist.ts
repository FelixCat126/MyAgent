import type { Message } from '../types';
import type { ChatSession } from '../types/session';
import type { LegalIntakeResult } from '../features/legalIntake/types';
import type { RuntimeTask } from '../features/runtime/api';
import { extractUrls } from '../features/legalIntake/source';
import { lawyerEnabledSync } from '../features/entitlement/store';
import { useChatStore } from '../store/chatStore';
import { runProfessionalPackChatTask } from './professionalPackAssist';

const MODEL_NAME = '律师包 · 要素式起诉状';
const PLEADING_ACTION = /(?:生成|输出|起草|填写|制作|导出)(?:一份|一个|本案|当前案件|这份|该|官方|正式|新的|要素式|民事|为)*起诉状/;

interface CurrentLegalCase {
  task: RuntimeTask;
  result: LegalIntakeResult;
  revision: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function revisionOf(result: LegalIntakeResult): number {
  return typeof result.revision === 'number' && Number.isSafeInteger(result.revision) && result.revision > 0
    ? result.revision : 1;
}

function currentLegalCase(tasks: readonly RuntimeTask[], session: ChatSession): CurrentLegalCase | undefined {
  const workspaceId = session.workspaceId ?? null;
  return tasks.flatMap((task): CurrentLegalCase[] => {
    if (!['legal-intake', 'legal-intake-revision'].includes(task.kind)
      || task.status !== 'completed' || (task.workspaceId ?? null) !== workspaceId || !isRecord(task.result)) return [];
    const result = task.result as Partial<LegalIntakeResult>;
    if (!isRecord(result.matter) || typeof result.sourceFingerprint !== 'string' || !result.sourceFingerprint.trim()) return [];
    const current = result as LegalIntakeResult;
    return [{ task, result: current, revision: revisionOf(current) }];
  }).sort((left, right) => right.revision - left.revision
    || right.task.updatedAt - left.task.updatedAt
    || right.task.id.localeCompare(left.task.id))[0];
}

function safeMessageId(messageId: string): string {
  return messageId.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/\.{2,}/g, '-').slice(0, 96) || 'unknown';
}

export function hasLegalPleadingIntent(content: string): boolean {
  const compact = content.replace(/\s+/g, '');
  if (!PLEADING_ACTION.test(compact)) return false;
  if (/(?:不要|不需要|不用|无需|别|禁止)[^，。！？]{0,24}起诉状/.test(compact)) return false;
  return true;
}

export function shouldRunLegalPleading(session: ChatSession | undefined, message: Message): boolean {
  if (!session?.rolePackIds?.includes('lawyer-cn') || !lawyerEnabledSync()) return false;
  if (message.files?.length || extractUrls(message.content).length) return false;
  return hasLegalPleadingIntent(message.content);
}

function addPreflightReply(sessionId: string, userMessage: Message, content: string, failed = false): void {
  const chat = useChatStore.getState();
  chat.addMessage(sessionId, {
    id: `${userMessage.id}-legal-pleading`,
    role: 'assistant',
    content,
    timestamp: Date.now(),
    model: MODEL_NAME,
    ...(failed ? { meta: { taskError: content } } : {}),
  });
  chat.clearLoadingForSession(sessionId);
}

/** Generate only from the latest structured intake in this exact workspace. */
export async function runLegalPleadingReply(sessionId: string, userMessage: Message): Promise<boolean> {
  const session = useChatStore.getState().sessions.find((item) => item.id === sessionId);
  if (!shouldRunLegalPleading(session, userMessage) || !session) return false;

  let current: CurrentLegalCase | undefined;
  try {
    const snapshot = await window.electron.runtimeGetState();
    current = currentLegalCase(snapshot.tasks, session);
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    addPreflightReply(sessionId, userMessage, `无法读取当前案件：${detail}。未生成或递交起诉状。`, true);
    return true;
  }
  if (!current) {
    addPreflightReply(sessionId, userMessage, '当前对话没有可用的结构化案件。请先完成案件受理/结构化信息，再生成官方要素式起诉状草稿；不会根据自由叙述伪造文书。');
    return true;
  }

  let details;
  try {
    details = await window.electron.professionalPackActive('lawyer-cn');
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    addPreflightReply(sessionId, userMessage, `无法验证律师包：${detail}。未生成或递交起诉状。`, true);
    return true;
  }
  if (!details) {
    addPreflightReply(sessionId, userMessage, '律师包尚未安装或启用，无法生成官方要素式起诉状草稿。请先启用兼容的律师包；未生成或递交文书。', true);
    return true;
  }

  const safeId = safeMessageId(userMessage.id);
  const requestId = `chat-pleading-${safeId}`;
  const generationId = `pleading-${safeId}`;
  const { result, revision } = current;
  const lineageId = typeof result.lineageId === 'string' && result.lineageId.trim()
    ? result.lineageId : current.task.id;
  await runProfessionalPackChatTask({
    sessionId,
    userMessage,
    details,
    assistantId: `${userMessage.id}-legal-pleading`,
    model: MODEL_NAME,
    request: {
      requestId,
      packId: 'lawyer-cn',
      executionId: 'pleading.fill',
      actionId: 'pleading.fill',
      operation: 'deliver',
      input: {
        requestId,
        operation: 'deliver',
        revision,
        lineageId,
        expectedSourceFingerprint: result.sourceFingerprint,
        generationId,
        result,
        fieldOverrides: [],
      },
      ...(session.workspaceId ? { workspaceId: session.workspaceId } : {}),
      expectedOrigin: details.origin,
    },
    messages: {
      initial: '正在基于当前案件生成官方要素式起诉状草稿…',
      running: (currentStep) => currentStep
        ? `正在生成官方要素式起诉状草稿：${currentStep}`
        : '正在基于当前案件生成官方要素式起诉状草稿…',
      completed: '已生成官方要素式起诉状草稿，需律师复核；本稿未递交法院或任何第三方。',
      failed: '要素式起诉状草稿生成未完成，可从任务中心继续；未生成可下载成果，未递交。',
    },
  });
  return true;
}
