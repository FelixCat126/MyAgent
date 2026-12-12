import {
  applyContractDispositionChanges,
  calculateContractDisposition,
  contractDispositionMarkdown,
  contractDispositionPublicArtifact,
  contractDispositionWorkbench,
  contractDispositionWorkbook,
  reviewContractDisposition,
  type ContractDispositionChange,
  type ContractDispositionComputation,
  type ContractDispositionInput,
  type ContractDispositionRevisionRecord,
} from './contractDisposition';
import type { LegalReviewDecisionInput, LegalSourceDocument } from './legalIntake/types';
import type { SemanticDiffResult } from './semanticDiff/types';
import { exactPublicationArtifacts } from './publication';
import { stableStringify } from './shared/stable';
import type { PackEngineOutput } from './types';

type EngineRecord = Record<string, any>;
const HOST_REQUIRED = 'host-required' as const;

function required<T>(value: T | undefined | null, label: string): T {
  if (value === undefined || value === null) throw new Error(`缺少必需输入：${label}`);
  return value;
}

function checkpoint(computation: ContractDispositionComputation, base?: EngineRecord): EngineRecord {
  return {
    schemaVersion: 1,
    deliveryPreparations: base?.deliveryPreparations ?? [],
    publications: base?.publications ?? [],
    contractDisposition: computation.detail.input,
    contractDispositionDetail: computation.detail,
    result: computation.result,
    lineageId: computation.result.lineageId,
    revision: computation.result.revision,
    reviewDecisions: computation.result.reviewDecisions,
    contractDispositionRevisionHistory: computation.detail.revisionHistory,
    sourceFingerprint: computation.result.sourceFingerprint,
  };
}

function current(rawCheckpoint?: EngineRecord): ContractDispositionComputation {
  const detail = rawCheckpoint?.contractDispositionDetail as ContractDispositionComputation['detail'] | undefined;
  const domain = required(rawCheckpoint?.contractDisposition ?? detail?.input, 'contractDisposition') as ContractDispositionInput;
  const stored = rawCheckpoint?.result as ContractDispositionComputation['result'] | undefined;
  if (stored && stored.kind !== 'contract-disposition') throw new Error('当前来源不是合同逐项处置结果');
  const computation = calculateContractDisposition(domain, {
    revision: stored?.revision ?? rawCheckpoint?.revision ?? detail?.revision ?? 1,
    lineageId: stored?.lineageId ?? rawCheckpoint?.lineageId ?? detail?.lineageId,
    reviewDecisions: rawCheckpoint?.reviewDecisions ?? stored?.reviewDecisions ?? [],
    revisionHistory: rawCheckpoint?.contractDispositionRevisionHistory ?? detail?.revisionHistory ?? [],
  });
  if (stored?.resultFingerprint && stored.resultFingerprint !== computation.result.resultFingerprint) {
    throw new Error('合同处置 checkpoint 与当前重算结果不一致');
  }
  return computation;
}

function assertCurrentFingerprint(input: EngineRecord, computation: ContractDispositionComputation): void {
  if (input.expectedSourceFingerprint !== computation.result.sourceFingerprint) {
    throw new Error('合同来源或处置已变化，请基于最新 revision 和 sourceFingerprint 重新操作');
  }
}

function basename(value: string): string {
  return value.split(/[\\/]/).pop() ?? value;
}

function sourceDocument(input: EngineRecord, diff: SemanticDiffResult): LegalSourceDocument {
  const side = input.contractSide ?? 'left';
  if (side !== 'left' && side !== 'right') throw new Error('contractSide 必须是 left 或 right');
  const originalPath = side === 'left' ? diff.leftPath : diff.rightPath;
  const name = basename(originalPath);
  const documents = required(input.documents, 'documents') as LegalSourceDocument[];
  const candidates = documents.filter((document) => document.name === name);
  if (candidates.length !== 1) throw new Error(`当前原合同必须唯一对应宿主解析文件：${name}`);
  const document = candidates[0]!;
  if (!document.sha256 || !document.text) throw new Error('宿主合同来源缺少冻结 SHA-256 或解析正文');
  return { ...document, path: originalPath };
}

