import { describe, expect, it } from 'vitest';
import { runTaxEngine } from '../../src/tax/engine';
import { recordTaxPublication } from '../../src/tax/publication';
import type { TaxDeliveryPlan, TaxEngineInput } from '../../src/tax/types';
import { reviewedRunInput } from './fixtures';

function receipt(plan: TaxDeliveryPlan) {
  const names = [
    ...plan.archive.entries.map((entry) => entry.name),
    plan.archive.manifest.name,
    plan.archive.name,
  ];
  return {
    published: true as const,
    externalSubmission: false as const,
    generationId: plan.generationId,
    mode: plan.mode,
    testDraft: plan.testDraft,
    readyForFinalDelivery: plan.readyForFinalDelivery,
    ruleBasis: plan.ruleBasis,
    classification: plan.classification,
    artifacts: names.map((name, index) => ({
      name,
      path: `/published/${name}`,
      type: name.endsWith('.zip') ? 'application/zip' : name.endsWith('.json') ? 'application/json' : 'application/octet-stream',
      size: index + 1,
      sha256: 'a'.repeat(64),
    })),
  };
}

describe('tax publication history', () => {
  it('records only real matching receipts with mode, classification and complete file metadata', () => {
    const first = runTaxEngine(reviewedRunInput());
    const delivered = runTaxEngine({
      ...reviewedRunInput(), operation: 'deliver',
      delivery: { generationId: 'tax-publication-draft', mode: 'draft' },
    }, first.checkpoint);
    const plan = delivered.output.delivery!;
    expect(delivered.checkpoint.publications).toEqual([]);
    const recorded = runTaxEngine({ action: 'record-publication', ...receipt(plan) } as unknown as TaxEngineInput, delivered.checkpoint);
    expect(recorded.checkpoint.publications).toHaveLength(1);
    const publication = recorded.output.result.publications[0]!;
    expect(publication).toMatchObject({
      generationId: 'tax-publication-draft', lineageId: first.output.result.lineageId,
      revision: 1, mode: 'draft', testDraft: true, readyForFinalDelivery: false, externalSubmission: false,
    });
    expect(publication.artifacts.every((artifact) => artifact.size > 0 && artifact.type && artifact.sha256)).toBe(true);
    expect(() => recordTaxPublication(recorded.checkpoint, receipt(plan))).toThrow('已存在');
    expect(() => recordTaxPublication(delivered.checkpoint, { ...receipt(plan), mode: 'final' })).toThrow('分类');
    expect(() => recordTaxPublication(delivered.checkpoint, {
      ...receipt(plan), artifacts: receipt(plan).artifacts.slice(1),
    })).toThrow('缺少计划成果');
    expect(() => recordTaxPublication(delivered.checkpoint, {
      ...receipt(plan), artifacts: receipt(plan).artifacts.map((artifact, index) => index === 0 ? { ...artifact, sha256: 'bad' } : artifact),
    })).toThrow('文件元数据');
  });
});
