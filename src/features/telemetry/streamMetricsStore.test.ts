import { beforeEach, describe, expect, it } from 'vitest';
import { clearStreamTelemetry, getStreamTelemetrySummary, recordStreamRun } from './streamMetricsStore';
import { estimateLocalStorageUsage, pruneSafeCacheKeysIfNearQuota } from '../drafts/storageQuotaGuard';

beforeEach(() => {
  clearStreamTelemetry();
  localStorage.clear();
});

describe('R5-R6: streamMetricsStore & storageQuotaGuard', () => {
  it('aggregates success rate, avg TTFT and avg tokens/sec across runs', () => {
    recordStreamRun({ modelId: 'gpt-5', ok: true, startedAt: 0, firstTokenAt: 200, finishedAt: 1200, ttftMs: 200, elapsedMs: 1200, charCount: 40, estimatedTokens: 30, tokensPerSec: 30 });
    recordStreamRun({ modelId: 'gpt-5', ok: true, startedAt: 0, firstTokenAt: 400, finishedAt: 1400, ttftMs: 400, elapsedMs: 1400, charCount: 60, estimatedTokens: 50, tokensPerSec: 50 });
    recordStreamRun({ modelId: 'gpt-5', ok: false, startedAt: 0, firstTokenAt: null, finishedAt: 500, ttftMs: null, elapsedMs: 500, charCount: 0, estimatedTokens: 0, tokensPerSec: 0 });

    const summary = getStreamTelemetrySummary();
    expect(summary.sampleCount).toBe(3);
    expect(summary.successRatePct).toBe(66.7);
    expect(summary.avgTtftMs).toBe(300);
    expect(summary.avgTokensPerSec).toBe(40);
  });

  it('prunes only safe cache keys when localStorage approaches quota and preserves settings', () => {
    localStorage.setItem('myagent:settings', '{"theme":"dark"}');
    localStorage.setItem('myagent:cache:preview', 'x'.repeat(2000));
    const snap = estimateLocalStorageUsage(4000);
    expect(snap.nearQuota).toBe(true);

    const pruned = pruneSafeCacheKeysIfNearQuota(4000);
    expect(pruned).toEqual(['myagent:cache:preview']);
    expect(localStorage.getItem('myagent:settings')).toBe('{"theme":"dark"}');
  });
});
