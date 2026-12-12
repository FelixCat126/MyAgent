import { describe, expect, it } from 'vitest';
import { run } from '../src/engine';
import type { ContractDispositionChange } from '../src/contractDisposition';
import { CONTRACT_SECRET, LAWYER_SECRET, REVIEWER_SECRET, contractDispositionInput } from './contract-disposition-fixtures';

function start() {
  const fixture = contractDispositionInput();
  return run({
    action: 'contract-disposition.run',
    documents: [{ ...fixture.document, path: '/frozen/contract.docx' }],
    diff: fixture.diff,
    contractSide: 'left', playbookId: fixture.playbookId,
    lineageId: 'engine-contract-disposition', revision: 1,
  }) as any;
}

function changesFor(output: any, includeDefer = false): ContractDispositionChange[] {
  const operations = includeDefer ? ['accept', 'amend', 'remove', 'supplement', 'defer'] as const : ['accept', 'amend', 'remove', 'supplement', 'accept'] as const;
  return output.workbench.items.map((item: any, index: number) => {
    const operation = operations[index] ?? 'accept';
    return {
      itemId: item.itemId, operation,
      ...(operation === 'amend' || operation === 'supplement' ? { amendedText: `ENGINE-AMENDED-${index}` } : {}),
      reason: operation === 'accept' ? '' : `${LAWYER_SECRET}-${index}`,
      changedBy: 'ENGINE-LAWYER', changedAt: 10,
    };
  });
}

function revise(computation: any, includeDefer = false) {
  return run({
    action: 'contract-disposition.revise', revision: computation.output.result.revision + 1,
    expectedSourceFingerprint: computation.output.result.sourceFingerprint,
    changes: changesFor(computation.output, includeDefer),
  }, computation.checkpoint) as any;
}

function reviewAll(computation: any) {
  return run({
    action: 'contract-disposition.review', expectedSourceFingerprint: computation.output.result.sourceFingerprint,
    decisions: computation.output.result.issues.filter((issue: any) => issue.status === 'pending' && issue.resolution === 'review').map((issue: any) => ({
      issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
      decision: 'reviewed', reviewer: REVIEWER_SECRET, reason: LAWYER_SECRET, decidedAt: 20,
    })),
  }, computation.checkpoint) as any;
}

function receiptArtifacts(plan: any) {
  const names = [...plan.archive.entries.map((entry: any) => entry.name), plan.archive.manifest.name, plan.archive.name];
  return names.map((name, index) => ({
    name, path: `/published/${plan.generationId}/${name}`, type: 'application/octet-stream', size: 100 + index, sha256: String(index + 1).padStart(64, '0'),
  }));
}

