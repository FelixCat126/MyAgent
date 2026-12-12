import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { newQuickJSWASMModule, type QuickJSContext, type QuickJSRuntime } from 'quickjs-emscripten';
import { legalIntakeDemoDocuments } from '../src/legalIntake/fixtures';
import { LEGAL_PRO_DEMO_DEADLINE, LEGAL_PRO_DEMO_LOSS } from '../src/legalPro/calculation';
import { CASE_RANKING_FIXTURES } from '../src/legalCaseLaw/testFixtures';
import type { CaseLawIndex } from '../src/legalCaseLaw/types';
import type { LegalIntakeResult } from '../src/legalIntake/types';
import { POST_DECISION_SECRETS, postDecisionInput } from './post-decision-fixtures';

let code = '';
const caseIndex: CaseLawIndex = { schemaVersion: 1, libraryVersion: 'quickjs-test-v1', updatedAt: 1, sources: [], cases: CASE_RANKING_FIXTURES };

beforeAll(async () => {
  code = await fs.readFile(fileURLToPath(new URL('../runtime/engine.js', import.meta.url)), 'utf8');
});

function unwrap(context: QuickJSContext, result: ReturnType<QuickJSContext['evalCode']>) {
  if (result.error) {
    const error = context.dump(result.error);
    result.error.dispose();
    throw new Error(typeof error === 'string' ? error : JSON.stringify(error));
  }
  return result.value;
}

async function invoke(input: Record<string, unknown>, checkpoint?: unknown): Promise<any> {
  const quickJS = await newQuickJSWASMModule();
  let runtime: QuickJSRuntime | undefined;
  let context: QuickJSContext | undefined;
  try {
    runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(64 * 1024 * 1024);
    context = runtime.newContext();
    const deadline = Date.now() + 30_000;
    runtime.setInterruptHandler(() => Date.now() > deadline);
    unwrap(context, context.evalCode(code, 'runtime/engine.js')).dispose();
    const inputJson = JSON.stringify(JSON.stringify(input));
    const checkpointJson = checkpoint === undefined ? 'undefined' : JSON.stringify(JSON.stringify(checkpoint));
    const expression = `JSON.stringify(globalThis.run(JSON.parse(${inputJson}), ${checkpointJson === 'undefined' ? 'undefined' : `JSON.parse(${checkpointJson})`}))`;
    const handle = unwrap(context, context.evalCode(expression, 'invoke.js'));
    const serialized = context.getString(handle);
    handle.dispose();
    return JSON.parse(serialized);
  } finally {
    context?.dispose();
    runtime?.dispose();
  }
}

async function sandboxGlobals(): Promise<unknown> {
  const quickJS = await newQuickJSWASMModule();
  const runtime = quickJS.newRuntime();
  const context = runtime.newContext();
  try {
    unwrap(context, context.evalCode(code, 'runtime/engine.js')).dispose();
    const handle = unwrap(context, context.evalCode('JSON.stringify([typeof process, typeof require, typeof fetch, typeof module, typeof Buffer])'));
    const value = JSON.parse(context.getString(handle));
    handle.dispose();
    return value;
  } finally {
    context.dispose();
    runtime.dispose();
  }
}

