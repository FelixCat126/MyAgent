import { describe, expect, it } from 'vitest';
import { reviewContractRedlines } from '../src/contractRiskReview';

describe('lawyer-cn Round 4 (1.17.0): PRC contract redline review & clause revision engine', () => {
  it('flags invalid exemption, arb-or-lit conflict, missing IP ownership and deemed acceptance traps', () => {
    const res = reviewContractRedlines({
      contractTitle: '定制软件外包开发合同',
      contractType: 'service-or-tech',
      partyRole: 'buyer-or-client',
      contractText: [
        '第一条 乙方负责定制开发ERP系统，甲方在交付后3日内逾期未验收视为验收合格。',
        '第二条 本合同最终解释权归乙方所有，乙方对系统故障概不负责。',
        '第三条 因本合同发生争议的，双方可向北京仲裁委员会申请仲裁，也可向甲方所在地人民法院起诉。',
      ].join('\n'),
    });

    const codes = res.findings.map((f) => f.code);
    expect(codes).toContain('ART497_INVALID_EXEMPTION');
    expect(codes).toContain('ARB_LIT_CONFLICT');
    expect(codes).toContain('IP_OWNERSHIP_DEFAULT_TRAP');
    expect(codes).toContain('DEEMED_ACCEPTANCE_RISK');
    expect(res.highRiskCount).toBe(4);
    expect(res.missingEssentialClauses.some((c) => c.includes('送达地址'))).toBe(true);
    expect(res.reportMarkdown).toContain('红线修订');
  });
});
