import type { DraftInput } from './legalPro/types';
import type { LegalReviewDecision, LegalReviewDecisionInput } from './legalIntake/types';
import {
  applyLegalPostDecisionRevisionChanges,
  assertLegalPostDecisionSensitiveAuthorization,
  calculateLegalPostDecision,
  legalPostDecisionMarkdown,
  legalPostDecisionPublicArtifact,
} from './legalPostDecision';
import type {
  LegalPostDecisionComputation,
  LegalPostDecisionInput,
  LegalPostDecisionRevisionChange,
  LegalPostDecisionRevisionRecord,
  LegalPostDecisionResult,
  LegalPostDecisionSensitiveAuthorization,
} from './legalPostDecision';
import { exactPublicationArtifacts } from './publication';
import { stableStringify } from './shared/stable';
import type { PackEngineOutput } from './types';

export const HOST_REQUIRED = 'host-required' as const;
export type EngineRecord = Record<string, any>;

export interface ExportRequest {
  id: string;
  name: string;
  format: 'docx' | 'xlsx' | 'pdf' | 'json';
  renderer: 'official-docx-template' | 'markdown-docx' | 'markdown-table-xlsx' | 'markdown-pdf' | 'json-file';
  status: typeof HOST_REQUIRED;
  content?: string;
  templateResourcePath?: string;
  templateData?: Record<string, string>;
  draftInput?: DraftInput;
  payload?: unknown;
}

export function required<T>(value: T | undefined | null, label: string): T {
  if (value === undefined || value === null) throw new Error(`缺少必需输入：${label}`);
  return value;
}

function currentPostDecision(input: EngineRecord, rawCheckpoint?: EngineRecord): LegalPostDecisionComputation {
  const detail = rawCheckpoint?.postDecisionDetail as LegalPostDecisionComputation['detail'] | undefined;
  const currentResult = (input.result ?? rawCheckpoint?.result) as LegalPostDecisionResult | undefined;
  if (currentResult && currentResult.kind !== 'legal-post-decision') throw new Error('当前来源不是判后义务与履行回收结果');
  const domain = required(input.postDecision ?? rawCheckpoint?.postDecision ?? detail?.input, 'postDecision') as LegalPostDecisionInput;
  const revision = Number.isSafeInteger(currentResult?.revision) && Number(currentResult?.revision) > 0
    ? Number(currentResult?.revision)
    : Number.isSafeInteger(rawCheckpoint?.revision) && Number(rawCheckpoint?.revision) > 0
      ? Number(rawCheckpoint?.revision)
      : Number.isSafeInteger(input.revision) && Number(input.revision) > 0 ? Number(input.revision) : 1;
  const lineageId = input.lineageId ?? currentResult?.lineageId ?? rawCheckpoint?.lineageId ?? detail?.lineageId;
  const reviewDecisions = (input.reviewDecisions ?? rawCheckpoint?.reviewDecisions ?? currentResult?.reviewDecisions ?? []) as LegalReviewDecision[];
  const revisionHistory = (rawCheckpoint?.postDecisionRevisionHistory ?? detail?.revisionHistory ?? []) as LegalPostDecisionRevisionRecord[];
  return calculateLegalPostDecision(domain, { revision, lineageId, reviewDecisions, revisionHistory });
}

function postDecisionCheckpoint(computation: LegalPostDecisionComputation, base?: EngineRecord): EngineRecord {
  return {
    schemaVersion: 1,
    deliveryPreparations: base?.deliveryPreparations ?? [],
    sensitiveDeliveryPreparations: base?.sensitiveDeliveryPreparations ?? [],
    publications: base?.publications ?? [],
    postDecision: computation.detail.input,
    postDecisionDetail: computation.detail,
    result: computation.result,
    lineageId: computation.result.lineageId,
    revision: computation.result.revision,
    reviewDecisions: computation.result.reviewDecisions,
    postDecisionRevisionHistory: computation.detail.revisionHistory,
    sourceFingerprint: computation.result.sourceFingerprint,
  };
}

function postDecisionOrdinaryArtifacts(result: LegalPostDecisionResult): ExportRequest[] {
  const markdown = legalPostDecisionMarkdown(result);
  const publicPayload = legalPostDecisionPublicArtifact(result);
  return [
    { id: 'post-decision-summary-docx', name: '判后义务与履行回收工作底稿.docx', format: 'docx', renderer: 'markdown-docx', status: HOST_REQUIRED, content: markdown },
    { id: 'post-decision-summary-json', name: '判后义务与履行回收聚合.json', format: 'json', renderer: 'json-file', status: HOST_REQUIRED, content: JSON.stringify(publicPayload, null, 2), payload: publicPayload },
  ];
}