describe('lawyer-cn contract disposition engine lifecycle', () => {
  it('runs from host-parsed sources and allows an incomplete draft without creating a final', () => {
    const first = start();
    expect(first.output.result.summary).toMatchObject({ total: 7, pending: 7 });
    expect(JSON.stringify(first.output.result)).not.toContain(CONTRACT_SECRET);
    expect(JSON.stringify(first.output.workbench)).toContain(CONTRACT_SECRET);
    expect(() => run({
      action: 'contract-disposition.deliver', mode: 'final', generationId: 'contract-final-too-early',
      expectedSourceFingerprint: first.output.result.sourceFingerprint,
    }, first.checkpoint)).toThrow('全部当前条款');
    expect(first.checkpoint.deliveryPreparations).toHaveLength(0);
    expect(first.checkpoint.publications).toHaveLength(0);

    const draft = run({
      action: 'contract-disposition.deliver', mode: 'draft', generationId: 'contract-draft-1',
      expectedSourceFingerprint: first.output.result.sourceFingerprint,
    }, first.checkpoint) as any;
    expect(draft.output.delivery).toMatchObject({ mode: 'draft', testDraft: false, readyForFinalDelivery: false, published: false, externalSubmission: false });
    expect(draft.output.delivery.document.content.text).toContain(CONTRACT_SECRET);
    expect(draft.output.delivery.archive.entries.map((entry: any) => entry.name)).toEqual([
      '律师逐项合同处置工作底稿.docx', '律师逐项合同处置工作底稿.pdf', '律师逐项合同处置工作底稿.xlsx', 'run.json',
    ]);
    expect(JSON.stringify(draft.output.delivery.archive.entries.at(-1).content)).not.toContain(CONTRACT_SECRET);
    expect(draft.output.delivery.archive.manifest.content.summary.pending).toBe(7);
  });

  it('requires current review for final and records only a matching real publication receipt', () => {
    const revised = revise(start());
    expect(revised.output.invalidatedReviewCount).toBe(0);
    expect(revised.output.result.summary).toMatchObject({ accept: 4, amend: 1, remove: 1, supplement: 1, defer: 0, pending: 0 });
    const reviewed = reviewAll(revised);
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(true);
    expect(JSON.stringify(reviewed.output.result)).not.toContain(REVIEWER_SECRET);
    expect(JSON.stringify(reviewed.output.result)).not.toContain(LAWYER_SECRET);
    const delivered = run({
      action: 'contract-disposition.deliver', mode: 'final', generationId: 'contract-final-1',
      expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
    }, reviewed.checkpoint) as any;
    expect(delivered.output.delivery).toMatchObject({ mode: 'final', readyForFinalDelivery: true, externalSubmission: false });
    expect(delivered.output.delivery.archive.manifest.content).toMatchObject({
      generationId: 'contract-final-1', revision: 2, resultFingerprint: reviewed.output.result.resultFingerprint,
      effectiveContractGenerated: false, externalSubmission: false,
    });
    const artifacts = receiptArtifacts(delivered.output.delivery);
    const receipt = {
      published: true, generationId: 'contract-final-1', externalSubmission: false,
      mode: 'final', testDraft: false, readyForFinalDelivery: true,
      ruleBasis: delivered.output.delivery.ruleBasis, classification: delivered.output.delivery.classification,
      artifacts,
    };
    expect(() => run({ action: 'contract-disposition.record-publication', ...receipt, artifacts: artifacts.slice(1) }, delivered.checkpoint)).toThrow('缺少计划成果');
    expect(() => run({ action: 'contract-disposition.record-publication', ...receipt, artifacts: [...artifacts, artifacts[0]] }, delivered.checkpoint)).toThrow('重复成果');
    expect(() => run({
      action: 'contract-disposition.record-publication', ...receipt,
      artifacts: [...artifacts, { ...artifacts[0], name: '计划外.txt' }],
    }, delivered.checkpoint)).toThrow('计划外成果');
    expect(() => run({ action: 'contract-disposition.record-publication', ...receipt, artifacts: artifacts.slice(-1) }, delivered.checkpoint)).toThrow('缺少计划成果');
    const recorded = run({ action: 'contract-disposition.record-publication', ...receipt }, delivered.checkpoint) as any;
    expect(recorded.output.publication).toMatchObject({ generationId: 'contract-final-1', revision: 2, mode: 'final', externalSubmission: false });
    expect(recorded.output.publication.artifacts).toHaveLength(6);
    expect(recorded.checkpoint.publications).toHaveLength(1);
    expect(() => run({ action: 'contract-disposition.record-publication', ...receipt }, delivered.checkpoint)).not.toThrow();
    expect(() => run({ action: 'contract-disposition.record-publication', ...receipt }, recorded.checkpoint)).toThrow('已存在');
    expect(() => run({ action: 'contract-disposition.record-publication', ...receipt, readyForFinalDelivery: false }, delivered.checkpoint)).toThrow('分类');
    expect(() => run({
      action: 'contract-disposition.deliver', mode: 'draft', generationId: 'contract-final-1',
      expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
    }, recorded.checkpoint)).toThrow('已使用');
  });

  it('rejects stale fingerprints and invalidates previous review after a new disposition revision', () => {
    const reviewed = reviewAll(revise(start()));
    const changed = reviewed.output.workbench.items[0];
    const revised = run({
      action: 'contract-disposition.revise', revision: 3,
      expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
      changes: [{ itemId: changed.itemId, operation: 'defer', reason: '等待客户确认', changedBy: 'ENGINE-LAWYER', changedAt: 30 }],
    }, reviewed.checkpoint) as any;
    expect(revised.output.invalidatedReviewCount).toBeGreaterThan(0);
    expect(revised.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(revised.checkpoint.contractDispositionRevisionHistory.at(-1).changes[0].previousValue.operation).toBe('accept');
    expect(() => run({
      action: 'contract-disposition.review', expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
      decisions: reviewed.checkpoint.reviewDecisions.map((decision: any) => ({
        issueId: decision.itemId, fingerprint: decision.fingerprint, issueRevision: decision.revision,
        decision: decision.decision, reviewer: decision.reviewer, reason: decision.reason, decidedAt: decision.decidedAt,
      })),
    }, revised.checkpoint)).toThrow('已变化');
    expect(() => run({
      action: 'contract-disposition.deliver', mode: 'final', generationId: 'contract-defer-final',
      expectedSourceFingerprint: revised.output.result.sourceFingerprint,
    }, revised.checkpoint)).toThrow('无暂缓');
  });
});
