export type RulepackFreshnessStatus = 'fresh' | 'stale-soon' | 'expired';

export interface RulepackFreshnessReport {
  ruleSetId?: string;
  policyVersion?: string;
  status: RulepackFreshnessStatus;
  ageDays?: number;
  message: string;
}

const DAY_MS = 86_400_000;

function parseIsoDay(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  const ms = Date.parse(`${trimmed}T00:00:00Z`);
  return Number.isFinite(ms) ? ms : null;
}

/**
 * Evaluates policy rulepack freshness against an explicit reference date (defaults
 * to `nowMs`) so professionals are always warned when tax, LPR, or reporting
 * baselines approach expiry or exceed the staleness window.
 */
export function evaluateRulepackFreshness(
  payload: Record<string, unknown>,
  nowMs: number = Date.now(),
  maxSnapshotAgeDays = 90,
): RulepackFreshnessReport | null {
  const ruleSetId = typeof payload.ruleSetId === 'string'
    ? payload.ruleSetId
    : typeof payload.policyRuleSetId === 'string'
      ? payload.policyRuleSetId
      : undefined;
  const policyVersion = typeof payload.policyVersion === 'string' ? payload.policyVersion : undefined;
  const effectiveToMs = parseIsoDay(payload.effectiveTo);

  // Extract latest LPR snapshot date when present (lawyer-cn)
  let latestSnapshotMs: number | null = null;
  if (Array.isArray(payload.lprReference)) {
    for (const row of payload.lprReference) {
      if (!row || typeof row !== 'object') continue;
      const ms = parseIsoDay((row as Record<string, unknown>).effectiveDate);
      if (ms !== null && (latestSnapshotMs === null || ms > latestSnapshotMs)) {
        latestSnapshotMs = ms;
      }
    }
  }

  if (!ruleSetId && !policyVersion && effectiveToMs === null && latestSnapshotMs === null) {
    return null;
  }

  if (effectiveToMs !== null) {
    const daysLeft = Math.floor((effectiveToMs - nowMs) / DAY_MS);
    if (daysLeft < 0) {
      return {
        ruleSetId,
        policyVersion,
        status: 'expired',
        ageDays: Math.abs(daysLeft),
        message: `规则包 ${ruleSetId ?? ''}（${policyVersion ?? ''}）已超过有效期 ${Math.abs(daysLeft)} 天，正式交付前请更新或人工复核最新法规。`,
      };
    }
    if (daysLeft <= 30) {
      return {
        ruleSetId,
        policyVersion,
        status: 'stale-soon',
        message: `规则包 ${ruleSetId ?? ''} 将于 ${daysLeft} 天内到期，请关注热更新规则。`,
      };
    }
  }

  if (latestSnapshotMs !== null) {
    const ageDays = Math.floor((nowMs - latestSnapshotMs) / DAY_MS);
    if (ageDays > maxSnapshotAgeDays) {
      return {
        ruleSetId,
        policyVersion,
        status: 'stale-soon',
        ageDays,
        message: `LPR 基准快照距今已 ${ageDays} 天（超过 ${maxSnapshotAgeDays} 天阈值），正式测算前请核验全国银行间同业拆借中心当期公告。`,
      };
    }
    return {
      ruleSetId,
      policyVersion,
      status: 'fresh',
      ageDays,
      message: `规则基准有效（${ruleSetId ?? policyVersion ?? '2026'}，快照距今 ${Math.max(0, ageDays)} 天）`,
    };
  }

  return {
    ruleSetId,
    policyVersion,
    status: 'fresh',
    message: `规则包有效（${ruleSetId ?? ''} ${policyVersion ? `v${policyVersion}` : ''}）`.trim(),
  };
}
