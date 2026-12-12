import { describe, expect, it } from 'vitest';
import {
  applyContractDispositionChanges,
  calculateContractDisposition,
  contractDispositionMarkdown,
  contractDispositionPublicArtifact,
  contractDispositionWorkbench,
  reviewContractDisposition,
  type ContractDispositionChange,
  type ContractDispositionComputation,
} from '../src/contractDisposition';
import { CONTRACT_SECRET, LAWYER_SECRET, REVIEWER_SECRET, contractDispositionInput } from './contract-disposition-fixtures';

function start() {
  return calculateContractDisposition(contractDispositionInput(), { lineageId: 'contract-disposition-test', revision: 1 });
}

function decisionsFor(computation: ContractDispositionComputation): ContractDispositionChange[] {
  const operations = ['accept', 'amend', 'remove', 'supplement', 'defer'] as const;
  return computation.detail.items.map((item, index) => {
    const operation = operations[index] ?? 'accept';
    return {
      itemId: item.itemId,
      operation,
      ...(operation === 'amend' || operation === 'supplement' ? { amendedText: `律师修改文本-${index}` } : {}),
      reason: operation === 'accept' ? '' : `${LAWYER_SECRET}-${index}`,
      changedBy: 'TEST-ONLY-LAWYER', changedAt: 10,
    };
  });
}

function revisedWithAllDecisions() {
  const first = start();
  const changed = applyContractDispositionChanges(first.detail.input, decisionsFor(first));
  return calculateContractDisposition(changed.input, {
    lineageId: first.result.lineageId,
    revision: 2,
    reviewDecisions: first.result.reviewDecisions,
    revisionHistory: [{ revision: 2, previousSourceFingerprint: first.result.sourceFingerprint, changes: changed.applied }],
  });
}

function reviewAll(computation: ContractDispositionComputation) {
  return reviewContractDisposition(computation, computation.result.issues
    .filter((issue) => issue.status === 'pending' && issue.resolution === 'review')
    .map((issue) => ({
      issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
      decision: 'reviewed' as const, reviewer: REVIEWER_SECRET, reason: LAWYER_SECRET, decidedAt: 20,
    })));
}

