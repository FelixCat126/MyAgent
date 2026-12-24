import { describe, expect, it } from 'vitest';
import { buildProfessionalPackToolGuide, getPackToolCatalog } from './professionalPackCatalog';

describe('professionalPackCatalog', () => {
  it('declares chat-ready pure-engine run entries for all four official 2.0 packs', () => {
    for (const packId of ['finance-cn', 'ip-cn', 'lawyer-cn', 'medical-research-cn']) {
      expect(getPackToolCatalog(packId).length, `${packId} should expose at least one catalog entry`).toBeGreaterThan(0);
    }
    expect(getPackToolCatalog('finance-cn').map((e) => e.executionId)).toContain('finance-tax-cit-adjustment');
    expect(getPackToolCatalog('ip-cn').map((e) => e.executionId)).toContain('ip-cn-fto-analysis');
    expect(getPackToolCatalog('lawyer-cn').map((e) => e.executionId)).toContain('pro.statute-deadlines');
    expect(getPackToolCatalog('medical-research-cn').map((e) => e.executionId)).toContain('medical-quick-analyze');
  });

  it('filters catalog entries strictly to executionIds confirmed present in the active manifest', () => {
    const guide = buildProfessionalPackToolGuide([
      {
        packId: 'finance-cn',
        version: '2.0.0',
        availableRunExecutionIds: new Set(['finance-tax-cit-adjustment']),
      },
      {
        packId: 'ip-cn',
        version: '2.0.0',
        availableRunExecutionIds: new Set(['some-unrelated-exec']),
      },
    ]);
    expect(guide).toContain('finance-tax-cit-adjustment');
    expect(guide).not.toContain('finance-tax-vat-calc');
    expect(guide).not.toContain('ip-cn-fto-analysis');
    expect(guide).toContain('强制确定性执行契约');
  });

  it('returns empty string when no mounted pack has matching catalog entries', () => {
    expect(buildProfessionalPackToolGuide([])).toBe('');
    expect(buildProfessionalPackToolGuide([{ packId: 'custom-pack' }])).toBe('');
  });
});
