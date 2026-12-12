import type { ModelExecutionMetrics } from '../../types/usage';

export type ExecutionStatus = 'success' | 'failed' | 'cancelled' | 'canceled' | 'unknown';

export interface ExecutionMetricRecord {
  metrics: ModelExecutionMetrics;
  /** Missing or unrecognized statuses are aggregated as unknown, never as failures. */
  status?: ExecutionStatus;
}

export interface ExecutionTimingMetrics {
  /** Time to first content, in milliseconds. */
  ttftMs?: number;
  /** End-to-end execution time, in milliseconds. */
  totalDurationMs?: number;
}

export interface ExecutionMetricsSummary {
  totalCount: number;
  successCount: number;
  failureCount: number;
  cancelledCount: number;
  unknownCount: number;
  /** success / (success + failed), as a ratio; cancelled and unknown are excluded. */
  successRate?: number;
  /** Averages use valid timings from success/failed records only. */
  averageTtftMs?: number;
  averageTotalDurationMs?: number;
  ttftSampleCount: number;
  totalDurationSampleCount: number;
}

function nonNegativeDuration(startedAt: number, timestamp: number | undefined): number | undefined {
  if (!Number.isFinite(startedAt) || timestamp === undefined || !Number.isFinite(timestamp)) return undefined;
  const duration = timestamp - startedAt;
  return Number.isFinite(duration) && duration >= 0 ? duration : undefined;
}

/** Calculate only timings actually reported by the execution lifecycle. */
export function calculateExecutionMetrics(metrics: ModelExecutionMetrics): ExecutionTimingMetrics {
  const ttftMs = nonNegativeDuration(metrics.startedAt, metrics.firstContentAt);
  const totalDurationMs = nonNegativeDuration(metrics.startedAt, metrics.endedAt);
  return {
    ...(ttftMs !== undefined ? { ttftMs } : {}),
    ...(totalDurationMs !== undefined ? { totalDurationMs } : {}),
  };
}

function normalizedStatus(status: unknown): 'success' | 'failed' | 'cancelled' | 'unknown' {
  if (status === 'success') return 'success';
  if (status === 'failed') return 'failed';
  if (status === 'cancelled' || status === 'canceled') return 'cancelled';
  return 'unknown';
}

function addToMean(current: number | undefined, value: number, sampleCount: number): number {
  return current === undefined ? value : current + (value - current) / sampleCount;
}

/**
 * Aggregate terminal outcomes and observed timing samples without mutating records.
 * Cancelled and unknown records have separate counts and do not distort either
 * the success-rate denominator or the success/failed latency averages.
 */
export function aggregateExecutionMetrics(records: readonly ExecutionMetricRecord[]): ExecutionMetricsSummary {
  let successCount = 0;
  let failureCount = 0;
  let cancelledCount = 0;
  let unknownCount = 0;
  let ttftSampleCount = 0;
  let totalDurationSampleCount = 0;
  let averageTtftMs: number | undefined;
  let averageTotalDurationMs: number | undefined;

  for (const record of records) {
    const status = normalizedStatus(record.status);
    if (status === 'success') successCount += 1;
    else if (status === 'failed') failureCount += 1;
    else if (status === 'cancelled') cancelledCount += 1;
    else unknownCount += 1;

    if (status !== 'success' && status !== 'failed') continue;
    const timing = calculateExecutionMetrics(record.metrics);
    if (timing.ttftMs !== undefined) {
      ttftSampleCount += 1;
      averageTtftMs = addToMean(averageTtftMs, timing.ttftMs, ttftSampleCount);
    }
    if (timing.totalDurationMs !== undefined) {
      totalDurationSampleCount += 1;
      averageTotalDurationMs = addToMean(averageTotalDurationMs, timing.totalDurationMs, totalDurationSampleCount);
    }
  }

  const completedCount = successCount + failureCount;
  return {
    totalCount: records.length,
    successCount,
    failureCount,
    cancelledCount,
    unknownCount,
    ...(completedCount > 0 ? { successRate: successCount / completedCount } : {}),
    ...(averageTtftMs !== undefined ? { averageTtftMs } : {}),
    ...(averageTotalDurationMs !== undefined ? { averageTotalDurationMs } : {}),
    ttftSampleCount,
    totalDurationSampleCount,
  };
}