function postDecisionGeneration(input: EngineRecord, current: LegalPostDecisionComputation, rawCheckpoint?: EngineRecord): string {
  const generationId = input.delivery?.generationId ?? input.generationId;
  if (typeof generationId !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(generationId)) throw new Error('判后交付必须提供文件安全的 generationId');
  const preparations = [...(rawCheckpoint?.deliveryPreparations ?? []), ...(rawCheckpoint?.sensitiveDeliveryPreparations ?? [])];
  const publications = rawCheckpoint?.publications ?? [];
  if ([...preparations, ...publications].some((item) => item?.generationId === generationId)) throw new Error('判后 generationId 已使用，必须创建新 generation');
  if (current.result.revision < 1) throw new Error('判后交付 revision 无效');
  return generationId;
}

function postDecisionRuleBasis() {
  return {
    kind: 'rule-free-deterministic' as const,
    reason: '判后台账仅对人工确认主文、明确期限规则、回执分配和当事人决定执行确定性守恒；不自动作法律救济或权利处分结论。',
  };
}

function postDecisionWorkbook(result: LegalPostDecisionResult) {
  return {
    name: '判后义务与履行回收聚合.xlsx',
    sheets: [
      {
        name: '币种守恒', columns: ['币种', '确认应付', '已履行分配', '未履行', '有证据其他处置', '义务超额', '回执未分配', '回执超额', '部分未知'],
        rows: result.summary.currencyTotals.map((row) => [
          row.currency, row.confirmedPayable ?? '', row.allocatedPerformance ?? '', row.unperformed ?? '', row.evidencedOtherDisposition ?? '',
          row.overAllocatedAmount, row.receiptUnallocatedAmount, row.receiptOverAllocatedAmount, String(row.partial),
        ]), stringAmountColumns: [1, 2, 3, 4, 5, 6, 7],
      },
      {
        name: '匿名问题聚合', columns: ['代码', '状态', '数量'],
        rows: [...result.issues.reduce((counts, issue) => {
          const key = `${issue.code}|${issue.status}`;
          counts.set(key, (counts.get(key) ?? 0) + 1);
          return counts;
        }, new Map<string, number>()).entries()].sort().map(([key, count]) => [...key.split('|'), String(count)]),
        stringAmountColumns: [],
      },
      {
        name: '边界', columns: ['项目', '值'],
        rows: [
          ['当前revision', String(result.revision)], ['守恒', String(result.summary.conserved)], ['回收状态', result.summary.recoveryStatus],
          ['自动上诉', 'false'], ['自动执行申请', 'false'], ['外部提交', 'false'], ['律师代当事人处分权利', 'false'],
        ], stringAmountColumns: [],
      },
    ],
  };
}

function postDecisionDeliveryPlan(input: EngineRecord, current: LegalPostDecisionComputation, rawCheckpoint?: EngineRecord): EngineRecord {
  const generationId = postDecisionGeneration(input, current, rawCheckpoint);
  const mode = input.mode === 'final' ? 'final' : 'draft';
  const readyForFinalDelivery = current.result.reviewSummary.readyForFinalDelivery && current.result.summary.conserved;
  const ruleBasis = postDecisionRuleBasis();
  const classification = { mode, testDraft: false, readyForFinalDelivery, ruleBasis };
  const publicPayload = legalPostDecisionPublicArtifact(current.result);
  const markdown = legalPostDecisionMarkdown(current.result);
  return {
    generationId, mode, testDraft: false, readyForFinalDelivery, published: false, externalSubmission: false,
    revision: current.result.revision, scope: 'ordinary', ruleBasis, classification,
    document: { name: '判后义务与履行回收工作底稿.docx', format: 'docx', content: { format: 'markdown', text: markdown } },
    pdf: { name: '判后义务与履行回收工作底稿.pdf', format: 'pdf', content: { format: 'markdown', text: markdown } },
    workbook: postDecisionWorkbook(current.result),
    archive: {
      name: `判后义务与履行回收-${generationId}.zip`,
      entries: [
        { kind: 'artifact-step', stepId: 'render-document', path: 'artifact', name: '判后义务与履行回收工作底稿.docx' },
        { kind: 'artifact-step', stepId: 'render-pdf', path: 'artifact', name: '判后义务与履行回收工作底稿.pdf' },
        { kind: 'artifact-step', stepId: 'render-workbook', path: 'artifact', name: '判后义务与履行回收聚合.xlsx' },
        { kind: 'inline-json', name: 'post-decision.json', content: publicPayload },
      ],
      manifest: {
        name: 'manifest.json',
        content: {
          schemaVersion: 1, generationId, revision: current.result.revision, lineageId: current.result.lineageId,
          ...classification, classification, scope: 'ordinary', resultFingerprint: current.result.sourceFingerprint,
          reviewSummary: current.result.reviewSummary, issues: current.result.issues,
          externalSubmission: false, appealFiled: false, enforcementApplicationSubmitted: false,
        },
      },
    },
  };
}

