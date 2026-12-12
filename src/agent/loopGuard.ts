export type LoopGuardBlockReason = 'duplicate-call' | 'circuit-open' | 'oscillation-loop';

export interface LoopGuardDecision {
  allowed: boolean;
  reason?: LoopGuardBlockReason;
  guidance?: string;
}

export interface AgentLoopGuardOptions {
  /** 允许连续调用完全相同签名的最大次数（默认 2，即第 3 次拦截） */
  maxConsecutiveDuplicates?: number;
  /** 同一工具连续失败触发熔断的阈值（默认 3） */
  maxConsecutiveFailuresPerTool?: number;
}

/**
 * 桌面 Agent 工具循环检测与连续失败熔断守卫：
 * 拦截模型陷入重复调用、A->B->A->B 乒乓震荡或反复调用已故障工具，
 * 及时引导模型基于现有结果直接向用户输出总结，节省 Token 与等待时间。
 */
export class AgentLoopGuard {
  private readonly maxDup: number;
  private readonly maxFail: number;
  private readonly history: string[] = [];
  private readonly toolConsecutiveFailures = new Map<string, number>();

  constructor(options: AgentLoopGuardOptions = {}) {
    this.maxDup = Math.max(1, options.maxConsecutiveDuplicates ?? 2);
    this.maxFail = Math.max(1, options.maxConsecutiveFailuresPerTool ?? 3);
  }

  checkBeforeCall(toolName: string, signature: string): LoopGuardDecision {
    const failures = this.toolConsecutiveFailures.get(toolName) ?? 0;
    if (failures >= this.maxFail) {
      return {
        allowed: false,
        reason: 'circuit-open',
        guidance: `工具「${toolName}」已连续失败 ${failures} 次并触发熔断，请停止重试该工具，改用已有信息或明确告知用户受阻原因。`,
      };
    }

    // Check consecutive exact duplicates
    let dupCount = 0;
    for (let i = this.history.length - 1; i >= 0; i -= 1) {
      if (this.history[i] === signature) dupCount += 1;
      else break;
    }
    if (dupCount >= this.maxDup) {
      return {
        allowed: false,
        reason: 'duplicate-call',
        guidance: `检测到重复调用相同工具签名（${toolName}），请勿重复执行，请直接整合此前返回结果作答。`,
      };
    }

    // Check A -> B -> A -> B oscillation pattern (when next call would be A again)
    if (this.history.length >= 4) {
      const n = this.history.length;
      const a1 = this.history[n - 4];
      const b1 = this.history[n - 3];
      const a2 = this.history[n - 2];
      const b2 = this.history[n - 1];
      if (a1 !== b1 && a1 === a2 && b1 === b2 && signature === a1) {
        return {
          allowed: false,
          reason: 'oscillation-loop',
          guidance: '检测到工具调用在两个操作间循环震荡（A→B→A→B），已中断循环，请基于当前已收集到的上下文生成最终回答。',
        };
      }
    }

    return { allowed: true };
  }

  recordOutcome(toolName: string, signature: string, ok: boolean): void {
    this.history.push(signature);
    if (this.history.length > 64) this.history.shift();
    if (ok) {
      this.toolConsecutiveFailures.set(toolName, 0);
    } else {
      this.toolConsecutiveFailures.set(toolName, (this.toolConsecutiveFailures.get(toolName) ?? 0) + 1);
    }
  }
}

export function createAgentLoopGuard(options?: AgentLoopGuardOptions): AgentLoopGuard {
  return new AgentLoopGuard(options);
}
