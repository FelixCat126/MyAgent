export interface CrashRecoveryDecision {
  shouldRecover: boolean;
  recentCrashCount: number;
  reason: 'clean-exit' | 'recover' | 'circuit-open';
}

/**
 * Sliding-window rate-limited renderer crash recovery policy.
 * Prevents infinite reload loops while automatically recovering from transient OOM/renderer crashes.
 */
export class RendererCrashRecoveryPolicy {
  private readonly timestamps: number[] = [];
  private readonly maxRecoveries: number;
  private readonly windowMs: number;

  constructor(options: { maxRecoveries?: number; windowMs?: number } = {}) {
    this.maxRecoveries = Math.max(1, options.maxRecoveries ?? 3);
    this.windowMs = Math.max(5_000, options.windowMs ?? 60_000);
  }

  evaluate(reason: string, nowMs = Date.now()): CrashRecoveryDecision {
    if (reason === 'clean-exit') {
      return { shouldRecover: false, recentCrashCount: this.timestamps.length, reason: 'clean-exit' };
    }
    const cutoff = nowMs - this.windowMs;
    while (this.timestamps.length > 0 && this.timestamps[0] < cutoff) {
      this.timestamps.shift();
    }
    if (this.timestamps.length >= this.maxRecoveries) {
      return { shouldRecover: false, recentCrashCount: this.timestamps.length, reason: 'circuit-open' };
    }
    this.timestamps.push(nowMs);
    return { shouldRecover: true, recentCrashCount: this.timestamps.length, reason: 'recover' };
  }
}
