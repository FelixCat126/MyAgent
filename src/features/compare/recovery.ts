import { calculateElapsedMs } from './metrics';
import type { ComparisonRun } from './types';

export const COMPARISON_INTERRUPTED_ERROR = 'Comparison interrupted before completion.';

/** 将异常退出时落盘的运行态转换为可展示、可重新发起的中断记录。 */
export function recoverComparisonRun<TMessages, TPayload>(
  run: ComparisonRun<TMessages, TPayload>,
  endedAt = Date.now()
): ComparisonRun<TMessages, TPayload> {
  const runRunning = run.status === 'running';
  const judgeRunning = run.judge?.status === 'running';
  const hasRunningCandidate = run.candidates.some(candidate => candidate.status === 'running');
  if (!runRunning && !judgeRunning && !hasRunningCandidate) return run;

  return {
    ...run,
    ...(runRunning
      ? {
          status: 'interrupted' as const,
          completedAt: run.completedAt ?? endedAt,
          elapsedMs: calculateElapsedMs(run.startedAt, run.completedAt ?? endedAt),
        }
      : {}),
    candidates: run.candidates.map(candidate =>
      candidate.status === 'running'
        ? {
            ...candidate,
            status: 'interrupted' as const,
            error: candidate.error ?? COMPARISON_INTERRUPTED_ERROR,
            elapsedMs: calculateElapsedMs(run.startedAt, endedAt),
          }
        : candidate
    ),
    ...(run.judge && judgeRunning
      ? {
          judge: {
            ...run.judge,
            status: 'interrupted' as const,
            completedAt: run.judge.completedAt ?? endedAt,
            elapsedMs: calculateElapsedMs(
              run.judge.startedAt ?? run.startedAt,
              run.judge.completedAt ?? endedAt
            ),
            error: run.judge.error ?? COMPARISON_INTERRUPTED_ERROR,
          },
        }
      : {}),
  };
}