export function runContractDisposition(input: EngineRecord): PackEngineOutput {
  if (input.revision !== 1) throw new Error('合同处置 run 必须从 revision=1 创建独立 lineage');
  const lineageId = required(input.lineageId, 'lineageId');
  if (typeof lineageId !== 'string' || !lineageId.trim()) throw new Error('合同处置 lineageId 无效');
  const diff = required(input.diff, 'diff') as SemanticDiffResult;
  const domain: ContractDispositionInput = {
    schemaVersion: 1,
    document: sourceDocument(input, diff),
    diff,
    playbookId: required(input.playbookId, 'playbookId'),
    dispositions: [],
  };
  const computation = calculateContractDisposition(domain, { lineageId, revision: 1 });
  return {
    output: {
      result: contractDispositionPublicArtifact(computation.result),
      workbench: contractDispositionWorkbench(computation),
      reviewEntries: computation.result.issues,
      artifactStatus: HOST_REQUIRED,
      notice: '当前仅生成结构化条款处置清单；逐项决定须通过独立修订提交，不代表全文审查或真实文件已交付。',
      externalSubmission: false,
    },
    checkpoint: checkpoint(computation),
    warnings: ['覆盖范围仅为当前结构化条款；空命中、OCR、截断和 diff.incomplete 均不会自动批准。'],
  };
}

export function applyContractDispositionReview(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const existing = current(rawCheckpoint);
  assertCurrentFingerprint(input, existing);
  const next = reviewContractDisposition(existing, required(input.decisions, 'decisions') as LegalReviewDecisionInput[]);
  return {
    output: {
      result: contractDispositionPublicArtifact(next.result),
      workbench: contractDispositionWorkbench(next),
      reviewEntries: next.result.issues,
      decidedItemIds: next.result.reviewDecisions.slice(existing.result.reviewDecisions.length).map((item) => item.itemId),
      externalSubmission: false,
    },
    checkpoint: checkpoint(next, rawCheckpoint),
  };
}

export function reviseContractDisposition(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const existing = current(rawCheckpoint);
  assertCurrentFingerprint(input, existing);
  if (input.revision !== existing.result.revision + 1) throw new Error(`合同处置 revision 必须严格递增为 ${existing.result.revision + 1}`);
  const changed = applyContractDispositionChanges(existing.detail.input, required(input.changes, 'changes') as ContractDispositionChange[]);
  const revisionRecord: ContractDispositionRevisionRecord = {
    revision: input.revision,
    previousSourceFingerprint: existing.result.sourceFingerprint,
    changes: changed.applied,
  };
  const next = calculateContractDisposition(changed.input, {
    revision: input.revision,
    lineageId: existing.result.lineageId,
    reviewDecisions: existing.result.reviewDecisions,
    revisionHistory: [...existing.detail.revisionHistory, revisionRecord],
  });
  return {
    output: {
      result: contractDispositionPublicArtifact(next.result),
      workbench: contractDispositionWorkbench(next),
      reviewEntries: next.result.issues,
      invalidatedReviewCount: existing.result.reviewDecisions.filter((decision) => decision.revision === existing.result.revision).length,
      externalSubmission: false,
    },
    checkpoint: { ...checkpoint(next, rawCheckpoint), revisionOfTaskId: input.revisionOfTaskId },
    warnings: [`已从合同处置 v${existing.result.revision} 创建 v${input.revision}；旧复核不批准当前 revision。`],
  };
}

function generationId(input: EngineRecord, computation: ContractDispositionComputation, rawCheckpoint?: EngineRecord): string {
  const value = input.delivery?.generationId ?? input.generationId;
  if (typeof value !== 'string' || !/^[A-Za-z0-9._-]{1,128}$/.test(value)) throw new Error('合同处置交付必须提供文件安全的 generationId');
  const used = [...(rawCheckpoint?.deliveryPreparations ?? []), ...(rawCheckpoint?.publications ?? [])];
  if (used.some((item) => item?.generationId === value)) throw new Error('合同处置 generationId 已使用，必须创建新 generation');
  if (computation.result.revision < 1) throw new Error('合同处置交付 revision 无效');
  return value;
}

function ruleBasis() {
  return {
    kind: 'rule-free-deterministic' as const,
    reason: '合同逐项处置只记录律师明确决定、来源身份和当前指纹复核；不自动形成法律结论或生效合同。',
  };
}

