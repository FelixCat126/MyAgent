import { processContract } from './legalIntake/processors/contract';
import { documentNeedsOcrReview } from './legalIntake/overrides';
import type {
  LegalReviewDecision,
  LegalReviewDecisionInput,
  LegalReviewIssue,
  LegalReviewSummary,
  LegalSourceDocument,
  SourcedField,
} from './legalIntake/types';
import { assessContractPlaybook } from './legalPro/research';
import type { PlaybookAssessment, PlaybookAssessmentItem } from './legalPro/types';
import type { SemanticDiffResult } from './semanticDiff/types';
import { sha256Hex } from './shared/sha256';
import { stableStringify } from './shared/stable';

export const CONTRACT_DISPOSITION_OPERATIONS = ['accept', 'amend', 'remove', 'supplement', 'defer'] as const;
export type ContractDispositionOperation = typeof CONTRACT_DISPOSITION_OPERATIONS[number];

export interface ContractDispositionDecision {
  itemId: string;
  operation: ContractDispositionOperation;
  amendedText: string | null;
  reason: string;
  changedBy: string;
  changedAt: number;
}

export interface ContractDispositionInput {
  schemaVersion: 1;
  document: LegalSourceDocument;
  diff: SemanticDiffResult;
  playbookId: string;
  dispositions: ContractDispositionDecision[];
}

export interface ContractDispositionItem {
  itemId: string;
  documentId: string;
  documentSha256: string;
  category: string;
  label: string;
  locator: string;
  excerpt: string;
  originalText: string;
  sourceRefs: SourcedField['sourceRefs'];
  playbook: PlaybookAssessmentItem[];
  decision: ContractDispositionDecision | null;
  itemFingerprint: string;
}

export interface ContractDispositionChange {
  itemId: string;
  operation: ContractDispositionOperation;
  amendedText?: string | null;
  reason?: string;
  changedBy: string;
  changedAt: number;
}

export interface ContractDispositionAppliedChange extends ContractDispositionChange {
  amendedText: string | null;
  reason: string;
  previousValue: ContractDispositionDecision | null;
}

export interface ContractDispositionRevisionRecord {
  revision: number;
  previousSourceFingerprint: string;
  changes: ContractDispositionAppliedChange[];
}

interface ContractDispositionIssueSeed {
  key: string;
  code: string;
  title: string;
  detail: string;
  resolution: 'review' | 'revise';
}

export interface ContractDispositionSummary {
  total: number;
  pending: number;
  accept: number;
  amend: number;
  remove: number;
  supplement: number;
  defer: number;
  decided: number;
  sourceComplete: boolean;
  coverage: 'current-structured-clauses-only';
  externalSubmission: false;
}

export interface ContractDispositionResult {
  schemaVersion: 1;
  kind: 'contract-disposition';
  lineageId: string;
  revision: number;
  status: 'needs-disposition' | 'needs-revision' | 'pending-review' | 'reconciled';
  sourceFingerprint: string;
  resultFingerprint: string;
  coverage: 'current-structured-clauses-only';
  sourceComplete: boolean;
  summary: ContractDispositionSummary;
  issues: LegalReviewIssue[];
  reviewSummary: LegalReviewSummary;
  reviewDecisions: LegalReviewDecision[];
  revisionCount: number;
  documentStatus: 'working-draft';
  externalSubmission: false;
  disclaimer: string;
}

export interface ContractDispositionDetail {
  classification: 'local-contract-disposition-workbench';
  input: ContractDispositionInput;
  lineageId: string;
  revision: number;
  document: {
    id: string;
    name: string;
    sha256: string;
  };
  assessment: PlaybookAssessment;
  items: ContractDispositionItem[];
  issueSeeds: ContractDispositionIssueSeed[];
  revisionHistory: ContractDispositionRevisionRecord[];
  externalSubmission: false;
}

export interface ContractDispositionComputation {
  result: ContractDispositionResult;
  detail: ContractDispositionDetail;
}