function postDecisionSensitiveArchive(input: EngineRecord, current: LegalPostDecisionComputation, rawCheckpoint: EngineRecord | undefined, payload: unknown): EngineRecord {
  const generationId = postDecisionGeneration(input, current, rawCheckpoint);
  const ruleBasis = postDecisionRuleBasis();
  const classification = { mode: 'draft' as const, testDraft: false, readyForFinalDelivery: false, ruleBasis };
  return {
    generationId, revision: current.result.revision, scope: 'sensitive-detail', ...classification, classification,
    archive: {
      name: `判后履行敏感明细-单独授权-${generationId}.zip`,
      entries: [{ kind: 'inline-json', name: 'post-decision-sensitive.json', content: payload }],
      manifest: {
        name: 'manifest.json',
        content: {
          schemaVersion: 1, generationId, revision: current.result.revision, lineageId: current.result.lineageId,
          ...classification, classification, scope: 'sensitive-detail', resultFingerprint: current.result.sourceFingerprint,
          disclosure: 'separately-authorized-current-revision-only', externalSubmission: false,
        },
      },
    },
  };
}

export function postDecisionRun(input: EngineRecord): PackEngineOutput {
  const computation = calculateLegalPostDecision(required(input.postDecision, 'postDecision') as LegalPostDecisionInput, {
    revision: Number.isSafeInteger(input.revision) && Number(input.revision) > 0 ? Number(input.revision) : 1,
    lineageId: input.lineageId,
    reviewDecisions: [],
    revisionHistory: [],
  });
  const { result } = computation;
  return {
    output: {
      result: legalPostDecisionPublicArtifact(result),
      reviewEntries: result.issues.filter((issue) => issue.status === 'pending'),
      reports: { summary: legalPostDecisionMarkdown(result) },
      artifactRequests: postDecisionOrdinaryArtifacts(result),
      artifactStatus: HOST_REQUIRED,
      notice: '仅请求宿主生成普通聚合工作底稿；未生成真实文件、未自动上诉或申请执行，也未对外发送。',
      externalSubmission: false,
      appealFiled: false,
      enforcementApplicationSubmitted: false,
    },
    checkpoint: postDecisionCheckpoint(computation),
    warnings: ['判后普通成果不包含主文、当事人、案号、来源定位或回执唯一引用；敏感明细须另行授权。'],
  };
}

