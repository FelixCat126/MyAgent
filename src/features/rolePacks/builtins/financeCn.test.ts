import { describe, expect, it } from 'vitest';
import { runRolePackTests } from '../evaluator';
import { validateRolePackManifest } from '../manifest';
import { FINANCE_CN_MANIFEST, FINANCE_CN_ROLE_PACK } from './financeCn';

describe('finance-cn built-in RolePackManifest', () => {
  it('is a valid declarative pack with only scoped host references and permissions', () => {
    expect(validateRolePackManifest(FINANCE_CN_ROLE_PACK)).toEqual([]);
    expect(FINANCE_CN_MANIFEST).toBe(FINANCE_CN_ROLE_PACK);
    expect(FINANCE_CN_ROLE_PACK.id).toBe('finance-cn');
    expect(FINANCE_CN_ROLE_PACK.permissions).toEqual(['files.read', 'documents.write', 'tools.invoke']);
    expect(FINANCE_CN_ROLE_PACK.tools.map((tool) => tool.target)).toEqual(['finance-reconciliation.run', 'finance-delivery.run']);
    expect(FINANCE_CN_ROLE_PACK.workflows.map((workflow) => workflow.ref)).toEqual(['finance-reconciliation', 'finance-delivery']);
    for (const tool of FINANCE_CN_ROLE_PACK.tools) {
      expect(tool.permissions).not.toContain('network.read');
      expect(tool.target.startsWith('legal.')).toBe(false);
      expect(tool.target).not.toContain('lawyer');
    }
    expect(FINANCE_CN_ROLE_PACK.checks.some((check) => check.kind === 'loss-calculation')).toBe(false);
  });

  it('declares enforceable Decimal, source-cell, group-only and immutable-version contracts', () => {
    expect(FINANCE_CN_ROLE_PACK.schemas['finance-record'].properties).toMatchObject({
      amount: { type: 'string', pattern: expect.stringContaining('\\d{2}') },
      source: { required: ['sheet', 'cell', 'address'] },
    });
    expect(FINANCE_CN_ROLE_PACK.schemas['finance-group-only-match'].properties).toMatchObject({
      kind: { const: 'many-to-many-total' },
      matchedAmount: { const: '0.00' },
      allocations: { maxItems: 0 },
      groupOnly: { const: true },
    });
    expect(FINANCE_CN_ROLE_PACK.schemas['finance-delivery-record'].properties).toMatchObject({ immutable: { const: true } });
    const rules = [FINANCE_CN_ROLE_PACK.instructions.system, ...FINANCE_CN_ROLE_PACK.instructions.guidelines].join('\n');
    for (const phrase of ['Decimal', '来源单元格', '全局唯一', '歧义', '部分匹配', '超额匹配', 'group-only', '不可变']) {
      expect(rules).toContain(phrase);
    }
  });

  it('runs real deterministic eval cases including rejected floating point and fabricated N:M allocations', () => {
    const result = runRolePackTests(FINANCE_CN_ROLE_PACK, 1234);
    expect(result.cases.filter((item) => !item.passed)).toEqual([]);
    expect(result).toMatchObject({
      rolePackId: 'finance-cn', version: '1.0.0', passed: true,
      total: FINANCE_CN_ROLE_PACK.evalCases.length,
      passedCount: FINANCE_CN_ROLE_PACK.evalCases.length,
      testedAt: 1234,
    });
    expect(result.total).toBeGreaterThanOrEqual(4);
    expect(result.cases.map((item) => item.checkId)).toEqual(expect.arrayContaining([
      'finance-input-schema-check', 'finance-group-only-schema-check', 'finance-delivery-schema-check',
    ]));
    expect(result.cases.find((item) => item.caseId === 'binary-number-amount-rejected')?.actual.issues.map((issue) => issue.code)).toEqual(['type']);
    expect(result.cases.find((item) => item.caseId === 'nm-fabricated-allocation-rejected')?.actual.issues.map((issue) => issue.code)).toEqual(['const', 'max-items']);
  });
});