describe('lawyer-cn current structured contract dispositions', () => {
  it('derives stable source-bound item ids and keeps public artifacts minimal', () => {
    const first = start();
    const again = start();
    expect(first.detail.items).toHaveLength(7);
    expect(first.detail.items.map((item) => item.itemId)).toEqual(again.detail.items.map((item) => item.itemId));
    expect(first.detail.items.every((item) => item.itemId.startsWith('cdi-') && item.documentSha256 === 'a'.repeat(64))).toBe(true);
    expect(first.detail.items.every((item) => item.sourceRefs.length === 1 && item.locator.startsWith('L'))).toBe(true);
    expect(first.result.summary).toMatchObject({ total: 7, pending: 7, decided: 0, sourceComplete: true });
    expect(first.result.reviewSummary.readyForFinalDelivery).toBe(false);
    const publicText = JSON.stringify(contractDispositionPublicArtifact(first.result));
    expect(publicText).not.toContain(CONTRACT_SECRET);
    expect(publicText).not.toContain('连续运行测试');
    expect(contractDispositionWorkbench(first)).toMatchObject({ revision: 1, document: { id: 'contract-document-1' } });
    expect(JSON.stringify(contractDispositionWorkbench(first))).toContain(CONTRACT_SECRET);

    const changed = contractDispositionInput();
    changed.document.sha256 = 'b'.repeat(64);
    const other = calculateContractDisposition(changed, { lineageId: 'contract-disposition-test', revision: 1 });
    expect(other.detail.items.map((item) => item.itemId)).not.toEqual(first.detail.items.map((item) => item.itemId));
  });

  it('appends all five decision types with previous values and never auto-approves defer', () => {
    const revised = revisedWithAllDecisions();
    expect(revised.result.summary).toMatchObject({ total: 7, pending: 0, decided: 7, accept: 3, amend: 1, remove: 1, supplement: 1, defer: 1 });
    expect(revised.detail.revisionHistory).toHaveLength(1);
    expect(revised.detail.revisionHistory[0]?.changes).toHaveLength(7);
    expect(revised.detail.revisionHistory[0]?.changes.every((change) => change.previousValue === null)).toBe(true);
    expect(revised.result.status).toBe('needs-revision');
    expect(revised.result.reviewSummary.readyForFinalDelivery).toBe(false);
    const reviewed = reviewAll(revised);
    expect(reviewed.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(reviewed.result.issues.some((issue) => issue.code === 'CD_ITEM_DEFERRED' && issue.resolution === 'revise')).toBe(true);
    const publicText = JSON.stringify(contractDispositionPublicArtifact(reviewed.result));
    expect(publicText).not.toContain(LAWYER_SECRET);
    expect(publicText).not.toContain(REVIEWER_SECRET);
    expect(contractDispositionMarkdown(reviewed)).toContain(LAWYER_SECRET);
    expect(contractDispositionMarkdown(reviewed)).toContain('律师修改文本-1');
  });

  it('invalidates old reviews on revision and permits final only after every current item is decided and reviewed', () => {
    const reviewed = reviewAll(revisedWithAllDecisions());
    const deferred = reviewed.detail.items.find((item) => item.decision?.operation === 'defer')!;
    const changed = applyContractDispositionChanges(reviewed.detail.input, [{
      itemId: deferred.itemId, operation: 'accept', reason: '完成补充材料后接受', changedBy: 'TEST-ONLY-LAWYER', changedAt: 30,
    }]);
    const revised = calculateContractDisposition(changed.input, {
      lineageId: reviewed.result.lineageId, revision: 3,
      reviewDecisions: reviewed.result.reviewDecisions,
      revisionHistory: [...reviewed.detail.revisionHistory, { revision: 3, previousSourceFingerprint: reviewed.result.sourceFingerprint, changes: changed.applied }],
    });
    expect(revised.result.revision).toBe(3);
    expect(revised.result.reviewSummary.readyForFinalDelivery).toBe(false);
    expect(revised.result.issues.filter((issue) => issue.status === 'reviewed')).toHaveLength(0);
    expect(() => reviewContractDisposition(revised, [{
      issueId: reviewed.result.issues.find((issue) => issue.resolution === 'review')!.id,
      fingerprint: reviewed.result.issues.find((issue) => issue.resolution === 'review')!.fingerprint,
      issueRevision: 2, decision: 'reviewed', reviewer: REVIEWER_SECRET, reason: LAWYER_SECRET, decidedAt: 31,
    }])).toThrow('不匹配');
    const current = reviewAll(revised);
    expect(current.result.status).toBe('reconciled');
    expect(current.result.reviewSummary.readyForFinalDelivery).toBe(true);
    expect(current.result.summary.defer).toBe(0);
    expect(changed.applied[0]?.previousValue?.operation).toBe('defer');
  });

  it('fails closed for incomplete sources, empty extraction and partial decisions', () => {
    const incomplete = contractDispositionInput();
    incomplete.diff.incomplete = true;
    const current = calculateContractDisposition(incomplete, { lineageId: 'incomplete-contract', revision: 1 });
    expect(current.result.issues).toContainEqual(expect.objectContaining({ code: 'CD_SOURCE_INCOMPLETE', resolution: 'revise' }));
    expect(current.result.sourceComplete).toBe(false);

    const empty = contractDispositionInput();
    empty.document.text = '合同标题\n买方：买方\n卖方：卖方';
    const noItems = calculateContractDisposition(empty, { lineageId: 'empty-contract', revision: 1 });
    expect(noItems.detail.items).toHaveLength(0);
    expect(noItems.result.issues).toContainEqual(expect.objectContaining({ code: 'CD_NO_STRUCTURED_CLAUSES', resolution: 'revise' }));
    expect(noItems.result.reviewSummary.readyForFinalDelivery).toBe(false);

    const first = start();
    const one = applyContractDispositionChanges(first.detail.input, [decisionsFor(first)[0]!]);
    const partial = calculateContractDisposition(one.input, { lineageId: first.result.lineageId, revision: 2 });
    expect(partial.result.summary.pending).toBe(6);
    expect(reviewAll(partial).result.reviewSummary.readyForFinalDelivery).toBe(false);
  });

  it('rejects unknown or duplicate items, invalid operations and incomplete required fields', () => {
    const first = start();
    const item = first.detail.items[0]!;
    expect(() => applyContractDispositionChanges(first.detail.input, [{ ...decisionsFor(first)[0]!, itemId: 'unknown' }])).toThrow('未知');
    expect(() => applyContractDispositionChanges(first.detail.input, [decisionsFor(first)[0]!, decisionsFor(first)[0]!])).toThrow('重复');
    expect(() => applyContractDispositionChanges(first.detail.input, [{ itemId: item.itemId, operation: 'approve' as never, changedBy: 'L', changedAt: 1 }])).toThrow('非法');
    expect(() => applyContractDispositionChanges(first.detail.input, [{ itemId: item.itemId, operation: 'amend', reason: 'R', changedBy: 'L', changedAt: 1 }])).toThrow('修改文本');
    expect(() => applyContractDispositionChanges(first.detail.input, [{ itemId: item.itemId, operation: 'remove', changedBy: 'L', changedAt: 1 }])).toThrow('理由');
    expect(() => applyContractDispositionChanges(first.detail.input, [{ itemId: item.itemId, operation: 'accept', changedBy: '', changedAt: 1 }])).toThrow('修订人');

    const duplicated = contractDispositionInput();
    duplicated.dispositions = [
      { itemId: item.itemId, operation: 'accept', amendedText: null, reason: '', changedBy: 'L', changedAt: 1 },
      { itemId: item.itemId, operation: 'accept', amendedText: null, reason: '', changedBy: 'L', changedAt: 1 },
    ];
    expect(() => calculateContractDisposition(duplicated, { lineageId: 'duplicate-items', revision: 1 })).toThrow('重复');
  });

  it('rejects stale, duplicate and revise-only review decisions', () => {
    const revised = revisedWithAllDecisions();
    const reviewable = revised.result.issues.find((issue) => issue.resolution === 'review')!;
    const base = { issueId: reviewable.id, issueRevision: 2, decision: 'reviewed' as const, reviewer: REVIEWER_SECRET, reason: LAWYER_SECRET, decidedAt: 20 };
    expect(() => reviewContractDisposition(revised, [{ ...base, fingerprint: '0'.repeat(64) }])).toThrow('fingerprint');
    expect(() => reviewContractDisposition(revised, [{ ...base, fingerprint: reviewable.fingerprint, issueRevision: 1 }])).toThrow('不匹配');
    const reviewed = reviewContractDisposition(revised, [{ ...base, fingerprint: reviewable.fingerprint }]);
    expect(() => reviewContractDisposition(reviewed, [{ ...base, fingerprint: reviewable.fingerprint }])).toThrow('不可变决定');
    const reviseOnly = revised.result.issues.find((issue) => issue.resolution === 'revise')!;
    expect(() => reviewContractDisposition(revised, [{ ...base, issueId: reviseOnly.id, fingerprint: reviseOnly.fingerprint }])).toThrow('必须修订');
  });
});
