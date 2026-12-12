import type { IpCnEngineResult, IpCnKind, IpCnWorkbookCell, IpCnWorkbookModel } from '../../api';
import type { IpQaReport, PatentProcedureResult } from './types';

function sheet(
  name: string,
  columns: readonly string[],
  rows: readonly (readonly IpCnWorkbookCell[])[],
): IpCnWorkbookModel['sheets'][number] {
  return { name, columns, rows, stringAmountColumns: [] };
}

function procedureSheets(procedure: PatentProcedureResult): IpCnWorkbookModel['sheets'][number][] {
  const currentId = procedure.currentResponseDelivery.receiptId;
  const sheets = [
    sheet('答复与期限', ['类型', 'ID', '内容修订', '状态', 'generation', '采用版本', '关闭期限/来源'], [
      ...procedure.responseDeliveries.map((receipt): IpCnWorkbookCell[] => [
        'response-delivery', receipt.id, receipt.contentRevision,
        receipt.id === currentId ? 'current' : 'historical', receipt.generationId,
        receipt.adoptedAmendmentVersionId ?? 'none', receipt.closesDeadlineIds.join('|'),
      ]),
      ...procedure.proceduralDeadlines.map((deadline): IpCnWorkbookCell[] => [
        'deadline', deadline.id, procedure.currentReview.revision, deadline.responseClosureStatus,
        deadline.closedByResponseDeliveryId ?? null, null, deadline.resolvedSources.map((source) => `${source.sourceId}@${source.locator}#${source.sha256}`).join('|'),
      ]),
    ]),
    sheet('后续通知', ['ID', '标题', '内容修订', '接收时间', '登记时间', '来源'], procedure.subsequentNotices.map((notice) => [
      notice.id, notice.title, notice.contentRevision, notice.receivedAt, notice.registeredAt,
      notice.resolvedSources.map((source) => `${source.sourceId}@${source.locator}#${source.sha256}`).join('|'),
    ])),
  ];
  const restorationDeadlines = procedure.proceduralDeadlines.filter((deadline) => deadline.status === 'missed' || deadline.restoration);
  if (restorationDeadlines.length) {
    sheets.push(sheet('权利恢复', [
      '期限 ID', '原期限状态', '恢复 outcome', 'requestedAt', 'requestDueAt（人工可选）', 'outcomeAt',
      '恢复来源', '回执引用', '说明', 'final 恢复阻断',
    ], restorationDeadlines.map((deadline): IpCnWorkbookCell[] => {
      const restoration = deadline.restoration;
      const notGranted = procedure.currentReview.finalDeliveryBlockers.includes(`RESTORATION_NOT_GRANTED:${deadline.id}`);
      return [
        deadline.id, deadline.status, restoration?.outcome ?? 'not-requested',
        restoration?.resolvedRequestedAt.date.raw ?? null, restoration?.resolvedRequestDueAt.date.raw ?? null,
        restoration?.resolvedOutcomeAt.date.raw ?? null,
        restoration?.resolvedSources.map((source) => `${source.sourceId}@${source.locator}#${source.sha256}`).join('|') ?? null,
        restoration?.receiptReference ?? null, restoration?.note ?? null, notGranted ? `RESTORATION_NOT_GRANTED:${deadline.id}` : null,
      ];
    })));
  }
  return sheets;
}

/** Pure host-renderable rows only; no XLSX bytes, fake hash, file path or publication claim. */
export function buildIpCnWorkbook(
  kind: IpCnKind,
  result: IpCnEngineResult,
  qa: IpQaReport,
  sourceFingerprint: string,
): IpCnWorkbookModel {
  const procedure = result.kind === 'patent' ? result.procedure : undefined;
  const summary = sheet('核查摘要', ['字段', '值'], [
    ['kind', kind], ['sourceFingerprint', sourceFingerprint], ['issueCount', qa.issues.length],
    ['warningCount', qa.warnings.length], ['pendingReviewCount', qa.pendingReviewCount],
    ['contentRevision', procedure?.currentReview.revision ?? null],
    ['responseFingerprint', procedure?.responseFingerprint ?? null],
    ['responseDeliveryStatus', procedure?.currentResponseDelivery.status ?? null],
    ['adoptedAmendmentVersionId', procedure?.currentResponseDelivery.adoptedAmendmentVersionId ?? null],
    ['unclosedResponseDeadlineIds', procedure?.currentReview.unclosedResponseDeadlineIds.join('|') ?? null],
    ['imageSimilarity', kind === 'trademark' ? 'not-performed' : null],
    ['legalConclusion', 'not-provided'], ['externalSubmissionByPack', false],
  ]);
  const qaSheet = sheet('QA', ['代码', '级别', '状态', '内容修订', 'fingerprint'], qa.issues.map((issue) => {
    const current = issue as typeof issue & { status?: string; revision?: number; fingerprint?: string };
    return [issue.code, issue.severity, current.status ?? null, current.revision ?? null, current.fingerprint ?? null];
  }));
  const domain = result.kind === 'trademark'
    ? [sheet('商标比较', ['项目', '状态/数量'], [
      ['text', result.text.status], ['goodsRows', result.goodsRows.length],
      ['exactDescriptionRows', result.goodsRows.filter((row) => row.kind === 'exact-description').length],
      ['sameClassIntersectionRows', result.goodsRows.filter((row) => row.kind === 'same-class-intersection').length],
      ['leftImageSha256', result.left.image?.sha256 ?? null], ['rightImageSha256', result.right.image?.sha256 ?? null],
    ])]
    : result.kind === 'work'
      ? [sheet('作品时间线', ['事件 ID', '类型', '日期精度', '可排序'], result.entries.map((entry) => [
        entry.event.id, entry.event.kind, entry.occurredAt.precision, entry.occurredAt.orderable,
      ]))]
      : [sheet('专利对照', ['行 ID', '状态', '材料 ID', '复核状态'], result.rows.map((row) => [
        row.id, row.status, row.materialId, row.review.status,
      ]))];
  return {
    format: 'xlsx', artifactStage: 'plan-only-no-file-created',
    sheets: [summary, qaSheet, ...domain, ...(procedure ? procedureSheets(procedure) : [])],
  };
}