export function applyPostDecisionReview(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const current = currentPostDecision(input, rawCheckpoint);
  if (input.expectedSourceFingerprint !== undefined && input.expectedSourceFingerprint !== current.result.sourceFingerprint) {
    throw new Error('判后来源已变化，请基于最新 revision 重新复核');
  }
  const byId = new Map(current.result.issues.map((issue) => [issue.id, issue]));
  let decisions: LegalReviewDecisionInput[];
  if (Array.isArray(input.decisions)) decisions = input.decisions as LegalReviewDecisionInput[];
  else {
    const itemIds = [...new Set((required(input.itemIds, 'itemIds') as unknown[])
      .filter((id): id is string => typeof id === 'string' && Boolean(id.trim())).map((id) => id.trim()))];
    decisions = itemIds.map((itemId) => {
      const issue = byId.get(itemId);
      if (!issue) throw new Error(`复核事项在当前判后 revision 中不存在：${itemId}`);
      return {
        issueId: itemId, fingerprint: issue.fingerprint, issueRevision: current.result.revision,
        decision: input.decision, reviewer: input.reviewer, reason: input.reason, decidedAt: input.decidedAt,
      } as LegalReviewDecisionInput;
    });
  }
  if (!decisions.length || decisions.length > 200) throw new Error('判后复核事项、决定或理由无效');
  const alreadyDecided = new Set(current.result.reviewDecisions.filter((item) => item.revision === current.result.revision).map((item) => item.itemId));
  const inputIds = new Set<string>();
  for (const decision of decisions) {
    const issue = byId.get(decision.issueId);
    const reviewer = typeof decision.reviewer === 'string' ? decision.reviewer.trim() : '';
    const reason = typeof decision.reason === 'string' ? decision.reason.trim() : '';
    if (!issue || issue.revision !== current.result.revision || decision.issueRevision !== current.result.revision
      || decision.fingerprint !== issue.fingerprint) throw new Error(`判后复核决定与当前 revision 或 fingerprint 不匹配：${String(decision.issueId)}`);
    if (issue.resolution !== 'review') throw new Error(`该判后事项必须修订或由当事人决定，不能通过律师复核消除：${issue.id}`);
    if (!['reviewed', 'rejected'].includes(decision.decision) || !reviewer || reviewer.length > 200 || !reason || reason.length > 500
      || !Number.isSafeInteger(decision.decidedAt) || decision.decidedAt < 0) throw new Error('判后复核事项、决定、复核人、理由或时间无效');
    if (inputIds.has(issue.id) || alreadyDecided.has(issue.id)) throw new Error(`判后复核事项已有当前 revision 的不可变决定：${issue.id}`);
    inputIds.add(issue.id);
  }
  const added: LegalReviewDecision[] = decisions.map((decision) => ({
    itemId: decision.issueId, fingerprint: decision.fingerprint, decision: decision.decision,
    reviewer: decision.reviewer.trim(), reason: decision.reason.trim(), decidedAt: decision.decidedAt,
    revision: current.result.revision,
  }));
  const next = calculateLegalPostDecision(current.detail.input, {
    revision: current.result.revision,
    lineageId: current.result.lineageId,
    reviewDecisions: [...current.result.reviewDecisions, ...added],
    revisionHistory: current.detail.revisionHistory,
  });
  return {
    output: {
      result: legalPostDecisionPublicArtifact(next.result),
      reviewEntries: next.result.issues.filter((issue) => issue.status === 'pending'),
      decidedItemIds: added.map((item) => item.itemId),
      externalSubmission: false,
    },
    checkpoint: postDecisionCheckpoint(next, rawCheckpoint),
  };
}

export function revisePostDecision(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const current = currentPostDecision({}, rawCheckpoint);
  if (input.expectedSourceFingerprint !== undefined && input.expectedSourceFingerprint !== current.result.sourceFingerprint) {
    throw new Error('判后来源已变化，请基于最新 revision 创建修订');
  }
  const revision = Number.isSafeInteger(input.revision) && Number(input.revision) > 0 ? Number(input.revision) : current.result.revision + 1;
  if (revision !== current.result.revision + 1) throw new Error(`判后修订 revision 必须严格递增为 ${current.result.revision + 1}`);
  const changes = required(input.changes, 'changes') as LegalPostDecisionRevisionChange[];
  const changed = applyLegalPostDecisionRevisionChanges(current.detail.input, changes);
  const revisionRecord: LegalPostDecisionRevisionRecord = {
    revision,
    previousSourceFingerprint: current.result.sourceFingerprint,
    changes: changed.applied,
  };
  const next = calculateLegalPostDecision(changed.input, {
    revision,
    lineageId: current.result.lineageId,
    reviewDecisions: current.result.reviewDecisions,
    revisionHistory: [...current.detail.revisionHistory, revisionRecord],
  });
  const checkpoint = { ...postDecisionCheckpoint(next, rawCheckpoint), revisionOfTaskId: input.revisionOfTaskId };
  return {
    output: {
      result: legalPostDecisionPublicArtifact(next.result),
      reviewEntries: next.result.issues.filter((issue) => issue.status === 'pending'),
      reports: { summary: legalPostDecisionMarkdown(next.result) },
      artifactRequests: postDecisionOrdinaryArtifacts(next.result),
      artifactStatus: HOST_REQUIRED,
      invalidatedReviewCount: current.result.reviewDecisions.filter((decision) => decision.revision === current.result.revision).length,
      externalSubmission: false,
    },
    checkpoint,
    warnings: [`已从判后 v${current.result.revision} 创建 v${revision}；旧复核不批准当前 revision。`, '修订保留原值、理由、修订人、时间和前序来源指纹。'],
  };
}