describe('built lawyer-cn QuickJS entry', () => {
  it('has no Node or network globals and performs exact loss/deadline calculations', async () => {
    expect(await sandboxGlobals()).toEqual(['undefined', 'undefined', 'undefined', 'undefined', 'undefined']);
    const loss = await invoke({ action: 'pro.calculate-loss', loss: LEGAL_PRO_DEMO_LOSS });
    expect(loss.output.result.total).toBe('18594.52');
    expect(loss.output.result.scenarios.map((item: any) => item.total)).toEqual(['21094.52', '18594.52', '8094.52']);
    const deadline = await invoke({ action: 'pro.deadline', deadline: LEGAL_PRO_DEMO_DEADLINE });
    expect(deadline.output.result).toMatchObject({ dueDate: '2026-04-21', confirmed: false });
  });

  it('synthesizes matter, pleading, case ranking and report/export data deterministically without fake files', async () => {
    const input = { action: 'intake.synthesize', documents: legalIntakeDemoDocuments(), matterName: '设备采购质量争议', caseIndex, searchedAt: 1, lineageId: 'quickjs-lineage', revision: 1 };
    const [first, second] = [await invoke(input), await invoke(input)];
    expect(first).toEqual(second);
    expect(first.output.result.matter.loss.total).toBe('5000.00');
    expect(first.output.result.pleading.claimedAmount).toBe('5000.00');
    expect(first.output.result.caseLaw.guidingCases.map((item: any) => item.case.id)).toContain('equipment-quality');
    expect(first.output.result.artifacts).toEqual([]);
    expect(first.output.artifactStatus).toBe('host-required');
    expect(first.output.artifactRequests.length).toBeGreaterThanOrEqual(7);
    expect(first.output.reports.caseLaw).toContain('类案检索与裁判规则核查报告');
    expect(first.output.result.sourceFingerprint).toMatch(/^[a-f0-9]{64}$/);
  });

  it('runs intake preflight without official verification or publication claims', async () => {
    const result = await invoke({ action: 'intake-preflight', documents: legalIntakeDemoDocuments(), matterName: '材料预检', searchedAt: 1, revision: 1 });
    expect(result.output.preflightOnly).toBe(true);
    expect(result.output.preflightNotice).toContain('尚未完成官方法条与类案核验');
    expect(result.output.result.caseLaw.libraryVersion).toBe('unavailable');
    expect(result.output.result.issues.length).toBeGreaterThan(0);
    expect(result.output.result.artifacts).toEqual([]);
    expect(result.output.result.deliveries ?? []).toEqual([]);
    expect(JSON.stringify(result.output)).not.toContain('"published":true');
  });

  it('creates immutable revisions, applies review decisions and rebuilds hearing data from the same source', async () => {
    const revised = await invoke({
      action: 'intake.revise', documents: legalIntakeDemoDocuments(), currentOverrides: [],
      overrides: [{ documentId: 'source-contract-1-contract01', fieldId: 'buyer-name', value: '修订后的买方有限公司', reason: '律师依据营业执照复核', createdAt: 123 }],
      caseIndex, searchedAt: 2, lineageId: 'quickjs-lineage', revision: 2, revisionOfTaskId: 'task-v1',
    });
    const result = revised.output.result as LegalIntakeResult;
    expect(result.revision).toBe(2);
    expect(result.matter.parties[0].name.value).toBe('修订后的买方有限公司');
    expect(result.overrides?.[0]).toMatchObject({ previousValue: '远山制造有限公司', createdAt: 123 });
    expect(revised.checkpoint.revisionOfTaskId).toBe('task-v1');
    expect(result.issues?.every((issue) => issue.revision === 2 && /^[a-f0-9]{64}$/.test(issue.fingerprint))).toBe(true);
    expect(result.reviewSummary?.readyForFinalDelivery).toBe(false);
    const reviewable = result.issues?.find((issue) => issue.resolution === 'review' && issue.status === 'pending');
    expect(reviewable).toBeDefined();

    const decision = {
      issueId: reviewable!.id,
      fingerprint: reviewable!.fingerprint,
      issueRevision: 2,
      decision: 'reviewed',
      reviewer: '承办律师甲',
      reason: '已人工核查当前版本来源',
      decidedAt: 456,
    };
    const reviewed = await invoke({ action: 'review.apply', itemIds: [reviewable!.id], decision: 'reviewed', reviewer: '承办律师甲', reason: '已人工核查当前版本来源', decidedAt: 456 }, revised.checkpoint);
    expect(reviewed.output.result.reviewDecisions[0]).toMatchObject({ itemId: reviewable!.id, reviewer: '承办律师甲', reason: '已人工核查当前版本来源', decidedAt: 456, revision: 2 });
    expect(reviewed.output.result.issues.find((issue: any) => issue.id === reviewable!.id).status).toBe('reviewed');
    expect(reviewed.output.result.sourceFingerprint).not.toBe(result.sourceFingerprint);

    const revisedAgain = await invoke({
      action: 'intake.revise', revision: 3, revisionOfTaskId: 'task-v2', createdAt: 789,
      overrides: [{ documentId: 'source-contract-1-contract01', fieldId: 'buyer-name', value: '第三版买方有限公司', reason: '再次依据新营业执照修订' }],
    }, reviewed.checkpoint);
    expect(revisedAgain.output.result.revision).toBe(3);
    expect(revisedAgain.output.result.caseLaw.libraryVersion).toBe('quickjs-test-v1');
    expect(revisedAgain.checkpoint.caseIndex.libraryVersion).toBe('quickjs-test-v1');
    expect(revisedAgain.output.result.reviewDecisions).toHaveLength(1);
    expect(revisedAgain.output.result.issues.find((issue: any) => issue.id === reviewable!.id)).toMatchObject({ revision: 3, status: 'pending' });
    expect(revisedAgain.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    await expect(invoke({ action: 'review.apply', decisions: [decision] }, revisedAgain.checkpoint)).rejects.toThrow(/revision|fingerprint/);
    await expect(invoke({ action: 'review.apply', decisions: [decision] }, reviewed.checkpoint)).rejects.toThrow(/不可变决定/);

    const fourth = await invoke({
      action: 'intake.revise', revision: 4, revisionOfTaskId: 'task-v3', createdAt: 790,
      overrides: [{ documentId: 'source-contract-1-contract01', fieldId: 'buyer-name', value: '第四版买方有限公司', reason: '连续修订回归' }],
    }, revisedAgain.checkpoint);
    expect(fourth.output.result.revision).toBe(4);
    expect(fourth.output.result.overrides).toHaveLength(3);
    expect(fourth.output.result.overrides.at(-1).previousValue).toBe('第三版买方有限公司');
    expect(fourth.checkpoint.currentOverrides).toHaveLength(3);
    expect(fourth.checkpoint.previousOverrides).toHaveLength(2);

    const hearing = await invoke({ action: 'hearing.build', result, expectedSourceFingerprint: result.sourceFingerprint });
    expect(hearing.output.plan.matterId).toBe(result.matter.id);
    expect(hearing.output.speeches.map((item: any) => item.side)).toEqual(['claimant', 'respondent']);
    expect(hearing.output.qa.filter((item: any) => item.severity === 'error')).toEqual([]);
    expect(hearing.output.artifactRequests).toHaveLength(5);
    expect(hearing.output.reports.strategy).toContain('来源附录');
  });

  it('separates explicitly marked drafts from final delivery readiness', async () => {
    const synthesized = await invoke({ action: 'intake.synthesize', documents: legalIntakeDemoDocuments(), matterName: '交付门禁测试', caseIndex, searchedAt: 1, lineageId: 'quickjs-lineage', revision: 1 });
    const source = synthesized.output.result as LegalIntakeResult;
    const planInput = {
      action: 'delivery.plan', artifacts: [], sourceTaskId: 'task-source', lineageId: 'quickjs-lineage',
      generationId: 'generation-delivery', createdAt: 123,
    };
    const draft = await invoke({ ...planInput, result: source, mode: 'draft' });
    expect(draft.output.manifest).toMatchObject({ mode: 'draft', testDraft: false, readyForFinalDelivery: false });
    expect(draft.output.manifest.warnings.join('\n')).toContain('工作草稿');
    await expect(invoke({ ...planInput, result: source, mode: 'final' })).rejects.toThrow('工作草稿');

    const finalized = JSON.parse(JSON.stringify(source)) as LegalIntakeResult;
    finalized.matter.contradictions = [];
    finalized.matter.missingItems = [];
    finalized.matter.sources = finalized.matter.sources.map((source) => ({ ...source, duplicateOf: undefined, ocrPages: [] }));
    finalized.matter.authorities = finalized.matter.authorities.map((authority) => ({
      ...authority, status: 'official-verified', contentHash: 'a'.repeat(64), checkedAt: 123, repealed: false,
    }));
    finalized.pleading.issues = [];
    finalized.rejectedSources = [];
    finalized.reviewDecisions = [];
    const finalPlan = await invoke({ ...planInput, result: finalized, mode: 'final' });
    expect(finalPlan.output.manifest).toMatchObject({ mode: 'final', testDraft: false, readyForFinalDelivery: true });
    expect(finalPlan.output.manifest.warnings.join('\n')).toContain('不表示已向法院');
    const preflight = await invoke({ action: 'delivery-preflight', result: finalized, mode: 'final' });
    expect(preflight.output.preflight).toMatchObject({ mode: 'final', readyForFinalDelivery: true, unverifiedAuthorityIds: [] });
    expect(preflight.output).not.toHaveProperty('manifest');
    const draftPreflight = await invoke({ action: 'delivery-preflight', result: source, mode: 'draft' });
    expect(draftPreflight.output.preflight).toMatchObject({ mode: 'draft', readyForFinalDelivery: false });
    await expect(invoke({ action: 'delivery-preflight', result: source, mode: 'final' })).rejects.toThrow('工作草稿');
  });

  it('preserves web material kinds and processes web and contract evidence in one intake', async () => {
    const contract = legalIntakeDemoDocuments().find((document) => document.kind === 'contract')!;
    const web = {
      ...contract,
      id: 'web-court-1',
      name: '法院举证指引网页',
      kind: 'web-evidence',
      path: '/frozen/web-court-1.txt',
      text: '最高人民法院关于民事诉讼证据的若干规定，网页摘录用于核对举证责任与提交期限。',
      extractionKind: 'web',
      sourceUrl: 'https://www.court.gov.cn/zixun-xiangqing-123.html',
      snapshotPaths: { text: '/frozen/web-court-1.txt' },
    };
    const classified = await invoke({ action: 'intake.classify-many', documents: [contract, web] });
    expect(classified.output.documents.map((document: any) => document.kind)).toEqual(['contract', 'web-evidence']);
    const synthesized = await invoke({ action: 'intake.synthesize', documents: classified.output.documents, caseIndex, searchedAt: 1 });
    expect(synthesized.output.result.matter.web).toHaveLength(1);
    expect(synthesized.output.result.matter.web[0]).toMatchObject({ sourceType: 'court', title: '法院举证指引网页' });
    expect(synthesized.output.result.matter.facts.some((fact: any) => fact.text.startsWith('网页摘录：'))).toBe(true);
    expect(synthesized.output.result.matter.contract.fields.length).toBeGreaterThan(0);
    expect(synthesized.output.result.matter.sources[1].kind).toBe('web-evidence');
  });

  it('runs post-decision reconciliation, current review and minimized final planning in built QuickJS', async () => {
    const first = await invoke({ action: 'post-decision.reconcile', postDecision: postDecisionInput(), lineageId: 'qjs-post-decision', revision: 1 });
    expect(first.output.result.summary).toMatchObject({ conserved: true, recoveryStatus: 'recovered', moneyObligationCount: 1, performedNonMoneyCount: 1 });
    expect(first.output.result.reviewSummary.readyForFinalDelivery).toBe(false);
    for (const secret of POST_DECISION_SECRETS) expect(JSON.stringify(first.output)).not.toContain(secret);
    const reviewed = await invoke({
      action: 'post-decision.review', expectedSourceFingerprint: first.output.result.sourceFingerprint,
      decisions: first.output.result.issues.filter((issue: any) => issue.status === 'pending').map((issue: any) => ({
        issueId: issue.id, fingerprint: issue.fingerprint, issueRevision: issue.revision,
        decision: 'reviewed', reviewer: 'QJS-LAWYER-SECRET', reason: 'QJS-REVIEW-REASON-SECRET', decidedAt: 10,
      })),
    }, first.checkpoint);
    expect(reviewed.output.result.reviewSummary.readyForFinalDelivery).toBe(true);
    const delivered = await invoke({
      action: 'post-decision.delivery', mode: 'final', generationId: 'qjs-post-decision-final', expectedSourceFingerprint: reviewed.output.result.sourceFingerprint,
    }, reviewed.checkpoint);
    expect(delivered.output.delivery).toMatchObject({ mode: 'final', readyForFinalDelivery: true, published: false, externalSubmission: false });
    expect(JSON.stringify(delivered.output)).not.toContain('QJS-LAWYER-SECRET');
    expect(JSON.stringify(delivered.output)).not.toContain('QJS-REVIEW-REASON-SECRET');
  });

  it('persists explicit loss claims and loss-only revisions in the built QuickJS runtime', async () => {
    const lossClaim = {
      scenarioId: 'conservative', reason: 'QuickJS 当前清单复核',
      input: { currency: 'CNY', items: [{ id: 'non-repair', label: '非维修损失', kind: 'principal', amount: '1000', evidenceIds: ['source-contract-1-contract01'], explanation: '用户主张暂计', conservativeFactor: '0.5' }] },
    };
    const first = await invoke({ action: 'intake.synthesize', documents: legalIntakeDemoDocuments(), lossClaim, revision: 1, lineageId: 'qjs-loss' });
    expect(first.output.result.matter.lossClaim).toEqual(lossClaim);
    expect(first.output.result.matter.loss.total).toBe('1000.00');
    expect(first.output.result.pleading.claimedAmount).toBe('500.00');
    expect(first.output.artifactRequests.find((request: any) => request.id === 'calculation-xlsx').content).toContain('暂计 500.00 CNY');
    expect(first.checkpoint.lossClaim).toEqual(lossClaim);
    expect(first.checkpoint.loss.total).toBe('1000.00');

    const replacement = { ...lossClaim, reason: 'loss-only 完整替换', input: { currency: 'CNY', items: [{ id: 'replacement', label: '替换项', kind: 'lost-profit', amount: '800', evidenceIds: ['source-contract-1-contract01'], explanation: '完整替换', conservativeFactor: '0.25' }] } };
    const revised = await invoke({ action: 'intake.revise', revision: 2, lossClaim: replacement }, first.checkpoint);
    expect(revised.output.result.matter.lossClaim).toEqual(replacement);
    expect(revised.output.result.pleading.claimedAmount).toBe('200.00');
    await expect(invoke({ action: 'intake.revise', revision: 3 }, revised.checkpoint)).rejects.toThrow('完全空修订');

    const hearing = await invoke({ action: 'hearing.build', result: revised.output.result, expectedSourceFingerprint: revised.output.result.sourceFingerprint });
    expect(hearing.output.plan.amounts).toMatchObject({ selectedScenarioId: 'conservative', selectedTotal: '200.00' });
    const delivery = await invoke({ action: 'delivery.plan', result: revised.output.result, mode: 'draft', artifacts: [], sourceTaskId: 'qjs-loss-source', lineageId: 'qjs-loss', generationId: 'qjs-loss-draft' });
    expect(delivery.output.manifest).toMatchObject({ lossScenarioId: 'conservative', claimedAmount: '200.00' });

    const unknown = revised.output.result;
    unknown.matter.lossClaim.input.items[0].evidenceIds = ['unknown-evidence'];
    await expect(invoke({ action: 'delivery-preflight', result: unknown, mode: 'final' })).rejects.toThrow('未知 evidenceIds');
  });

  it('runs all current role-pack eval cases and reports unavailable case data honestly', async () => {
    const evaluation = await invoke({ action: 'role.eval', testedAt: 1 });
    expect(evaluation.output).toMatchObject({ rolePackId: 'lawyer-cn', version: '2.0.0', passed: true, total: 8, passedCount: 8, testedAt: 1 });
    const unavailable = await invoke({ action: 'intake.synthesize', documents: legalIntakeDemoDocuments(), searchedAt: 1 });
    expect(unavailable.output.result.caseLaw.libraryVersion).toBe('unavailable');
    expect(unavailable.output.result.caseLaw.warnings.join('\n')).toContain('未提供已验证案例索引');
    expect(unavailable.output.result.caseLaw.guidingCases).toEqual([]);
  });
});
