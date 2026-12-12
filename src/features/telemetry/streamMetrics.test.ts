import { describe, expect, it } from 'vitest';
import { StreamMetricsTracker } from './streamMetrics';

describe('StreamMetricsTracker', () => {
  it('accurately computes TTFT, elapsed time, estimated tokens and tokens/sec', () => {
    const tracker = new StreamMetricsTracker(1000);
    tracker.onDelta('发明专利', 1250); // TTFT = 250ms
    tracker.onDelta('权利要求书起草与质检报告', 2250);
    const snap = tracker.finish(2250);

    expect(snap.ttftMs).toBe(250);
    expect(snap.elapsedMs).toBe(1250);
    expect(snap.charCount).toBe(16);
    expect(snap.estimatedTokens).toBeGreaterThan(8);
    expect(snap.tokensPerSec).toBeGreaterThan(8);
  });
});
