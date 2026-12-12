import { describe, expect, it } from 'vitest';
import { run } from '../engine';
import { legalIntakeDemoDocuments } from './fixtures';
import type { LegalLossClaimInput } from '../legalPro/types';
import type { LegalIntakeResult } from './types';

function claim(): LegalLossClaimInput {
  return {
    scenarioId: 'conservative',
    reason: '律师按现有订单证明力选择保守口径，等待当事人确认',
    input: {
      currency: 'CNY',
      items: [
        { id: 'lost-profit', label: '停产损失', kind: 'lost-profit', amount: '10000', evidenceIds: ['source-contract-1-contract01'], explanation: '按现有材料暂计，仍须核查因果关系', expectedFactor: '0.8', conservativeFactor: '0.25' },
        { id: 'legal-cost', label: '合理维权支出', kind: 'legal-cost', amount: '1000', evidenceIds: ['source-invoice-2-invoice01'], explanation: '按票据暂计', conservativeFactor: '0.5' },
        { id: 'recovery', label: '已回收款项', kind: 'recovery', amount: '500', evidenceIds: ['source-invoice-2-invoice01'], explanation: '避免重复受偿', conservativeFactor: '0.5' },
      ],
    },
  };
}

function synthesize(lossClaim: LegalLossClaimInput | null = claim()) {
  return run({ action: 'intake.synthesize', documents: legalIntakeDemoDocuments(), matterName: '非维修损失测试', lossClaim, lineageId: 'loss-lineage', revision: 1 });
}

function resultOf(output: ReturnType<typeof synthesize>): LegalIntakeResult {
  return (output.output as { result: LegalIntakeResult }).result;
}

function checkpointOf(output: ReturnType<typeof synthesize>): Record<string, any> {
  return output.checkpoint as Record<string, any>;
}

describe('explicit legal loss claim lifecycle', () => {
  it('uses conservative consistently in pleading, XLSX request, hearing and delivery without merging repair estimates', () => {
    const built = synthesize();
    const result = resultOf(built);
    expect(result.matter.loss?.scenarios.map((scenario) => scenario.total)).toEqual(['10500.00', '8500.00', '2750.00']);
    expect(result.matter.loss?.total).toBe('8500.00');
    expect(result.pleading.claimedAmount).toBe('2750.00');
    expect(result.pleading.fields.find((field) => field.id === 'claims')?.value).toContain('保守情景');
    expect(JSON.stringify(result.matter.lossClaim)).not.toContain('repair-1');

    const requests = (built.output as any).artifactRequests as Array<{ id: string; content?: string }>;
    const workbook = requests.find((request) => request.id === 'calculation-xlsx');
    expect(workbook?.content).toContain('当前用于起诉状、开庭金额计划和交付的情景：保守情景');
    expect(workbook?.content).toContain('暂计 2750.00 CNY');
    expect(workbook?.content).toContain('| 保守情景（折减不确定收益） | 合计 | — | 2750.00 | 是 |');

    const hearing = run({ action: 'hearing.build', result, expectedSourceFingerprint: result.sourceFingerprint });
    expect((hearing.output as any).plan.amounts).toMatchObject({ selectedScenarioId: 'conservative', selectedTotal: '2750.00', expectedTotal: '8500.00' });
    expect((hearing.output as any).speeches[0].amountStatement).toContain('当前采用保守情景（折减不确定收益）：2750.00 CNY');
    expect((hearing.output as any).qa.filter((issue: any) => issue.severity === 'error')).toEqual([]);

    const delivery = run({ action: 'delivery.plan', result, mode: 'draft', artifacts: [], sourceTaskId: 'source-task', lineageId: 'loss-lineage', generationId: 'loss-draft-1' });
    expect((delivery.output as any).manifest).toMatchObject({ lossScenarioId: 'conservative', claimedAmount: '2750.00', lossCurrency: 'CNY', mode: 'draft' });
    expect((delivery.output as any).manifest.warnings.join('\n')).toContain('不代表法院支持金额或已递交');
    expect(result.matter.loss?.warnings.join('\n')).toContain('不表示已向法院或第三方递交');
  });

  it('supports loss-only replacement and inheritance, null withdrawal and legacy expected repair fallback', () => {
    const initial = synthesize();
    const replacement: LegalLossClaimInput = {
      scenarioId: 'conservative', reason: '仅保留重新证明的一项损失',
      input: { currency: 'CNY', items: [{ id: 'replacement', label: '替换后的损失', kind: 'principal', amount: '4000', evidenceIds: ['source-contract-1-contract01'], explanation: '完整替换而非局部合并', conservativeFactor: '0.5' }] },
    };
    const revised = run({ action: 'intake.revise', revision: 2, lossClaim: replacement }, checkpointOf(initial));
    const revisedResult = resultOf(revised);
    expect(revisedResult.revision).toBe(2);
    expect(revisedResult.matter.lossClaim).toEqual(replacement);
    expect(revisedResult.pleading.claimedAmount).toBe('2000.00');
    expect(revisedResult.matter.loss?.total).toBe('4000.00');
    expect(revisedResult.matter.parties[0].name.value).toBe('远山制造有限公司');
    expect(revised.checkpoint).toMatchObject({ lossClaim: replacement, loss: revisedResult.matter.loss });

    const inherited = run({
      action: 'intake.revise', revision: 2,
      overrides: [{ documentId: 'source-contract-1-contract01', fieldId: 'buyer-name', value: '字段修订买方有限公司', reason: '核对营业执照' }],
    }, checkpointOf(initial));
    expect(resultOf(inherited).matter.lossClaim).toEqual(claim());
    expect(resultOf(inherited).pleading.claimedAmount).toBe('2750.00');

    const withdrawn = run({ action: 'intake.revise', revision: 3, lossClaim: null }, checkpointOf(revised));
    expect(resultOf(withdrawn).matter.lossClaim).toBeUndefined();
    expect(resultOf(withdrawn).matter.loss?.total).toBe('5000.00');
    expect(resultOf(withdrawn).pleading.claimedAmount).toBe('5000.00');
    expect(withdrawn.checkpoint).not.toHaveProperty('lossClaim');

    const legacy = resultOf(synthesize(null));
    expect(legacy.matter.lossClaim).toBeUndefined();
    expect(legacy.matter.loss?.total).toBe('5000.00');
    expect(legacy.pleading.claimedAmount).toBe('5000.00');
  });

  it('rejects completely empty revisions and stale source fingerprints', () => {
    const initial = synthesize();
    expect(() => run({ action: 'intake.revise', revision: 2 }, checkpointOf(initial))).toThrow('完全空修订');
    expect(() => run({ action: 'intake.revise', revision: 2, overrides: [] }, checkpointOf(initial))).toThrow('完全空修订');
    expect(() => run({ action: 'intake.revise', revision: 2, lossClaim: undefined }, checkpointOf(initial))).toThrow('完全空修订');
    expect(() => run({ action: 'intake.revise', revision: 2, lossClaim: claim() }, checkpointOf(initial))).toThrow('未发生变化');
    expect(() => run({ action: 'intake.revise', revision: 2, lossClaim: null, expectedSourceFingerprint: '0'.repeat(64) }, checkpointOf(initial))).toThrow('来源案件已变化');
  });
});
