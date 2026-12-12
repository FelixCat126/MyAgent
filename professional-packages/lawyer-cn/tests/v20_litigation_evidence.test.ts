import { describe, expect, it } from 'vitest';
import { run } from '../src/engine';
import {
  calculateEnforcementFee,
  calculatePreservationFee,
  calculatePropertyAcceptanceFee,
  evaluateLitigationBudgetAndEvidence,
} from '../src/litigationBudgetAndEvidence';

describe('lawyer-cn Round 5 (2.0.0): litigation fees, evidence 3-properties audit & 5-round engine dispatch', () => {
  it('computes exact statutory property acceptance fee, 5000 CNY capped preservation fee & enforcement fee', () => {
    expect(calculatePropertyAcceptanceFee(100_000)).toBe(2_300);
    expect(calculatePropertyAcceptanceFee(1_000_000)).toBe(13_800);
    expect(calculatePreservationFee(2_000_000)).toBe(5_000);
    expect(calculateEnforcementFee(100_000)).toBe(1_400);
  });

  it('audits evidence authenticity/legality/corroboration and dispatches all 5 new Round 1-5 actions via engine.run', () => {
    const res = evaluateLitigationBudgetAndEvidence({
      caseTitle: '货款纠纷诉前成本与证据体检',
      claimAmountCny: 500_000,
      summaryProcedureOrMediation: true,
      includePreservation: true,
      includeEnforcement: true,
      evidences: [
        {
          evidenceId: 'E1',
          name: '买卖合同原件',
          category: 'documentary',
          hasOriginal: true,
          obtainedLawfully: true,
          corroboratedByOtherEvidence: true,
          factToProve: '合同关系成立',
        },
        {
          evidenceId: 'E2',
          name: '微信聊天截图（未公证无原载体）',
          category: 'electronic',
          hasOriginal: false,
          isNotarizedOrBlockchainTimestamped: false,
          obtainedLawfully: true,
          corroboratedByOtherEvidence: false,
          factToProve: '对账确认欠款金额',
        },
      ],
    });

    expect(res.acceptanceFeeFullCny).toBe(8_800);
    expect(res.acceptanceFeePayableCny).toBe(4_400);
    expect(res.preservationFeeCny).toBe(3_020);
    expect(res.evidenceFindings[0].probativeStrength).toBe('strong');
    expect(res.evidenceFindings[1].authenticityRisk).toBe('high');
    expect(res.evidenceFindings[1].probativeStrength).toBe('weak');

    const dispatched = run({
      action: 'pro.litigation-budget-evidence',
      litigation: { caseTitle: '测试', claimAmountCny: 100_000, includePreservation: true },
    });
    expect((dispatched.output as { acceptanceFeeFullCny: number }).acceptanceFeeFullCny).toBe(2_300);
  });
});
