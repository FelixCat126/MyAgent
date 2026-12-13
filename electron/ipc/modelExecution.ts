import type { Message, ModelConfig, TokenUsage } from '../../src/types';
import { mapModelCallError } from '../../src/utils/modelErrors';
import { canRetrySameModelOnce, evaluateFallbackPolicy } from '../../src/features/routing/fallbackPolicy';
import { rootLogger } from '../utils/logger';
import { normalizeTokenUsage } from '../../src/features/routing/usageMetrics';
import {
  beginModelExecution,
  executionErrorKind,
  finishModelExecution,
  markModelExecutionFirstContent,
} from '../utils/modelExecutionLedger';
import { PrivacyVault, shouldApplyPrivacyGateway } from '../utils/privacyGateway';

export interface ModelRequestExecutionOptions {
  locale?: 'zh' | 'en';
  temperature?: number;
  connectionTest?: boolean;
  requestId?: string;
  taskId?: string;
  parentTaskId?: string;
  kind?: 'chat' | 'compare' | 'judge' | 'agent';
  rolePackId?: string;
  privacyRedaction?: boolean;
  privacyCustomTerms?: string[];
  fallbackModels?: ModelConfig[];
}

export interface ModelRequestExecutionResult {
  content: string;
  reasoning?: string;
  truncated?: boolean;
  usage?: TokenUsage;
  modelId: string;
  modelName: string;
  executionId: string;
  fallbackFromModelId?: string;
  privacyProtectedCount?: number;
}

type SingleRequest = (
  messages: Message[],
  config: ModelConfig,
  options?: ModelRequestExecutionOptions & { preserveError?: boolean }
) => Promise<{ content: string; reasoning?: string; truncated?: boolean; usage?: unknown }>;

function outcomeStatus(error: unknown): 'failed' | 'unknown' {
  const code = (error as { code?: unknown })?.code;
  return typeof code === 'string' && /TIMEOUT|TIMEDOUT|ECONNRESET|EPIPE|ECONNABORTED/i.test(code) ? 'unknown' : 'failed';
}

/** 同步请求的统一计量与安全降级；每个真实 HTTP 尝试独立记账。 */
export async function executeModelRequest(
  single: SingleRequest,
  messages: Message[],
  config: ModelConfig,
  options: ModelRequestExecutionOptions = {}
): Promise<ModelRequestExecutionResult> {
  const candidates = [config, ...(options.fallbackModels ?? [])];
  let fallbackFromModelId: string | undefined;
  let lastError: unknown;
  const allowSameModelRetry = options.connectionTest !== true && (options.kind ?? 'chat') === 'chat';

  candidateLoop: for (let index = 0; index < candidates.length; index += 1) {
    const candidate = candidates[index];
    let sameModelRetried = false;
    for (;;) {
      let executionId: string;
      try {
        executionId = await beginModelExecution(candidate, {
          requestId: options.requestId,
          taskId: options.taskId,
          parentTaskId: options.parentTaskId,
          kind: options.kind,
          rolePackId: options.rolePackId,
          budget: candidate.budget,
        });
      } catch (error) {
        throw new Error(mapModelCallError(error, options.locale));
      }

      try {
        const usePrivacy = shouldApplyPrivacyGateway(candidate, options.privacyRedaction);
        const vault = usePrivacy ? new PrivacyVault(options.privacyCustomTerms) : undefined;
        const outboundMessages = vault ? vault.redactMessages(messages) : messages;
        const rawResult = await single(outboundMessages, candidate, { ...options, preserveError: true });
        const result = vault
          ? {
            ...rawResult,
            content: vault.restoreText(rawResult.content),
            ...(rawResult.reasoning ? { reasoning: vault.restoreText(rawResult.reasoning) } : {}),
          }
          : rawResult;
        if (result.content || result.reasoning) markModelExecutionFirstContent(executionId);
        const emptyResponse = !result.content.trim();
        const retry = allowSameModelRetry && canRetrySameModelOnce({
          error: { code: emptyResponse ? 'EMPTY_RESPONSE' : undefined },
          emptyResponse,
          truncated: result.truncated,
          reasoning: result.reasoning,
          toolExecuted: false,
          alreadyRetried: sameModelRetried,
        });
        await finishModelExecution(executionId, {
          status: result.truncated || emptyResponse ? 'failed' : 'success',
          usage: result.usage,
          ...(result.truncated ? { errorKind: 'TRUNCATED' } : emptyResponse ? { errorKind: 'EMPTY_RESPONSE' } : {}),
        });
        if (retry) {
          sameModelRetried = true;
          rootLogger.info('model.request.retry', { modelId: candidate.id, executionId, errorKind: 'EMPTY_RESPONSE' });
          await new Promise<void>((resolve) => setTimeout(resolve, 500));
          continue;
        }
        const usage = normalizeTokenUsage(result.usage);
        const privacyProtectedCount = vault ? vault.summary().totalEntities : 0;
        return {
          ...result,
          usage,
          modelId: candidate.id,
          modelName: candidate.name,
          executionId,
          ...(fallbackFromModelId ? { fallbackFromModelId } : {}),
          ...(privacyProtectedCount > 0 ? { privacyProtectedCount } : {}),
        };
      } catch (error) {
        lastError = error;
        await finishModelExecution(executionId, { status: outcomeStatus(error), errorKind: executionErrorKind(error) });
        if (allowSameModelRetry && canRetrySameModelOnce({
          error,
          toolExecuted: false,
          alreadyRetried: sameModelRetried,
        })) {
          sameModelRetried = true;
          rootLogger.info('model.request.retry', { modelId: candidate.id, executionId, errorKind: executionErrorKind(error) });
          await new Promise<void>((resolve) => setTimeout(resolve, 500));
          continue;
        }
        const decision = evaluateFallbackPolicy({
          error,
          hasRemainingCandidates: index < candidates.length - 1,
          content: '',
          reasoning: '',
          toolExecuted: false,
          requestUploaded: true,
        });
        if (!decision.allowed) break candidateLoop;
        fallbackFromModelId ??= config.id;
        continue candidateLoop;
      }
    }
  }
  throw new Error(mapModelCallError(lastError, options.locale));
}
