import {
  IP_CN_CHECKPOINT_VERSION,
  IP_CN_DISCLAIMER,
  IP_CN_GENERATOR_VERSION,
  IP_CN_PACK_ID,
  IP_CN_TRADEMARK_PREFLIGHT_ACTION,
  type IpCnCheckpoint,
  type IpCnDocumentModel,
  type IpCnEngineInput,
  type IpCnEngineOutput,
  type IpCnEnginePayload,
  type IpCnEngineRequest,
  type IpCnEngineResult,
  type IpCnKind,
  type IpCnReviewDecisions,
  type IpCnTrademarkPreflightOutput,
  type IpCnTrademarkPreflightRequest,
  type IpCnWorkProductMetadata,
  type IpTrademarkInput,
  type IpWorkInput,
} from './api';
import type { PackEngineOutput } from './pack-contract';
import { latestIpCnDeliveryPreparation, recordIpCnPublication } from './publication';
import {
  analyzePatentabilityThreeStep,
  buildEvidenceTimeline,
  buildIpCnWorkbook,
  buildIpPortfolioStrategy,
  buildIpDefenseMatrix,
  buildClaimDependencyTree,
  buildGlobalFilingTimeline,
  auditClaimScopeBreadth,
  evaluateInfringementAndPct,
  buildPatentClaimChart,
  buildPatentProcedure,
  buildPriorArtFeatureChart,
  compareTrademarkSigns,
  evaluateFtoInfringement,
  fingerprintSourceInput,
  generateIpFilingDraft,
  generateOaResponse,
  generatePatentSpecification,
  insertIpReviewWorkProductMark,
  renderIpReviewMarkdown,
  reviseEvidenceEvent,
  revisePatentClaim,
  reviseTrademarkSign,
  runIpQa,
} from './src/engine';
import type { IpFilingDraftInput } from './src/engine/ipFilingDraft';
import type { PatentSpecificationInput } from './src/engine/specificationDraft';
import type { PatentabilityAnalysisInput } from './src/engine/patentabilityAnalysis';
import type { OaResponseInput } from './src/engine/oaResponseDraft';
import type { FtoInfringementInput } from './src/engine/ftoInfringement';
import type { IpPortfolioStrategyInput } from './src/engine/ipPortfolioStrategy';
import type { PriorArtChartInput } from './src/engine/priorArtChart';
import type { DefenseMatrixInput, IpStandardsOverlayInput } from './src/engine/designAndNiceDefense';
import type { ClaimTreeInput } from './src/engine/claimTree';
import type { ClaimScopeInput, GlobalFilingInput } from './src/engine/globalFilingAndScope';
import type { InfringementAndPctInput } from './src/engine/infringementAndPct';
import type {
  ClaimChartRow,
  ClaimComparisonMaterial,
  IpEvidenceEvent,
  IpQaInput,
  IpQaReport,
  IpReviewDecision,
  PatentClaim,
  PatentClaimChartInput,
  PatentClaimChartResult,
  PatentProcedureResult,
  PatentResponseDeliveryReceipt,
  PatentResponseDeliveryReceiptInput,
  PatentReviewDecision,
  PatentReviewDecisionInput,
  PatentSubsequentNoticeInput,
  PatentSubsequentNoticeRecord,
  TrademarkSign,
  TrademarkComparisonResult,
} from './src/engine/types';