export interface ContractDispositionBuildOptions {
  revision?: number;
  lineageId: string;
  reviewDecisions?: readonly LegalReviewDecision[];
  revisionHistory?: readonly ContractDispositionRevisionRecord[];
}

const DISCLAIMER = '仅为当前结构化条款的律师逐项处置工作底稿，不是全文完整审查、自动生效的修订合同或最终法律意见；不自动签署、上传、提交或外发。';
const OPERATIONS = new Set<string>(CONTRACT_DISPOSITION_OPERATIONS);

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim());
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function normalizeExcerpt(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function validateInput(input: ContractDispositionInput): void {
  if (!input || typeof input !== 'object' || Array.isArray(input) || input.schemaVersion !== 1) {
    throw new Error('合同处置输入 schemaVersion 必须为 1');
  }
  const document = input.document;
  if (!document || !nonempty(document.id) || !nonempty(document.name) || !nonempty(document.path)
    || !/^[a-f0-9]{64}$/.test(document.sha256) || !nonempty(document.text)
    || !Number.isSafeInteger(document.size) || document.size < 0 || !Array.isArray(document.warnings)) {
    throw new Error('合同处置需要宿主冻结且带 documentId、SHA-256、正文和大小的合同来源');
  }
  if (!input.diff || !Array.isArray(input.diff.changes) || typeof input.diff.incomplete !== 'boolean'
    || !nonempty(input.diff.leftPath) || !nonempty(input.diff.rightPath)
    || ![input.diff.leftPath, input.diff.rightPath].includes(document.path)) {
    throw new Error('合同语义差异必须包含当前原合同路径和明确的 incomplete 边界');
  }
  if (!nonempty(input.playbookId) || !Array.isArray(input.dispositions)) throw new Error('合同处置需要 playbookId 和处置数组');
}

function sourceComplete(input: ContractDispositionInput): boolean {
  return !input.document.truncated && !input.diff.incomplete && !documentNeedsOcrReview(input.document);
}

function itemId(document: LegalSourceDocument, clause: SourcedField, locator: string, excerpt: string): string {
  return `cdi-${sha256Hex(stableStringify({
    schema: 'contract-disposition-item-v1',
    documentSha256: document.sha256,
    category: clause.id,
    locator,
    excerpt: normalizeExcerpt(excerpt),
  })).slice(0, 32)}`;
}

function clauseParts(clause: SourcedField): { locator: string; excerpt: string } {
  const refs = clause.sourceRefs ?? [];
  if (refs.length !== 1 || !nonempty(refs[0]?.locator) || !nonempty(refs[0]?.excerpt)) {
    throw new Error(`合同条款 ${clause.id} 必须具有唯一、可定位的来源摘录`);
  }
  return { locator: refs[0].locator, excerpt: refs[0].excerpt };
}

function matchingPlaybook(assessment: PlaybookAssessment, clause: SourcedField): PlaybookAssessmentItem[] {
  const text = `${clause.id} ${clause.label} ${clause.value}`.toLowerCase();
  return assessment.items.filter((item) => item.keywords.some((keyword) => text.includes(keyword.toLowerCase())));
}

function currentItems(input: ContractDispositionInput, assessment: PlaybookAssessment): ContractDispositionItem[] {
  const extraction = processContract(input.document);
  const byId = new Map<string, ContractDispositionDecision>();
  for (const decision of input.dispositions) {
    if (!decision || !nonempty(decision.itemId)) throw new Error('合同处置决定缺少 itemId');
    if (byId.has(decision.itemId)) throw new Error(`合同处置 itemId 重复：${decision.itemId}`);
    byId.set(decision.itemId, clone(decision));
  }
  const items = extraction.clauses.map((clause) => {
    const { locator, excerpt } = clauseParts(clause);
    if (clause.sourceRefs.some((ref) => ref.documentId !== input.document.id)) {
      throw new Error(`合同条款 ${clause.id} 的来源不属于当前冻结合同`);
    }
    const id = itemId(input.document, clause, locator, excerpt);
    const base = {
      itemId: id,
      documentId: input.document.id,
      documentSha256: input.document.sha256,
      category: clause.id,
      label: clause.label,
      locator,
      excerpt,
      originalText: clause.value,
      sourceRefs: clone(clause.sourceRefs),
      playbook: clone(matchingPlaybook(assessment, clause)),
    };
    const decision = byId.get(id);
    if (decision) byId.delete(id);
    return {
      ...base,
      decision: decision ? clone(decision) : null,
      itemFingerprint: sha256Hex(stableStringify({ schema: 'contract-disposition-item-state-v1', ...base, decision: decision ?? null })),
    };
  }).sort((left, right) => compareText(left.itemId, right.itemId));
  if (byId.size) throw new Error(`合同处置包含未知或已失效 itemId：${[...byId.keys()].sort().join(', ')}`);
  const unique = new Set(items.map((item) => item.itemId));
  if (unique.size !== items.length) throw new Error('当前结构化条款产生了重复 itemId，请检查来源定位');
  return items;
}

function materializeIssues(
  seeds: readonly ContractDispositionIssueSeed[],
  decisions: readonly LegalReviewDecision[],
  revision: number,
): LegalReviewIssue[] {
  const current = new Map(decisions.filter((decision) => decision.revision === revision).map((decision) => [decision.itemId, decision]));
  return seeds.map((seed) => {
    const id = `cd-${sha256Hex(stableStringify({ schema: 'contract-disposition-issue-v1', key: seed.key })).slice(0, 24)}`;
    const fingerprint = sha256Hex(stableStringify({ schema: 'contract-disposition-issue-fingerprint-v1', seed, revision }));
    const decision = current.get(id);
    if (decision && decision.fingerprint !== fingerprint) throw new Error(`合同处置复核 fingerprint 与当前事项不匹配：${id}`);
    return {
      id,
      fingerprint,
      revision,
      status: decision?.decision ?? 'pending',
      resolution: seed.resolution,
      code: seed.code,
      title: seed.title,
      message: seed.detail,
      detail: seed.detail,
      severity: seed.resolution === 'revise' ? 'error' : 'review',
    };
  });
}

function summarizeReview(issues: readonly LegalReviewIssue[], revision: number): LegalReviewSummary {
  const pendingCount = issues.filter((issue) => issue.status === 'pending').length;
  const reviewedCount = issues.filter((issue) => issue.status === 'reviewed').length;
  const rejectedCount = issues.filter((issue) => issue.status === 'rejected').length;
  const reviseRequiredCount = issues.filter((issue) => issue.resolution === 'revise' && issue.status !== 'reviewed').length;
  return {
    revision,
    total: issues.length,
    pendingCount,
    reviewedCount,
    rejectedCount,
    reviseRequiredCount,
    readyForFinalDelivery: issues.length > 0 && pendingCount === 0 && rejectedCount === 0 && reviseRequiredCount === 0,
  };
}

function validateDecision(decision: ContractDispositionDecision): void {
  if (!OPERATIONS.has(decision.operation)) throw new Error(`非法合同处置类型：${String(decision.operation)}`);
  if (!nonempty(decision.changedBy) || decision.changedBy.trim().length > 200
    || !Number.isSafeInteger(decision.changedAt) || decision.changedAt < 0
    || typeof decision.reason !== 'string' || decision.reason.length > 2000) {
    throw new Error('合同处置修订人、理由或时间无效');
  }
  const amendedText = decision.amendedText;
  if ((decision.operation === 'amend' || decision.operation === 'supplement')
    && (!nonempty(amendedText) || amendedText.trim().length > 20_000 || !nonempty(decision.reason))) {
    throw new Error('修改或补充条款必须提供修改文本和理由');
  }
  if ((decision.operation === 'remove' || decision.operation === 'defer') && !nonempty(decision.reason)) {
    throw new Error('删除或暂缓条款必须提供理由');
  }
  if (!['amend', 'supplement'].includes(decision.operation) && amendedText !== null) {
    throw new Error('接受、删除或缓决定不得携带修改文本');
  }
}

export function calculateContractDisposition(
  rawInput: ContractDispositionInput,
  options: ContractDispositionBuildOptions,
): ContractDispositionComputation {
  validateInput(rawInput);
  if (!nonempty(options.lineageId) || options.lineageId.trim().length > 200) throw new Error('合同处置 lineageId 无效');
  const input = clone(rawInput);
  input.dispositions.forEach(validateDecision);
  const revision = options.revision ?? 1;
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('合同处置 revision 必须是正整数');
  const lineageId = options.lineageId.trim();
  const reviewDecisions = clone([...(options.reviewDecisions ?? [])]);
  const revisionHistory = clone([...(options.revisionHistory ?? [])]);
  const assessment = assessContractPlaybook(input.playbookId, input.diff);
  const items = currentItems(input, assessment);
  const complete = sourceComplete(input);
  const issueSeeds: ContractDispositionIssueSeed[] = [{
    key: 'coverage:current-structured-clauses', code: 'CD_COVERAGE_LIMIT',
    title: '确认当前结构化条款覆盖边界',
    detail: '当前清单仅来自七类关键词各自的首个命中，不是全文完整审查；律师须确认此范围。',
    resolution: 'review',
  }];
  if (!complete) issueSeeds.push({
    key: 'source:incomplete', code: 'CD_SOURCE_INCOMPLETE', title: '合同来源或差异不完整',
    detail: 'OCR、截断或解析警告使当前来源不能进入 final；请换用完整来源重新运行，复核不能替代完整证据。',
    resolution: 'revise',
  });
  if (!items.length) issueSeeds.push({
    key: 'items:empty', code: 'CD_NO_STRUCTURED_CLAUSES', title: '未形成结构化条款清单',
    detail: '当前来源未命中可处置条款；不得把空清单当作合同无风险或全文审查完成。',
    resolution: 'revise',
  });
  for (const item of items) {
    if (!item.decision) issueSeeds.push({
      key: `item:${item.itemId}:pending`, code: 'CD_ITEM_PENDING', title: `${item.label}待律师处置`,
      detail: '当前条款尚未选择接受、修改、删除、补充或暂缓；不得自动批准。', resolution: 'revise',
    });
    else if (item.decision.operation === 'defer') issueSeeds.push({
      key: `item:${item.itemId}:defer`, code: 'CD_ITEM_DEFERRED', title: `${item.label}仍为暂缓`,
      detail: '暂缓只允许工作草稿；final 前必须形成其他明确处置。', resolution: 'revise',
    });
    else issueSeeds.push({
      key: `item:${item.itemId}:${item.itemFingerprint}`, code: 'CD_ITEM_REVIEW', title: `${item.label}处置待当前版本复核`,
      detail: item.playbook.length
        ? '律师须对照原文、Playbook 建议和当前处置确认本项。'
        : '本项未命中 Playbook 特定建议，不表示没有风险；律师须独立判断并确认当前处置。',
      resolution: 'review',
    });
  }
  const issues = materializeIssues(issueSeeds, reviewDecisions, revision);
  const reviewSummary = summarizeReview(issues, revision);
  const counts = Object.fromEntries([...CONTRACT_DISPOSITION_OPERATIONS, 'pending'].map((operation) => [operation, 0])) as Record<ContractDispositionOperation | 'pending', number>;
  for (const item of items) counts[item.decision?.operation ?? 'pending'] += 1;
  const summary: ContractDispositionSummary = {
    total: items.length,
    ...counts,
    decided: items.length - counts.pending,
    sourceComplete: complete,
    coverage: 'current-structured-clauses-only',
    externalSubmission: false,
  };
  const ready = complete && items.length > 0 && counts.pending === 0 && counts.defer === 0 && reviewSummary.readyForFinalDelivery;
  reviewSummary.readyForFinalDelivery = ready;
  const sourceFingerprint = sha256Hex(stableStringify({
    schema: 'contract-disposition-source-v1', input, lineageId, revision, reviewDecisions, revisionHistory,
  }));
  const status: ContractDispositionResult['status'] = counts.pending > 0 ? 'needs-disposition'
    : !ready && (reviewSummary.reviseRequiredCount > 0 || reviewSummary.rejectedCount > 0) ? 'needs-revision'
      : !ready ? 'pending-review' : 'reconciled';
  const core = {
    schemaVersion: 1 as const,
    kind: 'contract-disposition' as const,
    lineageId,
    revision,
    status,
    sourceFingerprint,
    coverage: 'current-structured-clauses-only' as const,
    sourceComplete: complete,
    summary,
    issues,
    reviewSummary,
    reviewDecisions,
    revisionCount: revisionHistory.length,
    documentStatus: 'working-draft' as const,
    externalSubmission: false as const,
    disclaimer: DISCLAIMER,
  };
  const result: ContractDispositionResult = {
    ...core,
    resultFingerprint: sha256Hex(stableStringify({ schema: 'contract-disposition-result-v1', ...core, reviewDecisions: reviewDecisions.map((item) => ({ itemId: item.itemId, fingerprint: item.fingerprint, decision: item.decision, revision: item.revision })) })),
  };
  return {
    result,
    detail: {
      classification: 'local-contract-disposition-workbench',
      input,
      lineageId,
      revision,
      document: { id: input.document.id, name: input.document.name, sha256: input.document.sha256 },
      assessment,
      items,
      issueSeeds,
      revisionHistory,
      externalSubmission: false,
    },
  };
}

export function applyContractDispositionChanges(
  base: ContractDispositionInput,
  changes: readonly ContractDispositionChange[],
): { input: ContractDispositionInput; applied: ContractDispositionAppliedChange[] } {
  validateInput(base);
  if (!Array.isArray(changes) || !changes.length || changes.length > 200) throw new Error('每次合同处置修订需包含 1–200 项变更');
  const assessment = assessContractPlaybook(base.playbookId, base.diff);
  const known = new Map(currentItems({ ...clone(base), dispositions: [] }, assessment).map((item) => [item.itemId, item]));
  const next = clone(base);
  const current = new Map(next.dispositions.map((decision) => [decision.itemId, clone(decision)]));
  const seen = new Set<string>();
  const applied: ContractDispositionAppliedChange[] = [];
  for (const change of changes) {
    if (!change || !known.has(change.itemId)) throw new Error(`未知或已失效的合同处置 itemId：${String(change?.itemId)}`);
    if (seen.has(change.itemId)) throw new Error(`同一修订不能重复处置 itemId：${change.itemId}`);
    seen.add(change.itemId);
    const decision: ContractDispositionDecision = {
      itemId: change.itemId,
      operation: change.operation,
      amendedText: change.amendedText ?? null,
      reason: change.reason ?? '',
      changedBy: change.changedBy,
      changedAt: change.changedAt,
    };
    validateDecision(decision);
    decision.reason = decision.reason.trim();
    decision.changedBy = decision.changedBy.trim();
    if (decision.amendedText !== null) decision.amendedText = decision.amendedText.trim();
    const previousValue = current.get(change.itemId) ?? null;
    const content = (value: ContractDispositionDecision | null) => value && {
      itemId: value.itemId, operation: value.operation, amendedText: value.amendedText, reason: value.reason,
    };
    if (previousValue && stableStringify(content(previousValue)) === stableStringify(content(decision))) {
      throw new Error(`合同处置值未发生变化：${change.itemId}`);
    }
    applied.push({ ...clone(decision), previousValue: clone(previousValue) });
    current.set(change.itemId, decision);
  }
  next.dispositions = [...current.values()].sort((left, right) => compareText(left.itemId, right.itemId));
  return { input: next, applied };
}

export function reviewContractDisposition(
  current: ContractDispositionComputation,
  inputs: readonly LegalReviewDecisionInput[],
): ContractDispositionComputation {
  if (!Array.isArray(inputs) || !inputs.length || inputs.length > 200) throw new Error('合同处置复核需要 1–200 项当前决定');
  const byId = new Map(current.result.issues.map((issue) => [issue.id, issue]));
  const already = new Set(current.result.reviewDecisions.filter((decision) => decision.revision === current.result.revision).map((decision) => decision.itemId));
  const seen = new Set<string>();
  const added: LegalReviewDecision[] = [];
  for (const input of inputs) {
    const issue = byId.get(input.issueId);
    if (!issue || issue.revision !== current.result.revision || input.issueRevision !== current.result.revision
      || input.fingerprint !== issue.fingerprint) throw new Error(`合同处置复核与当前 revision 或 fingerprint 不匹配：${String(input.issueId)}`);
    if (issue.resolution !== 'review') throw new Error(`该合同处置事项必须修订，不能通过复核消除：${issue.id}`);
    if (!['reviewed', 'rejected'].includes(input.decision) || !nonempty(input.reviewer) || input.reviewer.trim().length > 200
      || !nonempty(input.reason) || input.reason.trim().length > 500
      || !Number.isSafeInteger(input.decidedAt) || input.decidedAt < 0) throw new Error('合同处置复核人、决定、理由或时间无效');
    if (seen.has(issue.id) || already.has(issue.id)) throw new Error(`合同处置事项已有当前 revision 的不可变决定：${issue.id}`);
    seen.add(issue.id);
    added.push({
      itemId: issue.id, fingerprint: issue.fingerprint, decision: input.decision,
      reviewer: input.reviewer.trim(), reason: input.reason.trim(), decidedAt: input.decidedAt, revision: current.result.revision,
    });
  }
  return calculateContractDisposition(current.detail.input, {
    revision: current.result.revision,
    lineageId: current.result.lineageId,
    reviewDecisions: [...current.result.reviewDecisions, ...added],
    revisionHistory: current.detail.revisionHistory,
  });
}

/** Public task/archive projection: no source text, locators, reviewer identity or internal reasons. */
export function contractDispositionPublicArtifact(result: ContractDispositionResult): unknown {
  return {
    schemaVersion: result.schemaVersion,
    kind: result.kind,
    lineageId: result.lineageId,
    revision: result.revision,
    status: result.status,
    sourceFingerprint: result.sourceFingerprint,
    resultFingerprint: result.resultFingerprint,
    coverage: result.coverage,
    sourceComplete: result.sourceComplete,
    summary: result.summary,
    issues: result.issues.map((issue) => ({
      id: issue.id, fingerprint: issue.fingerprint, revision: issue.revision, status: issue.status,
      resolution: issue.resolution, code: issue.code, title: issue.title, severity: issue.severity,
    })),
    reviewSummary: result.reviewSummary,
    revisionCount: result.revisionCount,
    documentStatus: result.documentStatus,
    externalSubmission: false,
    disclaimer: result.disclaimer,
  };
}

/** Local-only editable projection. It is never written to run.json or manifest.json. */
export function contractDispositionWorkbench(computation: ContractDispositionComputation): unknown {
  return {
    coverage: computation.result.coverage,
    sourceComplete: computation.result.sourceComplete,
    revision: computation.result.revision,
    lineageId: computation.result.lineageId,
    sourceFingerprint: computation.result.sourceFingerprint,
    document: computation.detail.document,
    assessment: {
      playbookId: computation.detail.assessment.playbook.id,
      playbookName: computation.detail.assessment.playbook.name,
      warnings: computation.detail.assessment.warnings,
    },
    items: computation.detail.items,
    revisionHistory: computation.detail.revisionHistory,
    externalSubmission: false,
  };
}

function markdownCell(value: unknown): string {
  return String(value ?? '无').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
}

export function contractDispositionMarkdown(computation: ContractDispositionComputation): string {
  const { result, detail } = computation;
  const lines = [
    '# 律师逐项合同处置工作底稿', '',
    `> ${DISCLAIMER}`, '',
    `- 当前 revision：${result.revision}`,
    `- 来源指纹：${result.sourceFingerprint}`,
    `- 结果指纹：${result.resultFingerprint}`,
    `- 覆盖范围：当前结构化条款，非全文完整审查`,
    `- 条款总数：${result.summary.total}；已处置：${result.summary.decided}；待处置：${result.summary.pending}；暂缓：${result.summary.defer}`,
    `- 当前状态：${result.status}`, '',
    '## 处置总览', '',
    '| 项目 ID | 类别 | 当前处置 | 当前版本复核 |',
    '| --- | --- | --- | --- |',
  ];
  if (!detail.items.length) lines.push('| 无记录 | 无 | 无 | 无 |');
  for (const item of detail.items) {
    const issue = result.issues.find((candidate) => candidate.id.includes(sha256Hex(stableStringify({ schema: 'contract-disposition-issue-v1', key: `item:${item.itemId}:${item.itemFingerprint}` })).slice(0, 24)));
    lines.push(`| ${markdownCell(item.itemId)} | ${markdownCell(item.label)} | ${markdownCell(item.decision?.operation ?? 'pending')} | ${markdownCell(issue?.status ?? 'pending')} |`);
  }
  for (const [index, item] of detail.items.entries()) {
    lines.push('', `## ${index + 1}. ${item.label}`, '', '| 字段 | 内容 |', '| --- | --- |',
      `| 项目 ID | ${markdownCell(item.itemId)} |`,
      `| 原文 | ${markdownCell(item.originalText)} |`,
      `| 原建议 | ${markdownCell(item.playbook.length ? item.playbook.map((entry) => `${entry.title}：${entry.focus}；证据：${entry.evidencePrompt}`).join('；') : '未命中 Playbook，需律师人工判断')} |`,
      `| 律师处置 | ${markdownCell(item.decision?.operation ?? 'pending')} |`,
      `| 律师修改 | ${markdownCell(item.decision?.amendedText ?? '无')} |`,
      `| 理由 | ${markdownCell(item.decision?.reason || '无')} |`,
      `| 来源 | ${markdownCell(item.sourceRefs.map((ref) => `${ref.documentId} ${ref.locator}：${ref.excerpt}`).join('；'))} |`,
      `| 当前 revision | ${result.revision} |`);
  }
  lines.push('', '## 边界与声明', '', `- ${DISCLAIMER}`,
    '- Playbook 未命中不等于不存在风险；语义差异和结构化提取均不替代律师全文复核。',
    '- final 仅表示本地当前版本的全项处置与复核门禁通过，不表示对方同意、合同已生效或已对外提交。');
  return lines.join('\n');
}

export function contractDispositionWorkbook(computation: ContractDispositionComputation): unknown {
  const { result, detail } = computation;
  return {
    name: '律师逐项合同处置工作底稿.xlsx',
    sheets: [
      {
        name: '逐项处置',
        columns: ['项目 ID', '类别', '原文', '原建议', '处置', '律师修改', '理由', '来源定位', '当前revision', '条目指纹'],
        rows: detail.items.map((item) => [
          item.itemId, item.label, item.originalText,
          item.playbook.length ? item.playbook.map((entry) => `${entry.title}：${entry.focus}`).join('；') : '未命中，人工判断',
          item.decision?.operation ?? 'pending', item.decision?.amendedText ?? '', item.decision?.reason ?? '',
          item.sourceRefs.map((ref) => `${ref.documentId} ${ref.locator}`).join('；'), String(result.revision), item.itemFingerprint,
        ]),
        stringAmountColumns: [0, 8, 9],
      },
      {
        name: '汇总与边界',
        columns: ['项目', '值'],
        rows: [
          ['覆盖范围', '当前结构化条款，非全文完整审查'], ['当前revision', String(result.revision)],
          ['条款总数', String(result.summary.total)], ['接受', String(result.summary.accept)], ['修改', String(result.summary.amend)],
          ['删除', String(result.summary.remove)], ['补充', String(result.summary.supplement)], ['暂缓', String(result.summary.defer)],
          ['待处置', String(result.summary.pending)], ['来源完整', String(result.sourceComplete)],
          ['结果指纹', result.resultFingerprint], ['外部提交', 'false'], ['自动生效合同', 'false'], ['声明', DISCLAIMER],
        ],
        stringAmountColumns: [1],
      },
    ],
  };
}
