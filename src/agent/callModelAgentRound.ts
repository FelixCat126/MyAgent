import { resolveModelConnection, hasCurrentCapability } from '../store/connectionStore';
import { useSettingStore } from '../store/settingStore';
import type { NativeToolDefinition, NativeToolCall } from '../features/connections/api';
import type { Locale } from '../i18n/types';
import type { Message, ModelConfig } from '../types';
import { canUseSseStream } from '../utils/chatModelPolicy';
import {
  createAgentCancelledError,
} from './browser/agentBrowserController';

export type AgentModelRoundHandlers = {
  onDelta?: (chunk: string) => void;
  onThinkingDelta?: (chunk: string) => void;
  shouldCancel?: () => boolean;
  tools?: NativeToolDefinition[];
};

export type AgentModelRoundResult = {
  content: string;
  reasoning?: string;
  toolCalls?: NativeToolCall[];
  nativeTools?: boolean;
  assistantBlocks?: Array<Record<string,unknown>>;
  privacyProtectedCount?: number;
};

/** Agent 单轮调用强制低温，提高工具调用与摘录序列的确定性；与主聊天分离 */
const AGENT_TEMPERATURE = 0.2;

function throwIfCancelled(shouldCancel?: () => boolean): void {
  if (shouldCancel?.()) throw createAgentCancelledError();
}

/** Agent 单轮模型调用：优先 SSE 以收集 reasoning，与主聊天流式思考展示一致 */
export async function callModelAgentRound(
  messages: Message[],
  model: ModelConfig,
  locale: Locale,
  handlers?: AgentModelRoundHandlers
): Promise<AgentModelRoundResult> {
  throwIfCancelled(handlers?.shouldCancel);
  model = resolveModelConnection(model);
  const tools = handlers?.tools ?? [];
  if (tools.length && model.provider !== 'gemini' && hasCurrentCapability(model,'tools') !== false && window.electron.callAgentModel) {
    const requestId = crypto.randomUUID();
    const unsubscribe = window.electron.onMessage('model-agent-thinking', (event) => {
      const payload = event as { requestId: string; text: string };
      if (payload.requestId === requestId && !handlers?.shouldCancel?.()) handlers?.onThinkingDelta?.(payload.text);
    });
    const poll = window.setInterval(() => { if (handlers?.shouldCancel?.()) window.electron.abortAgentModel(requestId); }, 100);
    try {
      const settings = useSettingStore.getState();
      const result = await window.electron.callAgentModel({
        requestId,
        config: model,
        messages,
        tools,
        stream: canUseSseStream(model),
        privacyRedaction: settings.privacyGatewayEnabled,
        privacyCustomTerms: settings.privacyCustomTerms,
      });
      throwIfCancelled(handlers?.shouldCancel);
      return result;
    } catch (error) {
      throwIfCancelled(handlers?.shouldCancel);
      if (!(error instanceof Error) || !error.message.includes('NATIVE_TOOLS_UNSUPPORTED')) throw error;
      // Only protocol rejection falls back; authentication, timeouts and invalid context remain visible.
    } finally { window.clearInterval(poll); unsubscribe(); }
  }

  if (canUseSseStream(model)) {
    return new Promise((resolve, reject) => {
      let content = '';
      let reasoning = '';
      let privacyProtectedCount = 0;
      let settled = false;
      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        window.clearInterval(poll);
        fn();
      };
      const unsub = window.electron.subscribeModelStream(messages, model, {
        locale,
        temperature: AGENT_TEMPERATURE,
        kind: 'agent',
        privacyRedaction: useSettingStore.getState().privacyGatewayEnabled,
        privacyCustomTerms: useSettingStore.getState().privacyCustomTerms,
        onDelta: (t) => {
          if (handlers?.shouldCancel?.()) {
            finish(() => {
              unsub();
              reject(createAgentCancelledError());
            });
            return;
          }
          content += t;
          if (t) handlers?.onDelta?.(t);
        },
        onThinkingDelta: (t) => {
          if (handlers?.shouldCancel?.()) return;
          reasoning += t;
          if (t) handlers?.onThinkingDelta?.(t);
        },
        onModelMeta: (meta) => {
          if (meta.privacyProtectedCount && meta.privacyProtectedCount > privacyProtectedCount) {
            privacyProtectedCount = meta.privacyProtectedCount;
          }
        },
        onEnd: () => {
          finish(() => {
            unsub();
            if (handlers?.shouldCancel?.()) {
              reject(createAgentCancelledError());
              return;
            }
            resolve({
              content: content.trim(),
              ...(reasoning.trim() ? { reasoning: reasoning.trim() } : {}),
              ...(privacyProtectedCount > 0 ? { privacyProtectedCount } : {}),
            });
          });
        },
        onError: (m) => {
          finish(() => {
            unsub();
            reject(new Error(m));
          });
        },
      });
      const poll = window.setInterval(() => {
        if (!handlers?.shouldCancel?.()) return;
        finish(() => {
          unsub();
          reject(createAgentCancelledError());
        });
      }, 120);
    });
  }

  throwIfCancelled(handlers?.shouldCancel);
  const settings = useSettingStore.getState();
  const response = await window.electron.callModel(messages, model, {
    locale,
    temperature: AGENT_TEMPERATURE,
    privacyRedaction: settings.privacyGatewayEnabled,
    privacyCustomTerms: settings.privacyCustomTerms,
  });
  throwIfCancelled(handlers?.shouldCancel);
  const content = String(response.content ?? '').trim();
  const reasoningIn =
    typeof (response as { reasoning?: unknown }).reasoning === 'string'
      ? String((response as { reasoning?: string }).reasoning).trim()
      : '';
  const privacyProtectedCount =
    typeof (response as { privacyProtectedCount?: unknown }).privacyProtectedCount === 'number'
      ? Number((response as { privacyProtectedCount?: number }).privacyProtectedCount)
      : 0;
  return {
    content,
    ...(reasoningIn ? { reasoning: reasoningIn } : {}),
    ...(privacyProtectedCount > 0 ? { privacyProtectedCount } : {}),
  };
}
