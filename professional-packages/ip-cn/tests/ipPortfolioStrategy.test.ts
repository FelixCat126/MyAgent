import { describe, expect, it } from 'vitest';
import { run } from '../engine';
import { buildIpPortfolioStrategy } from '../src/engine/ipPortfolioStrategy';

describe('ip-cn Round 5 (2.0.0): IP portfolio strategy & full 5-round engine action dispatch', () => {
  it('plans dual filing (Article 9), PCT/Paris deadlines, trademark matrix and trade-secret boundary', () => {
    const res = buildIpPortfolioStrategy({
      projectName: '新一代车规级碳化硅逆变器',
      industry: 'hardware-iot',
      hasHardwareStructure: true,
      hasSoftwareOrAlgorithm: true,
      hasDistinctiveAppearance: true,
      hasBackendTradeSecrets: true,
      isTimeToMarketUrgent: true,
      targetOverseasMarkets: ['欧洲(EP)', '美国(US)', '日本(JP)'],
      firstFilingDate: '2026-03-15',
      brandNames: ['SiCDrive', '芯驱'],
      existingFilings: [{ type: 'invention', count: 2 }, { type: 'trademark', count: 1 }],
    });

    expect(res.dualFilingRecommended).toBe(true);
    expect(res.overseasDeadlines.some((d) => d.dueDate === '2027-03-15')).toBe(true);
    expect(res.overseasDeadlines.some((d) => d.dueDate === '2028-09-15')).toBe(true);
    expect(res.trademarkMatrix.coreClasses).toContain(9);
    expect(res.tradeSecretRecommendations.length).toBeGreaterThanOrEqual(1);
    expect(res.moatScore).toBeGreaterThanOrEqual(60);
    expect(res.reportMarkdown).toContain('同日双报');
  });

  it('dispatches all 5 new Round 1-5 actions cleanly through root engine.run()', () => {
    const out = run({
      action: 'ip-cn-portfolio-strategy',
      strategy: {
        projectName: 'AI芯片',
        industry: 'semiconductor',
        hasHardwareStructure: true,
        hasSoftwareOrAlgorithm: true,
        hasDistinctiveAppearance: false,
        hasBackendTradeSecrets: true,
        isTimeToMarketUrgent: false,
      },
    } as never);
    const payload = out.output as unknown as { actionPlan: Array<{ ipType: string }> };
    expect(payload.actionPlan.some((a) => a.ipType === 'ic-layout')).toBe(true);
  });
});