function record(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${label} 必须是对象`);
  return value as Record<string, unknown>;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const source = value as Record<string, unknown>;
  return `{${Object.keys(source).sort().map((key) => `${JSON.stringify(key)}:${canonical(source[key])}`).join(',')}}`;
}

function same(left: unknown, right: unknown): boolean {
  return canonical(left) === canonical(right);
}

function positiveRevision(value: unknown, label: string): number {
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new Error(`${label} 必须是正整数`);
  return Number(value);
}

function validateShape(kind: IpCnKind, input: IpCnEngineInput): void {
  const value = record(input, 'input');
  if (kind === 'patent') {
    if (typeof value.patentId !== 'string' || !value.patentId.trim()) throw new Error('专利输入必须包含 patentId');
    if (!Array.isArray(value.claims) || !Array.isArray(value.materials)) throw new Error('专利输入必须包含 claims 和 materials 数组');
    if (value.procedure !== undefined) {
      const procedure = record(value.procedure, 'input.procedure');
      if (!['invalidity', 'office-action'].includes(String(procedure.mode)) || typeof procedure.caseId !== 'string' || !procedure.caseId.trim()) {
        throw new Error('procedure 必须包含 invalidity/office-action mode 和 caseId');
      }
      for (const field of ['claimCombinations', 'claimConstructions', 'issues', 'evidence', 'invalidityGrounds', 'responseOpinions', 'amendments', 'proceduralDeadlines']) {
        if (!Array.isArray(procedure[field])) throw new Error(`procedure.${field} 必须是数组`);
      }
      if (procedure.amendmentVersions !== undefined && !Array.isArray(procedure.amendmentVersions)) {
        throw new Error('procedure.amendmentVersions 必须是数组');
      }
    }
  } else if (kind === 'trademark') {
    record(value.left, 'input.left');
    record(value.right, 'input.right');
  } else if (!Array.isArray(value.events)) throw new Error('作品输入必须包含 events 数组');
}

function decision(value: IpReviewDecision | undefined, subjectRevision: number, label: string): IpReviewDecision | undefined {
  if (value === undefined) return undefined;
  const candidate = record(value, label) as unknown as IpReviewDecision;
  if (!['pending', 'confirmed', 'rejected'].includes(candidate.status)) throw new Error(`${label}.status 无效`);
  if (candidate.subjectRevision !== subjectRevision) {
    throw new Error(`${label} 必须明确对应当前 subjectRevision=${subjectRevision}`);
  }
  return clone(candidate);
}

function applyPatentReview(input: PatentClaimChartInput, decisions: IpCnReviewDecisions): PatentClaimChartInput {
  if (decisions.trademarkSigns || decisions.evidenceEvents) throw new Error('专利复核不能包含商标或作品决定');
  const claims = input.claims.map((claim) => {
    const next = decisions.patentClaims?.[claim.id];
    return next === undefined ? claim : { ...claim, confirmation: decision(next, claim.revision, `patentClaims.${claim.id}`) };
  });
  for (const id of Object.keys(decisions.patentClaims ?? {})) {
    if (!claims.some((claim) => claim.id === id)) throw new Error(`复核决定引用了不存在的权利要求：${id}`);
  }
  return { ...input, claims };
}

function applyTrademarkReview(input: IpTrademarkInput, decisions: IpCnReviewDecisions): IpTrademarkInput {
  if (decisions.patentClaims || decisions.claimRows || decisions.evidenceEvents || decisions.patentProcedure) throw new Error('商标复核不能包含专利或作品决定');
  const apply = (side: 'left' | 'right', sign: TrademarkSign): TrademarkSign => {
    const next = decisions.trademarkSigns?.[side];
    return next === undefined ? sign : { ...sign, review: decision(next, sign.revision, `trademarkSigns.${side}`) };
  };
  return { left: apply('left', input.left), right: apply('right', input.right) };
}

function applyWorkReview(input: IpWorkInput, decisions: IpCnReviewDecisions): IpWorkInput {
  if (decisions.patentClaims || decisions.claimRows || decisions.trademarkSigns || decisions.patentProcedure) throw new Error('作品复核不能包含专利或商标决定');
  const events = input.events.map((event) => {
    const next = decisions.evidenceEvents?.[event.id];
    return next === undefined ? event : { ...event, review: decision(next, event.revision, `evidenceEvents.${event.id}`) };
  });
  for (const id of Object.keys(decisions.evidenceEvents ?? {})) {
    if (!events.some((event) => event.id === id)) throw new Error(`复核决定引用了不存在的作品事件：${id}`);
  }
  return { ...input, events };
}

function reviewInput(
  kind: IpCnKind,
  input: IpCnEngineInput,
  decisions: IpCnReviewDecisions,
  allowEmpty = false,
): IpCnEngineInput {
  const count = Object.keys(decisions.patentClaims ?? {}).length
    + Object.keys(decisions.claimRows ?? {}).length
    + Object.keys(decisions.evidenceEvents ?? {}).length
    + (decisions.patentProcedure?.length ?? 0)
    + (decisions.trademarkSigns?.left ? 1 : 0)
    + (decisions.trademarkSigns?.right ? 1 : 0);
  if (count === 0 && !allowEmpty) throw new Error('review 至少需要一项明确复核决定或答复送达回执');
  if (kind === 'patent') return applyPatentReview(input as PatentClaimChartInput, decisions);
  if (kind === 'trademark') return applyTrademarkReview(input as IpTrademarkInput, decisions);
  return applyWorkReview(input as IpWorkInput, decisions);
}

function patch<T extends object>(previous: T, next: T, fields: readonly (keyof T)[]): Partial<T> {
  const output: Partial<T> = {};
  for (const field of fields) {
    if (!same(previous[field], next[field])) output[field] = next[field];
  }
  return output;
}

function reviseClaim(previous: PatentClaim | undefined, next: PatentClaim): PatentClaim {
  if (!previous) {
    const created = clone(next);
    positiveRevision(created.revision, `claim ${created.id}.revision`);
    if (created.confirmation) created.confirmation = decision(created.confirmation, created.revision, `claim ${created.id}.confirmation`);
    return created;
  }
  const revised = revisePatentClaim(previous, patch(previous, next, ['text', 'claimNumber', 'kind', 'references', 'source']));
  if (next.revision !== revised.revision) {
    throw new Error(`权利要求 ${next.id} 的 revision 应为 ${revised.revision}；内容变化必须递增并重新确认`);
  }
  const nextDecision = decision(next.confirmation, revised.revision, `claim ${next.id}.confirmation`);
  return cleanUndefined({
    ...revised,
    ...(nextDecision ? { confirmation: nextDecision } : {}),
  });
}

function cleanUndefined<T>(value: T): T {
  return clone(value);
}

function reviseMaterial(previous: ClaimComparisonMaterial | undefined, next: ClaimComparisonMaterial): ClaimComparisonMaterial {
  positiveRevision(next.revision, `material ${next.id}.revision`);
  if (!previous) return cleanUndefined({ id: next.id, text: next.text, source: next.source, revision: next.revision });
  const changes = patch(previous, next, ['text', 'source']);
  const revision = Object.keys(changes).length ? previous.revision + 1 : previous.revision;
  if (next.revision !== revision) {
    throw new Error(`材料 ${next.id} 的 revision 应为 ${revision}；内容变化必须递增，未变化不得伪造递增`);
  }
  return cleanUndefined({ id: previous.id, text: next.text, source: next.source, revision });
}

function revisePatentInput(previous: PatentClaimChartInput, next: PatentClaimChartInput): PatentClaimChartInput {
  if (previous.patentId !== next.patentId) throw new Error('修订不能更换 patentId；请创建新核查');
  if (previous.procedure && (!next.procedure || previous.procedure.mode !== next.procedure.mode
    || previous.procedure.caseId !== next.procedure.caseId)) {
    throw new Error('修订不能删除程序工作流或更换 mode/caseId；请创建新 lineage');
  }
  const claims = next.claims.map((claim) => reviseClaim(previous.claims.find((item) => item.id === claim.id), claim));
  const materials = next.materials.map((material) => reviseMaterial(previous.materials.find((item) => item.id === material.id), material));
  // The chart itself rejects stale/ambiguous manual locations. Current ones must carry an
  // explicit decision whose subjectRevision equals the resulting claim revision.
  return cleanUndefined({
    patentId: previous.patentId,
    claims,
    ...(next.selectedClaimId !== undefined ? { selectedClaimId: next.selectedClaimId } : {}),
    materials,
    normalization: next.normalization ?? 'none',
    ...(next.manualLocations !== undefined ? { manualLocations: clone(next.manualLocations) } : {}),
    ...(next.procedure !== undefined ? { procedure: clone(next.procedure) } : {}),
  });
}

function reviseSign(previous: TrademarkSign, next: TrademarkSign, side: 'left' | 'right'): TrademarkSign {
  if (previous.id !== next.id) throw new Error(`修订不能更换 ${side} 商标标识 ID`);
  const revised = reviseTrademarkSign(previous, patch(previous, next, ['text', 'image', 'goods', 'sources']));
  if (next.revision !== revised.revision) throw new Error(`商标 ${next.id} 的 revision 应为 ${revised.revision}`);
  const nextDecision = decision(next.review, revised.revision, `trademarkSigns.${side}`);
  return cleanUndefined({ ...revised, ...(nextDecision ? { review: nextDecision } : {}) });
}

function reviseTrademarkInput(previous: IpTrademarkInput, next: IpTrademarkInput): IpTrademarkInput {
  return {
    left: reviseSign(previous.left, next.left, 'left'),
    right: reviseSign(previous.right, next.right, 'right'),
  };
}

function reviseEvent(previous: IpEvidenceEvent | undefined, next: IpEvidenceEvent): IpEvidenceEvent {
  if (!previous) {
    const created = clone(next);
    positiveRevision(created.revision, `event ${created.id}.revision`);
    if (created.review) created.review = decision(created.review, created.revision, `event ${created.id}.review`);
    return created;
  }
  const revised = reviseEvidenceEvent(previous, patch(previous, next, [
    'kind', 'occurredAt', 'capturedAt', 'recordedAt', 'assertionKey', 'description', 'sources',
  ]));
  if (next.revision !== revised.revision) throw new Error(`作品事件 ${next.id} 的 revision 应为 ${revised.revision}`);
  const nextDecision = decision(next.review, revised.revision, `event ${next.id}.review`);
  return cleanUndefined({ ...revised, workId: previous.workId, ...(nextDecision ? { review: nextDecision } : {}) });
}

function reviseWorkInput(previous: IpWorkInput, next: IpWorkInput): IpWorkInput {
  if (previous.options?.workId !== next.options?.workId) throw new Error('修订不能更换 options.workId；请创建新核查');
  return cleanUndefined({
    events: next.events.map((event) => reviseEvent(previous.events.find((item) => item.id === event.id), event)),
    ...(next.options ? { options: clone(next.options) } : {}),
  });
}

function reviseInput(kind: IpCnKind, previous: IpCnEngineInput, next: IpCnEngineInput): IpCnEngineInput {
  if (kind === 'patent') return revisePatentInput(previous as PatentClaimChartInput, next as PatentClaimChartInput);
  if (kind === 'trademark') return reviseTrademarkInput(previous as IpTrademarkInput, next as IpTrademarkInput);
  return reviseWorkInput(previous as IpWorkInput, next as IpWorkInput);
}

function calculate(
  kind: IpCnKind,
  input: IpCnEngineInput,
  claimRowDecisions: Readonly<Record<string, IpReviewDecision>> = {},
  contentRevision = 1,
  patentDecisionHistory: readonly PatentReviewDecision[] = [],
  responseDeliveries: readonly PatentResponseDeliveryReceipt[] = [],
  subsequentNotices: readonly PatentSubsequentNoticeRecord[] = [],
): { result: IpCnEngineResult; qa: IpQaReport; report: { format: 'markdown'; content: string } } {
  validateShape(kind, input);
  let qaInput: IpQaInput;
  if (kind === 'patent') {
    const typed = input as PatentClaimChartInput;
    const baseChart = buildPatentClaimChart(typed);
    for (const rowId of Object.keys(claimRowDecisions)) {
      if (!baseChart.rows.some((row) => row.id === rowId)) throw new Error(`复核决定引用了不存在的对照行：${rowId}`);
    }
    const rows: ClaimChartRow[] = baseChart.rows.map((row) => {
      const next = claimRowDecisions[row.id];
      return next === undefined ? row : { ...row, review: decision(next, row.review.subjectRevision, `claimRows.${row.id}`)! };
    });
    const chart: PatentClaimChartResult = { ...baseChart, rows };
    const procedure = typed.procedure
      ? buildPatentProcedure(typed, chart, contentRevision, patentDecisionHistory, responseDeliveries, subsequentNotices)
      : undefined;
    qaInput = { kind, result: { ...chart, ...(procedure ? { procedure } : {}) } };
  } else if (kind === 'trademark') {
    if (Object.keys(claimRowDecisions).length) throw new Error('商标结果不接受专利对照行决定');
    const typed = input as IpTrademarkInput;
    qaInput = { kind, result: compareTrademarkSigns(typed.left, typed.right) };
  } else {
    if (Object.keys(claimRowDecisions).length) throw new Error('作品结果不接受专利对照行决定');
    const typed = input as IpWorkInput;
    qaInput = { kind, result: buildEvidenceTimeline(typed.events, typed.options) };
  }
  const qa = runIpQa(qaInput);
  return {
    result: qaInput.result,
    qa,
    report: { format: 'markdown', content: renderIpReviewMarkdown(qaInput) },
  };
}

function validatePatentProcedureReview(
  result: PatentProcedureResult | undefined,
  inputs: readonly PatentReviewDecisionInput[],
  previousHistory: readonly PatentReviewDecision[],
  contentRevision: number,
  lineageRevision: number,
): PatentReviewDecision[] {
  if (!inputs.length) return [...previousHistory];
  if (!result) throw new Error('patentProcedure 复核要求当前专利输入包含 procedure');
  const batch = new Set<string>();
  const appended: PatentReviewDecision[] = [];
  for (const input of inputs) {
    const candidate = record(input, 'patentProcedure decision') as unknown as PatentReviewDecisionInput;
    if (!['qa', 'analysis'].includes(candidate.targetType) || typeof candidate.targetId !== 'string'
      || typeof candidate.fingerprint !== 'string' || !Number.isSafeInteger(candidate.revision)
      || typeof candidate.reviewer !== 'string' || !candidate.reviewer.trim()
      || typeof candidate.reason !== 'string' || !candidate.reason.trim()) {
      throw new Error('专利程序复核必须包含 targetType/targetId/fingerprint/revision/reviewer/reason');
    }
    if (candidate.revision !== contentRevision) throw new Error(`复核 revision 已陈旧：${candidate.targetId}`);
    const key = `${candidate.targetType}\0${candidate.targetId}\0${candidate.revision}\0${candidate.fingerprint}`;
    if (batch.has(key) || previousHistory.some((entry) => `${entry.targetType}\0${entry.targetId}\0${entry.revision}\0${entry.fingerprint}` === key)) {
      throw new Error(`同一 revision/fingerprint 的复核决定不得重复：${candidate.targetId}`);
    }
    batch.add(key);
    if (candidate.targetType === 'qa') {
      const issue = result.qaIssues.find((item) => item.id === candidate.targetId);
      if (!issue || issue.fingerprint !== candidate.fingerprint || issue.revision !== candidate.revision) {
        throw new Error(`QA 决定与当前 revision/fingerprint 不匹配：${candidate.targetId}`);
      }
      if (!['acknowledge', 'reject', 'revise-required'].includes(candidate.decision)) throw new Error(`QA 决定无效：${candidate.targetId}`);
      if (issue.resolution === 'revise' && candidate.decision === 'acknowledge') {
        throw new Error(`revise-required QA 不可 acknowledge：${candidate.targetId}`);
      }
    } else {
      const item = result.reviewItems.find((entry) => entry.id === candidate.targetId);
      if (!item || item.fingerprint !== candidate.fingerprint || item.revision !== candidate.revision) {
        throw new Error(`分析决定与当前 revision/fingerprint 不匹配：${candidate.targetId}`);
      }
      if (!['adopt', 'not-adopt'].includes(candidate.decision)) throw new Error(`分析事项只能 adopt/not-adopt：${candidate.targetId}`);
    }
    appended.push({ ...clone(candidate), lineageRevision });
  }
  return [...previousHistory, ...appended];
}

function workProduct(request: IpCnEngineRequest): IpCnWorkProductMetadata {
  if (request.operation !== 'deliver' || request.workProduct === undefined) {
    return { status: 'draft', testOnly: false, label: '工作草稿 / WORKING DRAFT（非正式交付）' };
  }
  const candidate = record(request.workProduct, 'workProduct');
  const status = candidate.status;
  if (status !== 'draft' && status !== 'final') throw new Error('workProduct.status 必须为 draft 或 final');
  const testOnly = candidate.testOnly === true;
  if (status === 'final' && testOnly) throw new Error('test-only 成果只能是明确标记的 draft，不能作为 final');
  const standard = status === 'final'
    ? '正式交付稿 / FINAL（仅供人工法律复核）'
    : testOnly ? 'TEST ONLY / 测试草稿（非正式成果）' : '工作草稿 / WORKING DRAFT（非正式交付）';
  return {
    status,
    testOnly,
    label: typeof candidate.label === 'string' && candidate.label.trim() ? `${standard}；${candidate.label.trim()}` : standard,
  };
}

function assertFinalDeliveryAllowed(qa: IpQaReport, result: IpCnEngineResult): void {
  const procedure = 'kind' in result && result.kind === 'patent' ? result.procedure : undefined;
  const blockers = procedure ? [...procedure.currentReview.finalDeliveryBlockers] : [];
  if (!procedure) {
    if (qa.pendingReviewCount > 0) blockers.push('PENDING_REVIEW');
    if (qa.issues.some((issue) => issue.severity === 'error')) blockers.push('QA_ERROR');
    if (result.kind === 'patent' && result.rows.some((row) => row.review.status === 'rejected')) blockers.push('REJECTED_REVIEW');
    if (result.kind === 'trademark' && [result.left, result.right].some((sign) => sign.review?.status === 'rejected')) blockers.push('REJECTED_REVIEW');
    if (result.kind === 'work' && result.entries.some((entry) => entry.event.review?.status === 'rejected')) blockers.push('REJECTED_REVIEW');
  }
  if (blockers.length) throw new Error(`正式答复/final 交付被阻止：${[...new Set(blockers)].join(', ')}；可显式交付标记草稿`);
}

function requireCheckpoint(request: IpCnEngineRequest, checkpoint: IpCnCheckpoint | undefined): IpCnCheckpoint {
  const value = record(checkpoint, 'checkpoint') as unknown as IpCnCheckpoint;
  if (value.schemaVersion !== IP_CN_CHECKPOINT_VERSION || value.packId !== IP_CN_PACK_ID) throw new Error('checkpoint 版本或 packId 不匹配');
  if (value.kind !== request.kind) throw new Error('checkpoint 与请求的 kind 不匹配');
  positiveRevision(value.revision, 'checkpoint.revision');
  if (request.operation !== 'run' && value.revision !== request.expectedRevision) {
    throw new Error(`expectedRevision=${request.expectedRevision} 与当前 revision=${value.revision} 不匹配`);
  }
  validateShape(value.kind, value.input);
  return clone(value);
}

function titleFor(kind: IpCnKind): string {
  return kind === 'patent' ? '专利权利要求来源核查' : kind === 'trademark' ? '商标材料来源核查' : '作品证据来源核查';
}

function documentModel(payload: Omit<IpCnEnginePayload, 'documentModel'>, generationId: string): IpCnDocumentModel {
  const marking = `${payload.workProduct.status}${payload.workProduct.testOnly ? '-test-only' : ''}`;
  const base = `${titleFor(payload.kind)}-r${payload.revision}-${marking}`;
  const classification = {
    mode: payload.workProduct.status,
    testDraft: payload.workProduct.testOnly,
    readyForFinalDelivery: payload.workProduct.status === 'final',
    ruleBasis: {
      kind: 'rule-free-deterministic' as const,
      reason: '仅对冻结来源、技术特征、证据日期与人工决定作确定性映射，不依赖外部法律规则资源，也不自动形成法律结论。',
    },
  };
  const reviewRecord = {
    schemaVersion: 1 as const,
    generatorVersion: IP_CN_GENERATOR_VERSION,
    kind: payload.kind,
    revision: payload.revision,
    workProduct: payload.workProduct,
    mode: classification.mode,
    testDraft: classification.testDraft,
    readyForFinalDelivery: classification.readyForFinalDelivery,
    ruleBasis: classification.ruleBasis,
    classification,
    sourceFingerprint: payload.sourceFingerprint,
    input: payload.input,
    result: payload.result,
    qa: payload.qa,
    sources: payload.sources,
    disclaimer: IP_CN_DISCLAIMER,
  };
  const imageSourceIds = payload.kind === 'trademark'
    ? [(payload.result as TrademarkComparisonResult).left, (payload.result as TrademarkComparisonResult).right]
      .flatMap((sign) => sign.image ? [sign.image.source.id] : [])
    : [];
  return {
    schemaVersion: 1,
    generatorVersion: IP_CN_GENERATOR_VERSION,
    kind: payload.kind,
    revision: payload.revision,
    generationId,
    title: titleFor(payload.kind),
    disclaimer: IP_CN_DISCLAIMER,
    qa: payload.qa,
    report: payload.report,
    workbook: payload.workbook,
    workProduct: payload.workProduct,
    mode: classification.mode,
    testDraft: classification.testDraft,
    readyForFinalDelivery: classification.readyForFinalDelivery,
    ruleBasis: classification.ruleBasis,
    classification,
    sourceFingerprint: payload.sourceFingerprint,
    ...(payload.result.kind === 'patent' && payload.result.procedure ? {
      responseBinding: {
        responseFingerprint: payload.result.procedure.responseFingerprint,
        contentRevision: payload.result.procedure.currentReview.revision,
        generationId,
        adoptedAmendmentVersionId: payload.result.procedure.currentReview.adoptedAmendmentVersionId ?? null,
      },
    } : {}),
    artifactStage: 'plan-only-no-files-created',
    imageSourceIds,
    artifacts: [
      { id: 'review-json', kind: 'json', relativePath: `${base}.json`, mimeType: 'application/json', model: reviewRecord },
      { id: 'report-markdown', kind: 'markdown', relativePath: `${base}.md`, mimeType: 'text/markdown', model: payload.report.content },
      {
        id: 'report-docx', kind: 'docx', relativePath: `${base}.docx`,
        mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        renderer: 'host-required', sourceModel: 'documentModel',
      },
      {
        id: 'report-pdf', kind: 'pdf', relativePath: `${base}.pdf`, mimeType: 'application/pdf',
        renderer: 'host-required', sourceModel: 'documentModel',
      },
    ],
    archive: {
      includeReviewJson: true,
      includeMarkdown: true,
      includeHostRenderedDocx: true,
      includeHostRenderedPdf: true,
      includeFrozenSources: true,
      immutableManifest: true,
    },
    publication: { mode: 'immutable-new-generation', requiresReview: true, externalSubmission: false },
  };
}

type IpCnLifecycleHistory = Pick<
  IpCnCheckpoint,
  'deliveryPreparation' | 'deliveryPreparations' | 'publications' | 'patentResponseDeliveries' | 'patentSubsequentNotices'
>;

function preparations(history: IpCnLifecycleHistory): IpCnDocumentModel[] {
  const output = [...(history.deliveryPreparations ?? [])];
  if (history.deliveryPreparation && !output.some((item) => item.generationId === history.deliveryPreparation!.generationId)) {
    output.push(history.deliveryPreparation);
  }
  return output;
}

function responseDeliveryReceipt(
  value: PatentResponseDeliveryReceiptInput,
  procedure: PatentProcedureResult | undefined,
  history: IpCnLifecycleHistory,
  lineageRevision: number,
): PatentResponseDeliveryReceipt {
  if (!procedure) throw new Error('答复送达回执只适用于当前 patent procedure');
  const candidate = record(value, 'responseDelivery');
  const allowed = new Set([
    'kind', 'id', 'responseFingerprint', 'contentRevision', 'generationId', 'adoptedAmendmentVersionId',
    'evidenceSource', 'receiptReference', 'deliveredAt', 'closesDeadlineIds', 'note',
  ]);
  if (Object.keys(candidate).some((key) => !allowed.has(key))) {
    throw new Error('答复送达回执包含无效字段；本地 publish.artifacts/发布回执不能冒充外部送达证据');
  }
  if (candidate.kind !== 'patent-response-delivery' || typeof candidate.id !== 'string' || !candidate.id.trim()
    || typeof candidate.responseFingerprint !== 'string' || !/^[a-f0-9]{64}$/i.test(candidate.responseFingerprint)
    || !Number.isSafeInteger(candidate.contentRevision) || Number(candidate.contentRevision) < 1
    || typeof candidate.generationId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(candidate.generationId)
    || !(candidate.adoptedAmendmentVersionId === null
      || (typeof candidate.adoptedAmendmentVersionId === 'string' && candidate.adoptedAmendmentVersionId.trim()))
    || !['user', 'host'].includes(String(candidate.evidenceSource))
    || typeof candidate.receiptReference !== 'string' || !candidate.receiptReference.trim()
    || typeof candidate.deliveredAt !== 'string' || !candidate.deliveredAt.trim()
    || !Array.isArray(candidate.closesDeadlineIds)
    || candidate.closesDeadlineIds.some((id) => typeof id !== 'string' || !id.trim())) {
    throw new Error('答复送达回执必须包含精确 fingerprint/revision/generation/采用版本及用户或宿主外部证据字段');
  }
  const closesDeadlineIds = candidate.closesDeadlineIds as string[];
  if (new Set(closesDeadlineIds).size !== closesDeadlineIds.length) throw new Error('答复送达回执的关闭期限 ID 重复');
  const previous = history.patentResponseDeliveries ?? [];
  const current = procedure.currentResponseDelivery;
  if (candidate.contentRevision !== procedure.currentReview.revision
    || candidate.responseFingerprint.toLowerCase() !== procedure.responseFingerprint
    || candidate.adoptedAmendmentVersionId !== current.adoptedAmendmentVersionId) {
    throw new Error(`答复送达回执的 response fingerprint/content revision/采用版本已陈旧：${String(candidate.id)}`);
  }
  if (procedure.amendmentVersions.length && !current.adoptedAmendmentVersionId) {
    throw new Error('答复送达回执必须绑定唯一当前采用的 amendment version');
  }
  if (previous.some((receipt) => receipt.id === candidate.id || receipt.responseFingerprint === candidate.responseFingerprint)) {
    throw new Error(`答复送达回执重复：${String(candidate.id)}`);
  }
  const generation = preparations(history).find((item) => item.generationId === candidate.generationId);
  if (!generation?.responseBinding
    || generation.responseBinding.responseFingerprint !== candidate.responseFingerprint.toLowerCase()
    || generation.responseBinding.contentRevision !== candidate.contentRevision
    || generation.responseBinding.adoptedAmendmentVersionId !== candidate.adoptedAmendmentVersionId) {
    throw new Error(`答复送达回执的 generation 与精确答复绑定不匹配：${String(candidate.generationId)}`);
  }
  const deadlineIds = new Set(procedure.proceduralDeadlines.map((deadline) => deadline.id));
  if (closesDeadlineIds.some((id) => !deadlineIds.has(id))) throw new Error('答复送达回执包含不存在的关闭期限 ID');
  return {
    kind: 'patent-response-delivery', id: candidate.id.trim(),
    responseFingerprint: candidate.responseFingerprint.toLowerCase(), contentRevision: Number(candidate.contentRevision),
    generationId: candidate.generationId, adoptedAmendmentVersionId: candidate.adoptedAmendmentVersionId as string | null,
    evidenceSource: candidate.evidenceSource as 'user' | 'host', receiptReference: candidate.receiptReference.trim(),
    deliveredAt: candidate.deliveredAt, closesDeadlineIds: [...closesDeadlineIds],
    ...(typeof candidate.note === 'string' ? { note: candidate.note } : {}),
    lineageRevision, externalSubmissionByPack: false, officialAcceptanceInferred: false, proceduralOutcomeInferred: false,
  };
}

function subsequentNotice(
  value: PatentSubsequentNoticeInput,
  previous: readonly PatentSubsequentNoticeRecord[],
  procedure: PatentProcedureResult | undefined,
  contentRevision: number,
  lineageRevision: number,
): PatentSubsequentNoticeRecord {
  if (!procedure) throw new Error('后续通知登记只适用于当前 patent procedure');
  const candidate = record(value, 'subsequentNotice');
  const allowed = new Set(['id', 'title', 'receivedAt', 'registeredAt', 'sourceRefs', 'note']);
  if (Object.keys(candidate).some((key) => !allowed.has(key))
    || typeof candidate.id !== 'string' || !candidate.id.trim()
    || typeof candidate.title !== 'string' || !candidate.title.trim()
    || typeof candidate.receivedAt !== 'string' || !candidate.receivedAt.trim()
    || typeof candidate.registeredAt !== 'string' || !candidate.registeredAt.trim()
    || !Array.isArray(candidate.sourceRefs) || !candidate.sourceRefs.length) {
    throw new Error('后续通知必须包含 ID、标题、显式接收/登记时间和来源定位');
  }
  if (previous.some((notice) => notice.id === candidate.id)) throw new Error(`后续通知重复：${candidate.id}`);
  const sourceRefs = candidate.sourceRefs.map((ref) => {
    const source = record(ref, 'subsequentNotice.sourceRefs');
    if (typeof source.sourceId !== 'string' || !source.sourceId.trim()
      || typeof source.locator !== 'string' || !source.locator.trim()) throw new Error('后续通知来源必须包含 sourceId/locator');
    return {
      sourceId: source.sourceId, locator: source.locator,
      ...(typeof source.excerpt === 'string' ? { excerpt: source.excerpt } : {}),
    };
  });
  const open = procedure.proceduralDeadlines.filter((deadline) => deadline.responseClosureStatus === 'open');
  if (open.length) {
    throw new Error(`后续通知登记被未闭合期限阻止：${open.map((deadline) => deadline.id).join(', ')}；需明确完成或由当前精确答复送达回执关闭`);
  }
  return {
    id: candidate.id.trim(), title: candidate.title.trim(), receivedAt: candidate.receivedAt, registeredAt: candidate.registeredAt,
    sourceRefs, ...(typeof candidate.note === 'string' ? { note: candidate.note } : {}),
    contentRevision, lineageRevision,
  };
}

function makeOutput(
  request: IpCnEngineRequest,
  input: IpCnEngineInput,
  revision: number,
  claimRowDecisions: Readonly<Record<string, IpReviewDecision>> | undefined,
  contentRevision = 1,
  previousPatentHistory: readonly PatentReviewDecision[] = [],
  decisionHistory: IpCnCheckpoint['decisionHistory'] = [],
  history: IpCnLifecycleHistory = {},
): IpCnEngineOutput {
  const previousResponseDeliveries = history.patentResponseDeliveries ?? [];
  const subsequentNotices = history.patentSubsequentNotices ?? [];
  // First calculate the current subjects without new decisions so their actual fingerprints are authoritative.
  const baseCalculated = calculate(
    request.kind, input, claimRowDecisions, contentRevision, previousPatentHistory,
    previousResponseDeliveries, subsequentNotices,
  );
  const newPatentDecisions = request.operation === 'review' ? request.decisions.patentProcedure ?? [] : [];
  const baseProcedure = baseCalculated.result.kind === 'patent' ? baseCalculated.result.procedure : undefined;
  const patentDecisionHistory = validatePatentProcedureReview(
    baseProcedure, newPatentDecisions, previousPatentHistory, contentRevision, revision,
  );
  const newResponseDelivery = request.operation === 'review' && request.responseDelivery !== undefined
    ? responseDeliveryReceipt(request.responseDelivery, baseProcedure, history, revision)
    : undefined;
  if (newResponseDelivery && newPatentDecisions.length) {
    throw new Error('答复送达回执必须单独追加，不能同时改变 adopt/not-adopt 决定');
  }
  const responseDeliveries = newResponseDelivery
    ? [...previousResponseDeliveries, newResponseDelivery] : previousResponseDeliveries;
  const calculated = newPatentDecisions.length || newResponseDelivery
    ? calculate(
      request.kind, input, claimRowDecisions, contentRevision, patentDecisionHistory, responseDeliveries, subsequentNotices,
    )
    : baseCalculated;
  const metadata = workProduct(request);
  if (request.operation === 'deliver' && metadata.status === 'final') assertFinalDeliveryAllowed(calculated.qa, calculated.result);
  const sourceFingerprint = calculated.result.kind === 'patent' && calculated.result.procedure
    ? calculated.result.procedure.currentReview.sourceFingerprint
    : fingerprintSourceInput(input);
  const workbook = buildIpCnWorkbook(request.kind, calculated.result, calculated.qa, sourceFingerprint);
  const workProductMark = [
    `> 成果标记：${metadata.label}`,
    `> status=${metadata.status}；testOnly=${metadata.testOnly}；sourceFingerprint=${sourceFingerprint}`,
    '> 此处仅为交付计划，实际文件与发布状态只能来自宿主回执；从不对外提交。',
  ].join('\n');
  const report = {
    format: 'markdown' as const,
    content: insertIpReviewWorkProductMark(calculated.report.content, workProductMark),
  };
  const generationId = request.operation === 'deliver' ? request.delivery.generationId : '';
  if (request.operation === 'deliver' && !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(generationId)) {
    throw new Error('deliver 必须提供文件安全的 delivery.generationId');
  }
  if (request.operation === 'deliver' && preparations(history).some((item) => item.generationId === generationId)) {
    throw new Error(`delivery.generationId 已存在，不可覆盖或重复绑定：${generationId}`);
  }
  const base: Omit<IpCnEnginePayload, 'documentModel'> = {
    schemaVersion: 1,
    generatorVersion: IP_CN_GENERATOR_VERSION,
    kind: request.kind,
    revision,
    operation: request.operation,
    input,
    result: calculated.result,
    qa: calculated.qa,
    sources: calculated.qa.sources,
    report,
    workbook,
    workProduct: metadata,
    sourceFingerprint,
    disclaimer: IP_CN_DISCLAIMER,
    ...(history.publications?.length ? { publications: clone(history.publications) } : {}),
    ...(responseDeliveries.length ? { responseDeliveries: clone(responseDeliveries) } : {}),
    ...(newResponseDelivery ? { responseDelivery: clone(newResponseDelivery) } : {}),
    ...(subsequentNotices.length ? { subsequentNotices: clone(subsequentNotices) } : {}),
  };
  const output: IpCnEnginePayload = request.operation === 'deliver'
    ? { ...base, documentModel: documentModel(base, generationId) }
    : base;
  const nextDecisionHistory = request.operation === 'review'
    ? [...(decisionHistory ?? []), { lineageRevision: revision, contentRevision, decisions: clone(request.decisions) }]
    : decisionHistory;
  const previousPreparations = preparations(history);
  const deliveryPreparations = request.operation === 'deliver' && output.documentModel
    ? [...previousPreparations, clone(output.documentModel)] : previousPreparations;
  const checkpoint: IpCnCheckpoint = {
    schemaVersion: IP_CN_CHECKPOINT_VERSION,
    packId: IP_CN_PACK_ID,
    kind: request.kind,
    revision,
    contentRevision,
    input,
    ...(claimRowDecisions && Object.keys(claimRowDecisions).length
      ? { claimRowDecisions: clone(claimRowDecisions) }
      : {}),
    ...(patentDecisionHistory.length ? { patentDecisionHistory: clone(patentDecisionHistory) } : {}),
    ...(nextDecisionHistory?.length ? { decisionHistory: clone(nextDecisionHistory) } : {}),
    ...(deliveryPreparations.length ? { deliveryPreparations: clone(deliveryPreparations) } : {}),
    ...(history.publications?.length ? { publications: clone(history.publications) } : {}),
    ...(responseDeliveries.length ? { patentResponseDeliveries: clone(responseDeliveries) } : {}),
    ...(subsequentNotices.length ? { patentSubsequentNotices: clone(subsequentNotices) } : {}),
  };
  return cleanUndefined({
    output,
    checkpoint,
    warnings: calculated.qa.warnings.map((warning) => `${warning.sourceId ?? '来源'} / ${warning.code}: ${warning.message}`),
  });
}

function recordedPublicationOutput(checkpoint: IpCnCheckpoint): IpCnEngineOutput {
  const preparation = latestIpCnDeliveryPreparation(checkpoint);
  if (!preparation) throw new Error('发布历史缺少当前交付文档模型');
  const contentRevision = checkpoint.contentRevision ?? 1;
  const calculated = calculate(
    checkpoint.kind, checkpoint.input, checkpoint.claimRowDecisions, contentRevision, checkpoint.patentDecisionHistory ?? [],
    checkpoint.patentResponseDeliveries ?? [], checkpoint.patentSubsequentNotices ?? [],
  );
  const sourceFingerprint = calculated.result.kind === 'patent' && calculated.result.procedure
    ? calculated.result.procedure.currentReview.sourceFingerprint
    : fingerprintSourceInput(checkpoint.input);
  if (sourceFingerprint !== preparation.sourceFingerprint) throw new Error('发布记录时的来源指纹与当前原始输入不一致');
  const currentProcedure = calculated.result.kind === 'patent' ? calculated.result.procedure : undefined;
  if (currentProcedure && (!preparation.responseBinding
    || preparation.responseBinding.responseFingerprint !== currentProcedure.responseFingerprint
    || preparation.responseBinding.contentRevision !== contentRevision
    || preparation.responseBinding.adoptedAmendmentVersionId !== currentProcedure.currentResponseDelivery.adoptedAmendmentVersionId)) {
    throw new Error('发布记录的 generation 与当前精确答复 fingerprint/revision/采用版本不一致');
  }
  const output: IpCnEnginePayload = {
    schemaVersion: 1,
    generatorVersion: IP_CN_GENERATOR_VERSION,
    kind: checkpoint.kind,
    revision: checkpoint.revision,
    operation: 'deliver',
    input: checkpoint.input,
    result: calculated.result,
    qa: calculated.qa,
    sources: calculated.qa.sources,
    report: calculated.report,
    workbook: buildIpCnWorkbook(checkpoint.kind, calculated.result, calculated.qa, sourceFingerprint),
    workProduct: preparation.workProduct,
    sourceFingerprint,
    disclaimer: IP_CN_DISCLAIMER,
    documentModel: preparation,
    publications: clone(checkpoint.publications ?? []),
    publication: clone(checkpoint.publications!.at(-1)!),
    ...(checkpoint.patentResponseDeliveries?.length ? { responseDeliveries: clone(checkpoint.patentResponseDeliveries) } : {}),
    ...(checkpoint.patentSubsequentNotices?.length ? { subsequentNotices: clone(checkpoint.patentSubsequentNotices) } : {}),
  };
  return cleanUndefined({
    output,
    checkpoint,
    warnings: calculated.qa.warnings.map((warning) => `${warning.sourceId ?? '来源'} / ${warning.code}: ${warning.message}`),
  });
}

function preflightTrademark(raw: Record<string, unknown>, checkpoint?: IpCnCheckpoint): IpCnTrademarkPreflightOutput {
  if (checkpoint !== undefined) throw new Error('商标真实材料预检只接受全新的 run，不接受 checkpoint');
  const envelope = raw as unknown as IpCnTrademarkPreflightRequest;
  const request = record(envelope.engineRequest, 'engineRequest') as unknown as IpCnTrademarkPreflightRequest['engineRequest'];
  if (request.schemaVersion !== 1 || request.operation !== 'run' || request.kind !== 'trademark') {
    throw new Error('商标真实材料预检只接受 trademark 的全新 run；拒绝非 run 或 checkpoint');
  }
  if (!Array.isArray(envelope.frozenMaterials) || envelope.frozenMaterials.length < 2) {
    throw new Error('真实内容预检需要 host.material.freeze 返回左右真实材料；结构化 JSON 不能冒充内容预检');
  }
  const materials = new Map<string, Record<string, unknown>>();
  for (const value of envelope.frozenMaterials) {
    const material = record(value, 'frozenMaterials item');
    const sourceId = typeof material.sourceId === 'string' ? material.sourceId : '';
    if (!sourceId || materials.has(sourceId) || typeof material.path !== 'string' || !material.path
      || typeof material.originalPath !== 'string' || !material.originalPath
      || !Number.isSafeInteger(material.size) || Number(material.size) <= 0
      || typeof material.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(material.sha256)) {
      throw new Error('真实内容预检的冻结材料描述无效或重复');
    }
    materials.set(sourceId, material);
  }
  validateShape('trademark', request.input);
  const input = clone(request.input);
  for (const side of ['left', 'right'] as const) {
    const sign = record(input[side], `input.${side}`);
    if (!sign.image) throw new Error(`真实内容预检必须同时提供左右 PNG/JPEG：缺少 ${side}`);
    const image = record(sign.image, `input.${side}.image`);
    const source = record(image.source, `input.${side}.image.source`);
    const sourceId = typeof source.id === 'string' ? source.id : '';
    const material = materials.get(sourceId);
    if (!material) throw new Error(`真实内容预检的 ${side} 图样没有对应冻结材料`);
    if (!['image/png', 'image/jpeg'].includes(String(image.mimeType))
      || !Number.isSafeInteger(image.width) || Number(image.width) <= 0
      || !Number.isSafeInteger(image.height) || Number(image.height) <= 0
      || !Number.isSafeInteger(image.byteLength) || Number(image.byteLength) <= 0
      || typeof image.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(image.sha256)
      || typeof image.uri !== 'string' || !image.uri || typeof source.uri !== 'string' || !source.uri) {
      throw new Error(`真实内容预检的 ${side} 图样必须是 host.image.metadata 解码的真实 PNG/JPEG`);
    }
    if (material.sha256 !== image.sha256 || source.sha256 !== image.sha256
      || Number(material.size) !== Number(image.byteLength)) {
      throw new Error(`真实内容预检的 ${side} 图样元数据与冻结字节不一致`);
    }
  }
  const comparison = compareTrademarkSigns(input.left, input.right);
  const qa = runIpQa({ kind: 'trademark', result: comparison });
  const exactDescriptionCount = comparison.goodsRows.filter((row) => row.kind === 'exact-description').length;
  const sameClassIntersectionCount = comparison.goodsRows.length - exactDescriptionCount;
  const goodsStatus = exactDescriptionCount > 0 ? 'exact-description'
    : sameClassIntersectionCount > 0 ? 'same-class-intersection'
      : input.left.goods.length && input.right.goods.length ? 'no-comparable-same-class-version' : 'unknown';
  const quality = (side: 'left' | 'right'): IpCnTrademarkPreflightOutput['output']['sourceQuality']['left'] => {
    const counts: Record<string, number> = {};
    const sign = input[side];
    const sources = [...sign.sources, ...(sign.image ? [sign.image.source] : []), ...sign.goods.flatMap((item) => item.sources)];
    for (const source of sources) {
      if (['original', 'verified-copy', 'unverified-copy', 'ocr', 'manual', 'unknown'].includes(source.quality)) {
        counts[source.quality] = (counts[source.quality] ?? 0) + 1;
      }
    }
    return counts;
  };
  const image = (side: 'left' | 'right') => {
    const value = input[side].image!;
    return { mimeType: value.mimeType, width: value.width, height: value.height, byteLength: value.byteLength, sha256: value.sha256.toLowerCase() };
  };
  const issues = qa.issues.map((issue) => ({ code: issue.code, severity: issue.severity }));
  const warnings = qa.warnings.map((warning) => ({ code: warning.code }));
  return cleanUndefined({
    output: {
      currentStep: 'preflight' as const, preflightOnly: true as const, kind: 'trademark' as const, revision: 1 as const,
      text: { status: comparison.text.status },
      goods: {
        status: goodsStatus, leftItemCount: input.left.goods.length, rightItemCount: input.right.goods.length,
        comparisonRowCount: comparison.goodsRows.length, exactDescriptionCount, sameClassIntersectionCount,
      },
      images: { left: image('left'), right: image('right') },
      issues, warnings, sourceQuality: { left: quality('left'), right: quality('right') },
      counts: {
        issueCount: issues.length, warningCount: warnings.length,
        errorCount: issues.filter((issue) => issue.severity === 'error').length,
        warningIssueCount: issues.filter((issue) => issue.severity === 'warning').length,
        infoCount: issues.filter((issue) => issue.severity === 'info').length,
      },
      boundary: {
        imageSimilarity: 'not-performed' as const, confusionAssessment: 'not-performed' as const,
        legalConclusion: 'not-provided' as const, checkpointCreated: false as const,
        reportCreated: false as const, deliveryCreated: false as const, publicationCreated: false as const,
        externalSubmission: false as const,
      },
    },
    warnings: [...new Set([
      'TRADEMARK_PREFLIGHT_ONLY', ...issues.map((issue) => `ISSUE:${issue.code}`),
      ...warnings.map((warning) => `SOURCE_WARNING:${warning.code}`),
    ])].sort(),
  });
}

/**
 * QuickJS host API 1.0.0 entry. The operation is part of input because the sandbox invokes
 * run(input, checkpoint), not run(invocation). It is synchronous and uses no host objects.
 */
export function run(input: IpCnTrademarkPreflightRequest, checkpoint?: never): IpCnTrademarkPreflightOutput;
export function run(input: IpCnEngineRequest, checkpoint?: IpCnCheckpoint): PackEngineOutput;
export function run(input: IpCnEngineRequest | IpCnTrademarkPreflightRequest, checkpoint?: IpCnCheckpoint): PackEngineOutput {
  const raw = clone(record(input, 'input'));
  if (raw.action === IP_CN_TRADEMARK_PREFLIGHT_ACTION) return preflightTrademark(raw, checkpoint);
  if (raw.action === 'ip-cn-draft-filing') {
    const draftInput = record(raw.draft ?? raw.input ?? raw, 'draft');
    const draft = generateIpFilingDraft(draftInput as unknown as IpFilingDraftInput);
    return clone({
      output: draft,
      warnings: draft.qaIssues.map((item) => `ISSUE:${item.code}`),
    });
  }
  if (raw.action === 'ip-cn-draft-specification') {
    const specInput = record(raw.specification ?? raw.input ?? raw, 'specification');
    const spec = generatePatentSpecification(specInput as unknown as PatentSpecificationInput);
    return clone({
      output: spec,
      warnings: spec.supportAudit.enablementFindings,
    });
  }
  if (raw.action === 'ip-cn-patentability-check') {
    const patInput = record(raw.patentability ?? raw.input ?? raw, 'patentability');
    const pat = analyzePatentabilityThreeStep(patInput as unknown as PatentabilityAnalysisInput);
    return clone({
      output: pat,
      warnings: pat.noveltyRisk === 'high' ? ['NOVELTY_HIGH_RISK'] : pat.threeStepAnalysis.step3ObviousnessRisk === 'high' ? ['INVENTIVE_STEP_HIGH_RISK'] : [],
    });
  }
  if (raw.action === 'ip-cn-oa-response') {
    const oaInput = record(raw.oa ?? raw.input ?? raw, 'oa');
    const oa = generateOaResponse(oaInput as unknown as OaResponseInput);
    return clone({
      output: oa,
      warnings: [
        ...(oa.article33Passed ? [] : ['ARTICLE_33_OUT_OF_SCOPE_RISK']),
        ...oa.estoppelWarnings,
      ],
    });
  }
  if (raw.action === 'ip-cn-fto-analysis') {
    const ftoInput = record(raw.fto ?? raw.input ?? raw, 'fto');
    const fto = evaluateFtoInfringement(ftoInput as unknown as FtoInfringementInput);
    return clone({
      output: fto,
      warnings: fto.allElementsCovered ? [`FTO_RISK:${fto.riskLevel}`] : [],
    });
  }
  if (raw.action === 'ip-cn-portfolio-strategy') {
    const stratInput = record(raw.strategy ?? raw.input ?? raw, 'strategy');
    const strat = buildIpPortfolioStrategy(stratInput as unknown as IpPortfolioStrategyInput);
    return clone({
      output: strat,
      warnings: strat.moatScore < 60 ? ['IP_MOAT_SCORE_LOW'] : [],
    });
  }
  if (raw.action === 'ip-cn-prior-art-chart') {
    const chartInput = record(raw.chart ?? raw.input ?? raw, 'chart');
    const chart = buildPriorArtFeatureChart(chartInput as unknown as PriorArtChartInput);
    return clone({
      output: chart,
      warnings: chart.noveltyRisk === 'high' ? ['NOVELTY_HIGH_RISK'] : chart.combinationWarnings,
    });
  }
  if (raw.action === 'ip-cn-defense-matrix') {
    const defInput = record(raw.defense ?? raw.input ?? raw, 'defense');
    const ovEnv = raw.__rulepackOverlay && typeof raw.__rulepackOverlay === 'object' ? (raw.__rulepackOverlay as Record<string, unknown>) : undefined;
    const ov = ovEnv && ovEnv.payload && typeof ovEnv.payload === 'object' ? (ovEnv.payload as IpStandardsOverlayInput) : undefined;
    const mergedOv = ovEnv ? { ...(ov ?? {}), policyVersion: typeof ovEnv.policyVersion === 'string' ? ovEnv.policyVersion : ov?.policyVersion } : undefined;
    const defense = buildIpDefenseMatrix(defInput as unknown as DefenseMatrixInput, mergedOv);
    return clone({
      output: defense,
      warnings: defense.missingCoreClasses.length ? ['MISSING_CORE_TRADEMARK_CLASS'] : [],
    });
  }
  if (raw.action === 'ip-cn-infringement-pct') {
    const infInput = record(raw.infringement ?? raw.input ?? raw, 'infringement');
    const out = evaluateInfringementAndPct(infInput as unknown as InfringementAndPctInput);
    return clone({
      output: out,
      warnings: out.pctBilingualAudit?.issues.map((i) => i.code) ?? [],
    });
  }
  if (raw.action === 'ip-cn-claim-tree') {
    const treeInput = record(raw.claimTree ?? raw.input ?? raw, 'claimTree');
    const tree = buildClaimDependencyTree(treeInput as unknown as ClaimTreeInput);
    return clone({
      output: tree,
      warnings: tree.issues.map((i) => i.code),
    });
  }
  if (raw.action === 'ip-cn-global-timeline') {
    const tlInput = record(raw.timeline ?? raw.input ?? raw, 'timeline');
    const tl = buildGlobalFilingTimeline(tlInput as unknown as GlobalFilingInput);
    return clone({ output: tl, warnings: [] });
  }
  if (raw.action === 'ip-cn-claim-scope') {
    const scInput = record(raw.scope ?? raw.input ?? raw, 'scope');
    const sc = auditClaimScopeBreadth(scInput as unknown as ClaimScopeInput);
    return clone({
      output: sc,
      warnings: sc.amendedDelta?.direction === 'broadened-risk' ? ['ARTICLE_33_BROADENING_RISK'] : [],
    });
  }
  const request = raw as unknown as IpCnEngineRequest;
  if ((request as unknown as { action?: string }).action === 'record-publication') {
    const recorded = recordIpCnPublication(clone(record(checkpoint, 'checkpoint')) as unknown as IpCnCheckpoint, request);
    return recordedPublicationOutput(recorded) as IpCnEngineOutput;
  }
  if (request.schemaVersion !== 1) throw new Error('input.schemaVersion 必须为 1');
  if (!['patent', 'trademark', 'work'].includes(request.kind)) throw new Error('仅支持 patent、trademark、work');
  if (!['run', 'revise', 'review', 'deliver'].includes(request.operation)) throw new Error('不支持的 operation');

  if (request.operation === 'run') {
    if (checkpoint !== undefined) throw new Error('run 创建新 lineage，不接受既有 checkpoint；修订请使用 revise');
    const next = clone(request.input);
    return makeOutput(request, next, 1, undefined, 1) as IpCnEngineOutput;
  }

  const previous = requireCheckpoint(request, checkpoint);
  const contentRevision = previous.contentRevision ?? 1;
  positiveRevision(contentRevision, 'checkpoint.contentRevision');
  if (request.operation === 'revise') {
    const next = reviseInput(request.kind, previous.input, clone(request.input));
    let history: IpCnLifecycleHistory = previous;
    if (request.subsequentNotice !== undefined) {
      const current = calculate(
        previous.kind, previous.input, previous.claimRowDecisions, contentRevision, previous.patentDecisionHistory ?? [],
        previous.patentResponseDeliveries ?? [], previous.patentSubsequentNotices ?? [],
      );
      const notice = subsequentNotice(
        request.subsequentNotice, previous.patentSubsequentNotices ?? [],
        current.result.kind === 'patent' ? current.result.procedure : undefined,
        contentRevision + 1, previous.revision + 1,
      );
      history = { ...previous, patentSubsequentNotices: [...(previous.patentSubsequentNotices ?? []), notice] };
    }
    return makeOutput(
      request, next, previous.revision + 1, undefined, contentRevision + 1,
      previous.patentDecisionHistory ?? [], previous.decisionHistory ?? [], history,
    ) as IpCnEngineOutput;
  }
  if (request.operation === 'review') {
    const next = reviewInput(request.kind, previous.input, request.decisions, request.responseDelivery !== undefined);
    const rows = request.kind === 'patent'
      ? { ...(previous.claimRowDecisions ?? {}), ...(request.decisions.claimRows ?? {}) }
      : previous.claimRowDecisions;
    return makeOutput(
      request, next, previous.revision + 1, rows, contentRevision,
      previous.patentDecisionHistory ?? [], previous.decisionHistory ?? [], previous,
    ) as IpCnEngineOutput;
  }
  return makeOutput(
    request, previous.input, previous.revision, previous.claimRowDecisions, contentRevision,
    previous.patentDecisionHistory ?? [], previous.decisionHistory ?? [], previous,
  ) as IpCnEngineOutput;
}

declare global {
  // eslint-disable-next-line no-var
  var run: (input: IpCnEngineRequest, checkpoint?: IpCnCheckpoint) => PackEngineOutput;
}

globalThis.run = run;
