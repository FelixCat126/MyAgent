import { estimateTokens } from '../context/tokenEstimator';

export interface StreamMetricsSnapshot {
  startedAt: number;
  firstTokenAt: number | null;
  finishedAt: number | null;
  ttftMs: number | null;
  elapsedMs: number;
  charCount: number;
  estimatedTokens: number;
  tokensPerSec: number;
}

/**
 * Lightweight deterministic streaming telemetry tracker (TTFT, throughput, elapsed).
 */
export class StreamMetricsTracker {
  private readonly startedAt: number;
  private firstTokenAt: number | null = null;
  private finishedAt: number | null = null;
  private accumulated = '';

  constructor(nowMs = Date.now()) {
    this.startedAt = nowMs;
  }

  onDelta(chunk: string, nowMs = Date.now()): void {
    if (!chunk) return;
    if (this.firstTokenAt === null) this.firstTokenAt = nowMs;
    this.accumulated += chunk;
  }

  finish(nowMs = Date.now()): StreamMetricsSnapshot {
    this.finishedAt = nowMs;
    return this.snapshot(nowMs);
  }

  snapshot(nowMs = Date.now()): StreamMetricsSnapshot {
    const end = this.finishedAt ?? nowMs;
    const elapsedMs = Math.max(0, end - this.startedAt);
    const ttftMs = this.firstTokenAt !== null ? Math.max(0, this.firstTokenAt - this.startedAt) : null;
    const estimatedTokens = estimateTokens(this.accumulated);
    const genWindowMs = this.firstTokenAt !== null ? Math.max(1, end - this.firstTokenAt) : Math.max(1, elapsedMs);
    const tokensPerSec = estimatedTokens > 0 ? Math.round((estimatedTokens / (genWindowMs / 1000)) * 10) / 10 : 0;
    return {
      startedAt: this.startedAt,
      firstTokenAt: this.firstTokenAt,
      finishedAt: this.finishedAt,
      ttftMs,
      elapsedMs,
      charCount: this.accumulated.length,
      estimatedTokens,
      tokensPerSec,
    };
  }
}