export function postDecisionDelivery(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const current = currentPostDecision(input, rawCheckpoint);
  if (input.expectedSourceFingerprint !== undefined && input.expectedSourceFingerprint !== current.result.sourceFingerprint) {
    throw new Error('判后来源已变化，请基于最新 revision 重新生成交付工作稿');
  }
  if (input.mode !== undefined && input.mode !== 'draft' && input.mode !== 'final') throw new Error('判后交付 mode 必须是 draft 或 final');
  const mode = input.mode === 'final' ? 'final' : 'draft';
  const readyForFinalDelivery = current.result.reviewSummary.readyForFinalDelivery && current.result.summary.conserved;
  if (mode === 'final' && !readyForFinalDelivery) {
    throw new Error('判后正式交付需要当前 revision 主文、分配和期限复核完成且金额守恒；请修订问题或改用工作草稿');
  }
  const delivery = postDecisionDeliveryPlan(input, current, rawCheckpoint);
  const checkpoint = postDecisionCheckpoint(current, rawCheckpoint);
  checkpoint.deliveryPreparations = [...checkpoint.deliveryPreparations, delivery];
  return {
    output: {
      result: legalPostDecisionPublicArtifact(current.result),
      delivery,
      reports: { summary: legalPostDecisionMarkdown(current.result) },
      artifactRequests: postDecisionOrdinaryArtifacts(current.result),
      artifactStatus: HOST_REQUIRED,
      notice: '仅为普通判后工作成果的本地交付计划，不是法院/执行申请、发布回执或外发记录。',
      externalSubmission: false,
    },
    checkpoint,
  };
}

export function postDecisionSensitiveDetail(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const current = currentPostDecision(input, rawCheckpoint);
  if (input.expectedSourceFingerprint !== undefined && input.expectedSourceFingerprint !== current.result.sourceFingerprint) {
    throw new Error('判后来源已变化，请重新取得当前敏感明细授权');
  }
  const authorization = input.sensitiveDetailAuthorization as LegalPostDecisionSensitiveAuthorization | undefined;
  assertLegalPostDecisionSensitiveAuthorization(current.result, authorization);
  const payload = { result: legalPostDecisionPublicArtifact(current.result), detail: current.detail };
  const delivery = postDecisionSensitiveArchive(input, current, rawCheckpoint, payload);
  const checkpoint = postDecisionCheckpoint(current, rawCheckpoint);
  checkpoint.sensitiveDeliveryPreparations = [...checkpoint.sensitiveDeliveryPreparations, delivery];
  return {
    output: {
      result: legalPostDecisionPublicArtifact(current.result),
      sensitiveDetail: current.detail,
      delivery,
      disclosure: 'separately-authorized-current-revision-only',
      artifactRequests: [{ id: 'post-decision-sensitive-json', name: '判后履行敏感明细-单独授权.json', format: 'json', renderer: 'json-file', status: HOST_REQUIRED, content: JSON.stringify(payload, null, 2), payload } satisfies ExportRequest],
      artifactStatus: HOST_REQUIRED,
      notice: '敏感明细仅因本次独立授权输出；不表示上诉、执行申请或外发已完成。',
      externalSubmission: false,
    },
    checkpoint,
  };
}

export function recordPostDecisionPublication(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const current = currentPostDecision({}, rawCheckpoint);
  if (!input || input.published !== true || input.externalSubmission !== false || typeof input.generationId !== 'string') {
    throw new Error('判后历史成果需要真实、未外发的宿主发布回执');
  }
  const plans = [...(rawCheckpoint?.deliveryPreparations ?? []), ...(rawCheckpoint?.sensitiveDeliveryPreparations ?? [])];
  const plan = plans.find((candidate) => candidate?.generationId === input.generationId);
  if (!plan || plan.revision !== undefined && plan.revision !== current.result.revision) throw new Error('判后发布回执没有当前交付计划');
  if (input.mode !== plan.mode || input.testDraft !== plan.testDraft || input.readyForFinalDelivery !== plan.readyForFinalDelivery
    || stableStringify(input.ruleBasis) !== stableStringify(plan.ruleBasis)
    || stableStringify(input.classification) !== stableStringify(plan.classification)) {
    throw new Error('判后发布回执的分类、规则依据或交付门禁与当前计划不一致');
  }
  const artifacts = exactPublicationArtifacts(input.artifacts, plan, '判后');
  if ((rawCheckpoint?.publications ?? []).some((item: EngineRecord) => item.generationId === input.generationId)) {
    throw new Error('判后 generation 已存在于历史成果');
  }
  const publication = {
    published: true as const, generationId: input.generationId, lineageId: current.result.lineageId,
    revision: current.result.revision, mode: plan.mode, testDraft: plan.testDraft,
    readyForFinalDelivery: plan.readyForFinalDelivery, scope: plan.scope,
    artifacts, externalSubmission: false as const,
  };
  const publications = [...(rawCheckpoint?.publications ?? []), publication];
  const checkpoint = { ...postDecisionCheckpoint(current, rawCheckpoint), publications };
  return {
    output: {
      result: legalPostDecisionPublicArtifact(current.result), publication, publications,
      externalSubmission: false, appealFiled: false, enforcementApplicationSubmitted: false,
    },
    checkpoint,
  };
}
