import { describe, expect, it } from 'vitest';
import { assessContractPlaybook, verifyAuthorityText, LEGAL_AUTHORITIES } from './research';
import type { SemanticDiffResult } from './types';

const diff: SemanticDiffResult = {
  leftPath: 'old.docx', rightPath: 'new.docx', clauses: [],
  changes: [{
    id: 'c1', category: 'responsibility', changeType: 'modified', field: '质量异议与验收',
    left: { value: '3日内提出异议', anchor: { side: 'left', path: 'old.docx', line: 1, excerpt: '3日内提出异议' } },
    right: { value: '15日内提出异议', anchor: { side: 'right', path: 'new.docx', line: 2, excerpt: '15日内提出异议' } },
  }],
  tables: [], files: [], issues: [], warnings: [], incomplete: false,
  summary: { clausesAdded: 0, clausesDeleted: 0, clausesModified: 1, semanticChanges: 1, tableCellChanges: 0, fileChanges: 0, errors: 0, reviews: 0, warnings: 0 },
  disclaimer: '本结果由确定性规则生成，仅供复核，不构成法律意见；未识别不等于不存在问题。',
};

describe('legal research and playbooks', () => {
  it('maps contract changes to equipment-specific review checks and anchors', () => {
    const result = assessContractPlaybook('equipment-sale', diff);
    const quality = result.items.find((item) => item.id === 'quality-objection');
    expect(quality?.changeIds).toEqual(['c1']);
    expect(quality?.excerpts.some((excerpt) => excerpt.includes('15日内提出异议') && excerpt.includes('new.docx#L2'))).toBe(true);
    expect(assessContractPlaybook('equipment-sale', { ...diff, incomplete: true }).warnings[0]).toContain('不能据此认定');
  });

  it('verifies official text only on an exact article and source match', () => {
    const authority = LEGAL_AUTHORITIES[0];
    const verified = verifyAuthorityText(authority, { ok: true, status: 200, text: `前言${authority.article}<em>${authority.quotedText}</em>后文`, checkedAt: 1, contentHash: 'abc', sourceTitle: authority.law, effectiveDate: authority.effectiveDate, current: true });
    expect(verified.status).toBe('official-verified');
    expect(LEGAL_AUTHORITIES[1].quotedText).toContain('；但是，不得超过违约一方订立合同时预见到或者应当预见到的因违约可能造成的损失');
    const invalid = verifyAuthorityText(authority, { ok: true, status: 200, text: '不同内容', checkedAt: 2, contentHash: 'def' });
    expect(invalid.status).toBe('invalid');
    const wrongArticle = verifyAuthorityText(authority, { ok: true, status: 200, text: `第一条${authority.quotedText}`, checkedAt: 2, contentHash: 'def' });
    expect(wrongArticle.status).toBe('invalid');
    const wrongLaw = verifyAuthorityText(authority, { ok: true, status: 200, text: `${authority.article}${authority.quotedText}`, checkedAt: 2, contentHash: 'def', sourceTitle: '其他法律' });
    expect(wrongLaw.status).toBe('invalid');
  });

  it('rejects unofficial and redirected sources instead of claiming verification', () => {
    const authority = LEGAL_AUTHORITIES[0];
    const unofficial = verifyAuthorityText({ ...authority, sourceUri: 'https://example.com/law' }, { ok: true, status: 200, text: authority.quotedText, checkedAt: 3, contentHash: 'ghi' });
    expect(unofficial.status).toBe('unofficial');
    const redirected = verifyAuthorityText(authority, { ok: true, status: 200, text: `${authority.article}${authority.quotedText}`, checkedAt: 4, contentHash: 'jkl', finalUrl: 'https://example.com/copied-law' });
    expect(redirected.status).toBe('invalid');
    expect(redirected.error).toContain('重定向');
  });
});
