import { describe, expect, it } from 'vitest';
import { createAgentLoopGuard } from './loopGuard';

describe('AgentLoopGuard', () => {
  it('blocks excessive consecutive duplicate calls', () => {
    const guard = createAgentLoopGuard({ maxConsecutiveDuplicates: 2 });
    expect(guard.checkBeforeCall('search', 'search:q1').allowed).toBe(true);
    guard.recordOutcome('search', 'search:q1', true);
    expect(guard.checkBeforeCall('search', 'search:q1').allowed).toBe(true);
    guard.recordOutcome('search', 'search:q1', true);
    const blocked = guard.checkBeforeCall('search', 'search:q1');
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('duplicate-call');
  });

  it('opens circuit breaker after 3 consecutive failures of the same tool', () => {
    const guard = createAgentLoopGuard({ maxConsecutiveFailuresPerTool: 3 });
    for (let i = 0; i < 3; i += 1) {
      expect(guard.checkBeforeCall('web_open', `web_open:${i}`).allowed).toBe(true);
      guard.recordOutcome('web_open', `web_open:${i}`, false);
    }
    const blocked = guard.checkBeforeCall('web_open', 'web_open:3');
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('circuit-open');
  });

  it('detects A->B->A->B oscillation loops', () => {
    const guard = createAgentLoopGuard();
    guard.recordOutcome('tA', 'A', true);
    guard.recordOutcome('tB', 'B', true);
    guard.recordOutcome('tA', 'A', true);
    guard.recordOutcome('tB', 'B', true);
    const blocked = guard.checkBeforeCall('tA', 'A');
    expect(blocked.allowed).toBe(false);
    expect(blocked.reason).toBe('oscillation-loop');
  });
});
