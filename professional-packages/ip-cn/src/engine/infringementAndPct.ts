export interface InfringementFeatureInput {
  featureId: string;
  claimFeature: string;
  accusedMatch: 'literal' | 'equivalent' | 'missing' | 'unreviewed';
  meansFunctionEffectSame?: boolean;
  estoppelRisk?: boolean;
  note?: string;
}

export interface BilingualClaimPair {
  claimNo: number;
  cnText: string;
  enText: string;
}

export interface InfringementAndPctInput {
  claimLabel?: string;
  features?: InfringementFeatureInput[];
  bilingualClaims?: BilingualClaimPair[];
}

export interface InfringementAndPctResult {
  schemaVersion: 1;
  infringementScorecard?: {
    claimLabel: string;
    totalFeatures: number;
    literalCount: number;
    equivalentCount: number;
    missingCount: number;
    unreviewedCount: number;
    estoppelBlocked: boolean;
    preliminarySignal: 'high-infringement-risk' | 'possible-equivalents' | 'non-infringement-signal' | 'incomplete-review';
    rows: InfringementFeatureInput[];
  };
  pctBilingualAudit?: {
    pairCount: number;
    consistent: boolean;
    issues: Array<{ claimNo: number; code: string; message: string }>;
  };
  reportMarkdown: string;
  disclaimer: string;
}

const DISCLAIMER = '侵权“全面覆盖/等同原则”特征打分与 PCT 中英双语权利要求一致性核查均为辅助比对工具，不构成官方审查或司法侵权判定结论。';

function extractNumbers(text: string): string[] {
  // Match numeric literals even when directly attached to units like "5mm" or "50℃" or CJK text.
  return [...String(text ?? '').matchAll(/\d+(?:\.\d+)?/g)].map((m) => m[0]);
}

function countOpenCloseSignals(text: string): { open: boolean; closed: boolean } {
  const s = String(text ?? '').toLowerCase();
  return {
    open: /包括|包含|comprising|including/.test(s),
    closed: /由.*组成|consisting of/.test(s),
  };
}

export function evaluateInfringementAndPct(input: InfringementAndPctInput): InfringementAndPctResult {
  const md: string[] = ['## 专利侵权判定打分卡与 PCT 双语一致性核查', ''];
  let infringementScorecard: InfringementAndPctResult['infringementScorecard'];
  let pctBilingualAudit: InfringementAndPctResult['pctBilingualAudit'];

  if (Array.isArray(input.features) && input.features.length > 0) {
    const literalCount = input.features.filter((f) => f.accusedMatch === 'literal').length;
    const equivalentCount = input.features.filter((f) => f.accusedMatch === 'equivalent').length;
    const missingCount = input.features.filter((f) => f.accusedMatch === 'missing').length;
    const unreviewedCount = input.features.filter((f) => f.accusedMatch === 'unreviewed').length;
    const estoppelBlocked = input.features.some((f) => f.accusedMatch === 'equivalent' && f.estoppelRisk === true);
    let signal: NonNullable<InfringementAndPctResult['infringementScorecard']>['preliminarySignal'];
    if (unreviewedCount > 0) signal = 'incomplete-review';
    else if (missingCount > 0) signal = 'non-infringement-signal';
    else if (equivalentCount > 0 && !estoppelBlocked) signal = 'possible-equivalents';
    else if (equivalentCount > 0 && estoppelBlocked) signal = 'non-infringement-signal';
    else signal = 'high-infringement-risk';

    infringementScorecard = {
      claimLabel: input.claimLabel?.trim() || '独立权利要求 1',
      totalFeatures: input.features.length,
      literalCount,
      equivalentCount,
      missingCount,
      unreviewedCount,
      estoppelBlocked,
      preliminarySignal: signal,
      rows: input.features,
    };
    md.push(
      `### 全面覆盖 + 等同原则核查（${infringementScorecard.claimLabel}）`,
      `- 字面落入：${literalCount} ｜ 等同落入：${equivalentCount} ｜ 缺失：${missingCount} ｜ 待复核：${unreviewedCount} ｜ 禁止反悔风险：${estoppelBlocked ? '⚠️ 触发' : '未触发'}`,
      `- 综合风险信号：**${signal}**`,
      '',
      '| 特征 | 权利要求技术特征 | 比对结果 | 禁止反悔 | 备注 |',
      '|------|------------------|----------|----------|------|',
      ...input.features.map((f) => `| ${f.featureId} | ${f.claimFeature} | ${f.accusedMatch} | ${f.estoppelRisk ? '是' : '否'} | ${f.note ?? '-'} |`),
      '',
    );
  }

  if (Array.isArray(input.bilingualClaims) && input.bilingualClaims.length > 0) {
    const issues: Array<{ claimNo: number; code: string; message: string }> = [];
    for (const pair of input.bilingualClaims) {
      const cnNums = extractNumbers(pair.cnText).sort();
      const enNums = extractNumbers(pair.enText).sort();
      if (cnNums.join(',') !== enNums.join(',')) {
        issues.push({
          claimNo: pair.claimNo,
          code: 'NUMERIC_MISMATCH',
          message: `权利要求 ${pair.claimNo} 中英文数值不一致：CN=[${cnNums.join(', ')}] vs EN=[${enNums.join(', ')}]`,
        });
      }
      const cnMode = countOpenCloseSignals(pair.cnText);
      const enMode = countOpenCloseSignals(pair.enText);
      if (cnMode.closed !== enMode.closed || (cnMode.open && !enMode.open && !enMode.closed)) {
        issues.push({
          claimNo: pair.claimNo,
          code: 'TRANSITION_MISMATCH',
          message: `权利要求 ${pair.claimNo} 开放/封闭过渡词（包括/comprising vs 由…组成/consisting of）中英文不对应`,
        });
      }
      if (!pair.cnText.trim() || !pair.enText.trim()) {
        issues.push({
          claimNo: pair.claimNo,
          code: 'EMPTY_PAIR',
          message: `权利要求 ${pair.claimNo} 缺少中文或英文译文`,
        });
      }
    }
    pctBilingualAudit = {
      pairCount: input.bilingualClaims.length,
      consistent: issues.length === 0,
      issues,
    };
    md.push(
      `### PCT 中英双语权利要求一致性核查（共 ${pair.lengthText(input.bilingualClaims.length)}）`,
      issues.length
        ? issues.map((i) => `- ⚠️ [${i.code}] ${i.message}`).join('\n')
        : '- 数值与开放/封闭过渡词均未发现明显中英差异。',
      '',
    );
  }

  if (!infringementScorecard && !pctBilingualAudit) {
    throw new Error('请至少提供 features（侵权特征比对）或 bilingualClaims（PCT 双语权利要求）之一');
  }
  md.push(`> ${DISCLAIMER}`);
  return {
    schemaVersion: 1,
    ...(infringementScorecard ? { infringementScorecard } : {}),
    ...(pctBilingualAudit ? { pctBilingualAudit } : {}),
    reportMarkdown: md.join('\n'),
    disclaimer: DISCLAIMER,
  };
}

const pair = { lengthText: (n: number) => `${n} 项对照` };