function deliveryPlan(input: EngineRecord, computation: ContractDispositionComputation, rawCheckpoint?: EngineRecord): EngineRecord {
  const id = generationId(input, computation, rawCheckpoint);
  const mode = input.mode === 'final' ? 'final' : 'draft';
  const readyForFinalDelivery = computation.result.reviewSummary.readyForFinalDelivery;
  const basis = ruleBasis();
  const classification = { mode, testDraft: false, readyForFinalDelivery, ruleBasis: basis };
  const publicPayload = contractDispositionPublicArtifact(computation.result) as Record<string, unknown>;
  const markdown = contractDispositionMarkdown(computation);
  return {
    generationId: id,
    lineageId: computation.result.lineageId,
    revision: computation.result.revision,
    mode,
    testDraft: false,
    readyForFinalDelivery,
    published: false,
    externalSubmission: false,
    scope: 'ordinary',
    ruleBasis: basis,
    classification,
    document: { name: '律师逐项合同处置工作底稿.docx', format: 'docx', content: { format: 'markdown', text: markdown } },
    pdf: { name: '律师逐项合同处置工作底稿.pdf', format: 'pdf', content: { format: 'markdown', text: markdown } },
    workbook: contractDispositionWorkbook(computation),
    archive: {
      name: `律师逐项合同处置-${id}.zip`,
      entries: [
        { kind: 'artifact-step', stepId: 'render-contract-disposition-document', path: 'artifact', name: '律师逐项合同处置工作底稿.docx' },
        { kind: 'artifact-step', stepId: 'render-contract-disposition-pdf', path: 'artifact', name: '律师逐项合同处置工作底稿.pdf' },
        { kind: 'artifact-step', stepId: 'render-contract-disposition-workbook', path: 'artifact', name: '律师逐项合同处置工作底稿.xlsx' },
        { kind: 'inline-json', name: 'run.json', content: publicPayload },
      ],
      manifest: {
        name: 'manifest.json',
        content: {
          schemaVersion: 1,
          generationId: id,
          lineageId: computation.result.lineageId,
          revision: computation.result.revision,
          ...classification,
          classification,
          scope: 'ordinary',
          coverage: computation.result.coverage,
          sourceFingerprint: computation.result.sourceFingerprint,
          resultFingerprint: computation.result.resultFingerprint,
          summary: computation.result.summary,
          reviewSummary: computation.result.reviewSummary,
          issues: publicPayload.issues,
          externalSubmission: false,
          effectiveContractGenerated: false,
        },
      },
    },
  };
}

export function deliverContractDisposition(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const existing = current(rawCheckpoint);
  assertCurrentFingerprint(input, existing);
  if (input.mode !== 'draft' && input.mode !== 'final') throw new Error('合同处置交付 mode 必须是 draft 或 final');
  if (input.mode === 'final' && !existing.result.reviewSummary.readyForFinalDelivery) {
    throw new Error('合同处置 final 需要完整来源、全部当前条款明确处置且无暂缓，并完成当前 revision 指纹复核；请修订或改用工作草稿');
  }
  const delivery = deliveryPlan(input, existing, rawCheckpoint);
  const nextCheckpoint = checkpoint(existing, rawCheckpoint);
  nextCheckpoint.deliveryPreparations = [...nextCheckpoint.deliveryPreparations, delivery];
  return {
    output: {
      result: contractDispositionPublicArtifact(existing.result),
      delivery,
      artifactStatus: HOST_REQUIRED,
      notice: '仅为本地工作底稿交付计划；真实文件和发布结果以宿主回执为准，不自动形成生效合同或外发。',
      externalSubmission: false,
    },
    checkpoint: nextCheckpoint,
  };
}

export function recordContractDispositionPublication(input: EngineRecord, rawCheckpoint?: EngineRecord): PackEngineOutput {
  const existing = current(rawCheckpoint);
  if (!input || input.published !== true || input.externalSubmission !== false || typeof input.generationId !== 'string') {
    throw new Error('合同处置历史成果需要真实、未外发的宿主发布回执');
  }
  const plan = (rawCheckpoint?.deliveryPreparations ?? []).find((candidate: EngineRecord) => candidate?.generationId === input.generationId);
  if (!plan || plan.revision !== existing.result.revision) throw new Error('合同处置发布回执没有当前交付计划');
  if (input.mode !== plan.mode || input.testDraft !== plan.testDraft || input.readyForFinalDelivery !== plan.readyForFinalDelivery
    || stableStringify(input.ruleBasis) !== stableStringify(plan.ruleBasis)
    || stableStringify(input.classification) !== stableStringify(plan.classification)) {
    throw new Error('合同处置发布回执的分类或交付门禁与当前计划不一致');
  }
  const artifacts = exactPublicationArtifacts(input.artifacts, plan, '合同处置');
  if ((rawCheckpoint?.publications ?? []).some((item: EngineRecord) => item.generationId === input.generationId)) {
    throw new Error('合同处置 generation 已存在于历史成果');
  }
  const publication = {
    published: true as const,
    generationId: input.generationId,
    lineageId: existing.result.lineageId,
    revision: existing.result.revision,
    mode: plan.mode,
    testDraft: plan.testDraft,
    readyForFinalDelivery: plan.readyForFinalDelivery,
    scope: plan.scope,
    artifacts,
    externalSubmission: false as const,
  };
  const publications = [...(rawCheckpoint?.publications ?? []), publication];
  return {
    output: {
      result: contractDispositionPublicArtifact(existing.result),
      publication,
      publications,
      externalSubmission: false,
      effectiveContractGenerated: false,
    },
    checkpoint: { ...checkpoint(existing, rawCheckpoint), publications },
  };
}
