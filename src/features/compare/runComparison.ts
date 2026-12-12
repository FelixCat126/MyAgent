import { newId } from '../../utils/newId';
import { calculateElapsedMs, createCandidateMetrics } from './metrics';
import type {
  ComparisonCandidate,
  ComparisonCandidateResult,
  ComparisonRun,
  RunComparisonInput,
} from './types';

function validateCandidates(candidates: readonly ComparisonCandidate[]): void {
  if (candidates.length < 2 || candidates.length > 4) {
    throw new RangeError('A comparison requires 2-4 candidates.');
  }
  const ids = new Set<string>();
  for (const candidate of candidates) {
    if (!candidate.id.trim()) throw new Error('Comparison candidate ids must not be empty.');
    if (ids.has(candidate.id)) throw new Error(`Duplicate comparison candidate id: ${candidate.id}`);
    ids.add(candidate.id);
  }
}

function candidateSnapshot(candidate: ComparisonCandidate): ComparisonCandidate {
  return {
    id: candidate.id,
    name: candidate.name,
    ...(candidate.pricing === undefined ? {} : { pricing: candidate.pricing }),
  };
}

function errorMessage(reason: unknown): string {
  if (reason instanceof Error) return reason.message;
  if (typeof reason === 'string') return reason;
  if (typeof reason === 'object' && reason !== null && 'message' in reason) {
    const message = (reason as { message?: unknown }).message;
    if (typeof message === 'string') return message;
  }
  try {
    return JSON.stringify(reason) ?? String(reason);
  } catch {
    return String(reason);
  }
}

/**
 * 使用同一 messages/payload 并行执行候选；不依赖 ChatWindow、会话存储或 UI。
 * 每个执行器 rejection 只转换为对应候选的 error 结果。
 */
export async function runComparison<TMessages, TPayload = unknown>(
  input: RunComparisonInput<TMessages, TPayload>
): Promise<ComparisonRun<TMessages, TPayload>> {
  validateCandidates(input.candidates);
  const id = input.id ?? newId();
  const now = input.now ?? Date.now;
  const startedAt = now();
  const shared = {
    messages: input.messages,
    ...(input.payload === undefined ? {} : { payload: input.payload }),
    ...(input.sourceUserMessageId === undefined
      ? {}
      : { sourceUserMessageId: input.sourceUserMessageId }),
  };
  input.onStart?.({
    ...shared,
    id,
    status: 'running',
    startedAt,
    elapsedMs: 0,
    candidates: input.candidates.map(candidate => ({
      candidate: candidateSnapshot(candidate),
      status: 'running',
      content: '',
      elapsedMs: 0,
    })),
  });

  const candidateStartedAt = new Array<number>(input.candidates.length);
  const candidateEndedAt = new Array<number | undefined>(input.candidates.length);
  const executions = input.candidates.map((candidate, index) => {
    candidateStartedAt[index] = now();
    return (async () => {
      try {
        return await input.executor({
          candidate,
          messages: input.messages,
          payload: input.payload,
          index,
        });
      } finally {
        candidateEndedAt[index] = now();
      }
    })();
  });

  const settled = await Promise.allSettled(executions);
  const completedAt = now();
  const candidates = settled.map((outcome, index): ComparisonCandidateResult => {
    const candidate = input.candidates[index];
    const endedAt = candidateEndedAt[index] ?? completedAt;
    const metrics = createCandidateMetrics({
      startedAt: candidateStartedAt[index],
      endedAt,
      rawUsage: outcome.status === 'fulfilled' ? outcome.value.usage : undefined,
      pricing: candidate.pricing,
    });
    const base = {
      candidate: candidateSnapshot(candidate),
      ...metrics,
    };

    if (outcome.status === 'fulfilled') {
      return {
        ...base,
        status: 'success',
        content: outcome.value.content,
        ...(outcome.value.reasoning === undefined ? {} : { reasoning: outcome.value.reasoning }),
      };
    }
    return {
      ...base,
      status: 'error',
      content: '',
      error: errorMessage(outcome.reason),
    };
  });

  return {
    ...shared,
    id,
    status: 'completed',
    startedAt,
    completedAt,
    elapsedMs: calculateElapsedMs(startedAt, completedAt),
    candidates,
  };
}
