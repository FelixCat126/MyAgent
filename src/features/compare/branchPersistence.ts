import type { Message } from '../../types/message';
import type { ChatSession } from '../../types/session';
import type { ComparisonRun } from './types';

export function comparisonAssistantMessageId(runId: string, candidateId: string): string {
  return `comparison:${runId}:assistant:${candidateId}`;
}

function lastUserMessage(messages: readonly Message[]): Message | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === 'user') return messages[index];
  }
  return undefined;
}

/**
 * 原子写入一轮对比分支。assistant id 由 run/candidate id 决定，重复调用不会重复插入。
 * 只有成功候选参与保存；失败记录仍保留在 session.comparisons 中供查看和导出。
 */
export function saveComparisonAsBranches(
  session: ChatSession,
  run: ComparisonRun,
  now = Date.now()
): ChatSession {
  const successful = run.candidates.filter(candidate => candidate.status === 'success');
  if (successful.length === 0) return session;
  const prompt = lastUserMessage(run.messages);
  if (!prompt) return session;

  const assistantIds = successful.map(candidate =>
    comparisonAssistantMessageId(run.id, candidate.candidate.id)
  );
  if (run.savedAt && run.savedUserMessageId && run.savedAssistantMessageIds?.length) {
    const savedUser = session.messages.find(message => message.id === run.savedUserMessageId);
    const children = new Set(savedUser?.children ?? []);
    const alreadySaved =
      savedUser &&
      run.savedAssistantMessageIds.every(
        id => session.messages.some(message => message.id === id) && children.has(id)
      );
    if (alreadySaved) return session;
  }

  const source = run.sourceUserMessageId
    ? session.messages.find(
        message =>
          message.id === run.sourceUserMessageId &&
          message.role === 'user' &&
          message.content === prompt.content
      )
    : undefined;
  const savedUser = run.savedUserMessageId
    ? session.messages.find(
        message => message.id === run.savedUserMessageId && message.role === 'user'
      )
    : undefined;
  const existingPrompt = session.messages.find(
    message => message.id === prompt.id && message.role === 'user' && message.content === prompt.content
  );
  const reusableUser = source ?? savedUser ?? existingPrompt;
  const userId = reusableUser?.id ?? prompt.id;

  let messages = [...session.messages];
  if (!reusableUser) {
    const activeLeaf = session.activeLeafId &&
      messages.some(message => message.id === session.activeLeafId)
      ? session.activeLeafId
      : messages[messages.length - 1]?.id;
    const parentId = prompt.parentId
      ? messages.some(message => message.id === prompt.parentId)
        ? prompt.parentId
        : activeLeaf
      : undefined;
    const userMessage: Message = {
      ...prompt,
      id: userId,
      ...(parentId ? { parentId } : {}),
      children: [],
    };
    if (parentId) {
      messages = messages.map(message =>
        message.id === parentId
          ? {
              ...message,
              children: [...new Set([...(message.children ?? []), userId])],
            }
          : message
      );
    }
    messages.push(userMessage);
  }

  const existingIds = new Set(messages.map(message => message.id));
  const assistants = successful.flatMap((candidate, index) => {
    const id = assistantIds[index];
    if (existingIds.has(id)) return [];
    const message: Message = {
      id,
      role: 'assistant',
      content: candidate.content,
      ...(candidate.reasoning === undefined ? {} : { reasoning: candidate.reasoning }),
      timestamp: now,
      model: candidate.candidate.name,
      parentId: userId,
      children: [],
    };
    return [message];
  });
  messages.push(...assistants);
  messages = messages.map(message =>
    message.id === userId
      ? { ...message, children: [...new Set([...(message.children ?? []), ...assistantIds])] }
      : message
  );

  const preferredId = run.manualBestCandidateId
    ? comparisonAssistantMessageId(run.id, run.manualBestCandidateId)
    : undefined;
  const activeLeafId = preferredId && assistantIds.includes(preferredId)
    ? preferredId
    : assistantIds[0];
  const savedRun: ComparisonRun = {
    ...run,
    savedUserMessageId: userId,
    savedAssistantMessageIds: assistantIds,
    savedAt: run.savedAt ?? now,
  };

  return {
    ...session,
    messages,
    activeLeafId,
    updatedAt: now,
    comparisons: session.comparisons?.map(comparison =>
      comparison.id === run.id ? savedRun : comparison
    ),
  };
}
