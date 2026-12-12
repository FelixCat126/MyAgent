import { describe, expect, it } from 'vitest';
import type { ModelExecutionMetrics } from '../../types/usage';
import {
  aggregateExecutionMetrics,
  calculateExecutionMetrics,
  type ExecutionMetricRecord,
  type ExecutionStatus,
} from './executionMetrics';

function record(
  status: ExecutionStatus | undefined,
  startedAt: number,
  firstContentAt?: number,
  endedAt?: number
): ExecutionMetricRecord {
  const metrics: ModelExecutionMetrics = { startedAt, firstContentAt, endedAt };
  return { metrics, ...(status === undefined ? {} : { status }) };
}

describe('calculateExecutionMetrics', () => {
  it('calculates TTFT and total duration in milliseconds', () => {
    expect(calculateExecutionMetrics({ startedAt: 1_000, firstContentAt: 1_250, endedAt: 2_000 })).toEqual({
      ttftMs: 250,
      totalDurationMs: 1_000,
    });
  });

  it('keeps missing lifecycle timestamps undefined and accepts zero durations', () => {
    expect(calculateExecutionMetrics({ startedAt: 100 })).toEqual({});
    expect(calculateExecutionMetrics({ startedAt: 100, endedAt: 500 })).toEqual({ totalDurationMs: 400 });
    expect(calculateExecutionMetrics({ startedAt: 0, firstContentAt: 0, endedAt: 0 })).toEqual({
      ttftMs: 0,
      totalDurationMs: 0,
    });
  });

  it('rejects negative or non-finite durations independently', () => {
    expect(calculateExecutionMetrics({ startedAt: 100, firstContentAt: 99, endedAt: 200 })).toEqual({
      totalDurationMs: 100,
    });
    expect(calculateExecutionMetrics({ startedAt: 100, firstContentAt: 150, endedAt: 50 })).toEqual({
      ttftMs: 50,
    });
    expect(calculateExecutionMetrics({
      startedAt: Number.NaN,
      firstContentAt: 150,
      endedAt: 200,
    })).toEqual({});
    expect(calculateExecutionMetrics({ startedAt: 100, firstContentAt: Number.POSITIVE_INFINITY })).toEqual({});
  });
});

describe('aggregateExecutionMetrics', () => {
  it('aggregates success rate and valid timing samples while separating cancelled and unknown', () => {
    const records = [
      record('success', 0, 100, 1_000),
      record('success', 0, 300, 3_000),
      record('failed', 0, 200, 2_000),
      record('cancelled', 0, 50, 500),
      record('unknown', 0, 10, 100),
      record(undefined, 0, 20, 200),
    ];

    expect(aggregateExecutionMetrics(records)).toEqual({
      totalCount: 6,
      successCount: 2,
      failureCount: 1,
      cancelledCount: 1,
      unknownCount: 2,
      successRate: 2 / 3,
      averageTtftMs: 200,
      averageTotalDurationMs: 2_000,
      ttftSampleCount: 3,
      totalDurationSampleCount: 3,
    });
  });

  it('uses only valid success/failed timing samples', () => {
    expect(aggregateExecutionMetrics([
      record('success', 100, 90, 200),
      record('failed', 100, 150, 50),
      record('success', 100, undefined, 400),
      record('canceled', 0, 1, 2),
    ])).toEqual({
      totalCount: 4,
      successCount: 2,
      failureCount: 1,
      cancelledCount: 1,
      unknownCount: 0,
      successRate: 2 / 3,
      averageTtftMs: 50,
      averageTotalDurationMs: (100 + 300) / 2,
      ttftSampleCount: 1,
      totalDurationSampleCount: 2,
    });
  });

  it('does not turn an empty or only cancelled/unknown population into zero success', () => {
    expect(aggregateExecutionMetrics([])).toEqual({
      totalCount: 0,
      successCount: 0,
      failureCount: 0,
      cancelledCount: 0,
      unknownCount: 0,
      ttftSampleCount: 0,
      totalDurationSampleCount: 0,
    });
    expect(aggregateExecutionMetrics([
      record('cancelled', 0, 1, 2),
      record('unknown', 0, 1, 2),
    ])).toMatchObject({
      totalCount: 2,
      cancelledCount: 1,
      unknownCount: 1,
      ttftSampleCount: 0,
      totalDurationSampleCount: 0,
    });
    expect(aggregateExecutionMetrics([record('unknown', 0)]).successRate).toBeUndefined();
  });
});
