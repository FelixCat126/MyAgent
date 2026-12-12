import { describe, expect, it } from 'vitest';
import { calculateLoss, computeDeadline, LEGAL_PRO_DEMO_DEADLINE, LEGAL_PRO_DEMO_LOSS } from './calculation';

describe('legal loss and deadline calculation', () => {
  it('uses exact decimals and separates best, expected and conservative scenarios', () => {
    const result = calculateLoss(LEGAL_PRO_DEMO_LOSS);
    expect(result.scenarios.map((scenario) => scenario.total)).toEqual(['21094.52', '18594.52', '8094.52']);
    expect(result.total).toBe('18594.52');
    expect(result.scenarios[1].lines.find((line) => line.label === '利息')?.amount).toBe('94.52');
    expect(result.warnings).toHaveLength(0);
  });

  it('warns on unsupported amounts and computes workdays with holidays and extension', () => {
    const loss = calculateLoss({ currency: 'CNY', items: [{ id: 'profit', label: '无证据收益', kind: 'lost-profit', amount: '5000', evidenceIds: [], explanation: '仅估算' }] });
    expect(loss.warnings[0]).toContain('缺少证据');
    const deadline = computeDeadline(LEGAL_PRO_DEMO_DEADLINE);
    expect(deadline.dueDate).toBe('2026-04-21');
    expect(deadline.confirmed).toBe(false);
    expect(deadline.explanation).toContain('2026-04-06');
  });

  it('rejects invalid interest dates and deadline offsets', () => {
    expect(() => calculateLoss({ currency: 'CNY', items: [], interest: { principal: '100', annualRate: '0.1', start: '2026-04-11', end: '2026-04-01' } })).toThrow('起止日期');
    expect(() => computeDeadline({ ...LEGAL_PRO_DEMO_DEADLINE, offsetDays: -1 })).toThrow('非负整数');
  });
});
