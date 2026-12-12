import type { StreamMetricsSnapshot } from './streamMetrics';

export interface RecordedStreamRun extends StreamMetricsSnapshot {
  modelId: string;
  ok: boolean;
}

export interface StreamTelemetrySummary {
  sampleCount: number;
  successRatePct: number;
  avgTtftMs: number | null;
  avgTokensPerSec: number;
  lastRun: RecordedStreamRun | null;
}

const MAX_RECORDS = 50;
const records: RecordedStreamRun[] = [];

export function recordStreamRun(run: RecordedStreamRun): void {
  records.push(run);
  if (records.length > MAX_RECORDS) records.shift();
}

export function clearStreamTelemetry(): void {
  records.length = 0;
}

export function getStreamTelemetrySummary(): StreamTelemetrySummary {
  if (records.length === 0) {
    return { sampleCount: 0, successRatePct: 100, avgTtftMs: null, avgTokensPerSec: 0, lastRun: null };
  }
  const okRuns = records.filter((r) => r.ok);
  const ttfts = okRuns.map((r) => r.ttftMs).filter((v): v is number => v !== null);
  const avgTtftMs = ttfts.length > 0 ? Math.round(ttfts.reduce((a, b) => a + b, 0) / ttfts.length) : null;
  const avgTokensPerSec = okRuns.length > 0
    ? Math.round((okRuns.reduce((a, b) => a + b.tokensPerSec, 0) / okRuns.length) * 10) / 10
    : 0;
  return {
    sampleCount: records.length,
    successRatePct: Math.round((okRuns.length / records.length) * 1000) / 10,
    avgTtftMs,
    avgTokensPerSec,
    lastRun: records[records.length - 1] ?? null,
  };
}
