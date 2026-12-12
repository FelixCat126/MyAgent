import { buildEvidenceGraph } from '../evidenceGraph/graph';
import type {
  CoverageGap,
  EvidenceConflict,
  InvalidCitation,
} from '../evidenceGraph/types';
import type { Matter } from '../matters/types';
import type {
  LegalIntakeResult,
  LegalReviewDecision,
  LegalSourceDocument,
  LegalSourceRef,
} from '../legalIntake/types';
import { getReviewDecision } from '../redline/reviewStore';
import { professionalPackDeliveryRejected } from '../packs/taskProjection';
import type { RedlineChange } from '../redline/types';
import type { RuntimeTask } from '../runtime/api';
import type {
  AggregateReviewItemsInput,
  PendingMcpCall,
  RedlineReportSource,
  ReviewAction,
  ReviewItem,
  ReviewItemFilters,
  ReviewItemStatus,
  ReviewItemType,
  ReviewMatter,
  ReviewReadReceipt,
  ReviewSeverity,
  ReviewSource,
} from './types';
import { isReviewItemPending } from './types';

const REVIEWABLE_TASK_STATUSES = new Set<RuntimeTask['status']>([
  'awaiting_action',
  'failed',
  'interrupted',
]);

const severityWeight: Record<ReviewSeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
};

function action(
  id: ReviewAction['id'],
  label: string,
  kind: ReviewAction['kind'],
  consequence: string,
): ReviewAction {
  return { id, label, kind, consequence };
}

const readAction = action(
  'mark-read',
  '标记为已阅读',
  'read',
  '只记录阅读回执，不批准、不解决、不改变来源状态。',
);

const retryAction = action(
  'retry',
  '重试 / 继续',
  'write',
  '将调用 runtimeRetryTask，可能重新执行任务及其写操作。',
);
const cancelAction = action(
  'cancel',
  '取消任务',
  'write',
  '将调用 runtimeCancelTask；Runtime 会按当前任务状态决定能否停止，不会删除任务记录。',
);
const approveEventAction = action(
  'approve',
  '批准并执行本次事件动作',
  'write',
  '将调用 runtimeRetryTask，仅继续这个 event-action；后续通知或任务会真实执行。',
);
const rejectEventAction = action(
  'reject',
  '拒绝本次事件动作',
  'write',
  '将调用 runtimeCancelTask，仅取消这个 event-action，不修改事件规则。',
);
const approveMcpAction = action(
  'approve',
  '批准并执行本次 MCP 调用',
  'write',
  '将调用 runtimeApproveMcpCall，外部工具可能真实写入、修改或删除外部数据。',
);
const rejectMcpAction = action(
  'reject',
  '拒绝本次 MCP 调用',
  'write',
  '将调用 runtimeCancelMcpCall，仅拒绝这次授权，不禁用连接或工具。',
);
const approveProfessionalAction = action(
  'approve',
  '批准当前职业包复核结果',
  'decision',
  '将调用 professionalPackReview，绑定当前 reviewId、步骤和指纹；批准只针对当前版本。',
);
const rejectProfessionalAction = action(
  'reject',
  '驳回当前职业包复核结果',
  'decision',
  '将调用 professionalPackReview 保存驳回和理由；不会删除来源或自动交付成果。',
);
const acceptRedlineAction = action(
  'accept',
  '人工接受此变化',
  'decision',
  '将通过 useRedlineReviewStore.setDecision 持久化 accepted；不会改写文档或 Word 修订标记。',
);
const rejectRedlineAction = action(
  'reject',
  '人工拒绝此变化',
  'decision',
  '将通过 useRedlineReviewStore.setDecision 持久化 rejected；不会改写文档或删除变化。',
);
const reviewEvidenceAction = action(
  'mark-reviewed',
  '标记人工已复核',
  'decision',
  '只持久化人工复核决定和理由；证据、引用、冲突及覆盖缺口保持不变，不代表问题已解决。',
);
const reviewLegalAction = action(
  'mark-reviewed',
  '标记人工已复核',
  'decision',
  '将调用 legalIntakeReview，仅保存此项的人工复核决定和理由；原始材料、矛盾、缺口及成果不会被自动修改。',
);
const rejectLegalAction = action(
  'reject',
  '驳回此复核项',
  'decision',
  '将调用 legalIntakeReview，仅保存此项的人工驳回决定和理由；不会删除来源、认定事实或自动批准交付。',
);

function stableId(prefix: string, ...parts: string[]): string {
  return [prefix, ...parts].map((part) => encodeURIComponent(part)).join(':');
}

function checkpointString(task: RuntimeTask, key: string): string | undefined {
  const value = task.checkpoint?.[key];
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function taskMatterId(task: RuntimeTask): string | undefined {
  return task.workspaceId
    ?? checkpointString(task, 'workspaceId')
    ?? checkpointString(task, 'matterId')
    ?? task.projectId;
}

function makeMatter(
  id: string | undefined,
  matters: readonly Matter[],
  explicitTitle?: string,
): ReviewMatter {
  if (!id) return { id: null, title: explicitTitle ?? '未关联事项' };
  return {
    id,
    title: explicitTitle ?? matters.find((matter) => matter.id === id)?.title ?? id,
  };
}

function withReadReceipt(
  item: Omit<ReviewItem, 'readAt'>,
  receipts: Readonly<Record<string, ReviewReadReceipt>>,
): ReviewItem {
  const receipt = receipts[item.id];
  return {
    ...item,
    actions: receipt ? item.actions : [...item.actions, readAction],
    ...(receipt ? { readAt: receipt.readAt } : {}),
  };
}

function runtimeStatus(status: RuntimeTask['status']): ReviewItemStatus {
  if (status === 'failed') return 'failed';
  if (status === 'interrupted') return 'interrupted';
  if (status === 'completed') return 'completed';
  if (status === 'cancelled') return 'cancelled';
  return 'pending';
}

function taskSeverity(task: RuntimeTask): ReviewSeverity {
  if (task.status === 'failed') return 'high';
  if (task.status === 'awaiting_action') return 'high';
  return 'medium';
}

function professionalReview(task: RuntimeTask): { reviewId: string; stepId: string; fingerprint: string } | undefined {
  const value = task.checkpoint?.pendingReview;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.reviewId !== 'string' || !candidate.reviewId
    || typeof candidate.stepId !== 'string' || !candidate.stepId
    || typeof candidate.fingerprint !== 'string' || !/^[a-f0-9]{64}$/i.test(candidate.fingerprint)) return undefined;
  return { reviewId: candidate.reviewId, stepId: candidate.stepId, fingerprint: candidate.fingerprint };
}

function runtimeItems(input: AggregateReviewItemsInput): ReviewItem[] {
  const snapshot = input.runtime;
  const matters = input.matters ?? [];
  const receipts = input.readReceipts ?? {};
  const rules = new Map((snapshot?.eventRules ?? []).map((rule) => [rule.id, rule]));
  const items: ReviewItem[] = [];
  for (const task of snapshot?.tasks ?? []) {
    if (!REVIEWABLE_TASK_STATUSES.has(task.status)) continue;
    const pendingProfessional = task.kind === 'professional-pack' && task.status === 'awaiting_action'
      ? professionalReview(task) : undefined;
    if (pendingProfessional) {
      items.push(withReadReceipt({
        id: stableId('professional-pack', task.id, pendingProfessional.reviewId),
        matter: makeMatter(taskMatterId(task), matters),
        type: 'professional-pack',
        severity: 'high',
        status: 'pending',
        source: {
          kind: 'professional-pack', id: task.id,
          label: `职业包 · ${task.origin?.packId ?? '未知'} · ${pendingProfessional.stepId}`,
          task, review: pendingProfessional,
        },
        createdAt: task.createdAt,
        title: task.title,
        detail: task.error || `需要复核步骤 ${pendingProfessional.stepId} 的当前输入与输出；复核绑定精确发布版本。`,
        consequence: '批准或驳回都会记录人工决定与理由；旧版本、来源和历史成果保持不变。',
        actions: [approveProfessionalAction, rejectProfessionalAction],
        sourceDecision: 'pending',
      }, receipts));
      continue;
    }
    const eventAction = task.kind === 'event-action';
    const terminalProfessionalRejection = task.kind === 'professional-pack' && professionalPackDeliveryRejected(task);
    const ruleId = checkpointString(task, 'ruleId');
    const rule = ruleId ? rules.get(ruleId) : undefined;
    const type = eventAction ? 'event-action' : 'runtime';
    const awaiting = task.status === 'awaiting_action';
    const actions = terminalProfessionalRejection ? [] : eventAction && awaiting
      ? [approveEventAction, rejectEventAction]
      : [retryAction, cancelAction];
    const sourceLabel = eventAction
      ? `事件动作 · ${rule?.name ?? ruleId ?? task.id}`
      : `Runtime · ${task.kind} · ${task.id}`;
    const consequence = terminalProfessionalRejection
      ? '本次交付已人工驳回，不能普通重试；请回到已完成 revision 明确创建新交付或修订。'
      : eventAction && awaiting
      ? '批准后只执行这一次事件动作；拒绝只取消本次动作，不会关闭规则。'
      : task.status === 'failed'
        ? '重试可能再次产生副作用；取消请求不会删除失败记录或已产生的文件。'
        : task.status === 'interrupted'
          ? '继续会从已保存检查点恢复，可能再次执行任务；取消不会清除检查点。'
          : '继续会恢复当前等待任务；取消会请求停止当前任务，不删除执行记录。';
    items.push(withReadReceipt({
      id: stableId(eventAction ? 'event-action' : 'runtime', task.id),
      matter: makeMatter(taskMatterId(task), matters),
      type,
      severity: taskSeverity(task),
      status: runtimeStatus(task.status),
      source: eventAction
        ? { kind: 'event-action', id: task.id, label: sourceLabel, task }
        : { kind: 'runtime', id: task.id, label: sourceLabel, task },
      createdAt: task.createdAt,
      title: task.title,
      detail: task.error || task.prompt || (eventAction ? `规则：${rule?.name ?? ruleId ?? '未知规则'}` : ''),
      consequence,
      actions,
      sourceDecision: task.status,
    }, receipts));
  }
  return items;
}

function mcpMatterId(call: PendingMcpCall, input: AggregateReviewItemsInput): string | undefined {
  const explicit = input.mcpMatterIds?.[call.id];
  if (explicit) return explicit;
  for (const key of ['matterId', 'workspaceId', 'projectId']) {
    const value = call.args[key];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return undefined;
}

function mcpItems(input: AggregateReviewItemsInput): ReviewItem[] {
  const matters = input.matters ?? [];
  const receipts = input.readReceipts ?? {};
  const connections = new Map((input.runtime?.connections ?? []).map((connection) => [connection.id, connection]));
  return (input.runtime?.pendingMcpCalls ?? []).map((call) => {
    const connectionName = connections.get(call.connectionId)?.name ?? call.connectionId;
    let args = '';
    try { args = JSON.stringify(call.args, null, 2); } catch { args = String(call.args); }
    return withReadReceipt({
      id: stableId('mcp', call.id),
      matter: makeMatter(mcpMatterId(call, input), matters),
      type: 'mcp',
      severity: 'critical',
      status: 'pending',
      source: {
        kind: 'mcp',
        id: call.id,
        label: `MCP · ${connectionName} · ${call.tool}`,
        call,
      },
      /** Runtime exposes an expiry but no creation timestamp; never invent one. */
      createdAt: 0,
      title: `外部工具调用：${call.tool}`,
      detail: `${args}\n授权过期时间：${new Date(call.expiresAt).toLocaleString()}`,
      consequence: '批准会真实执行这一次外部工具调用，可能修改外部数据；拒绝只消费本次授权。',
      actions: [approveMcpAction, rejectMcpAction],
      sourceDecision: 'pending',
    }, receipts);
  });
}

function normalizeRedlineSource(
  input: NonNullable<AggregateReviewItemsInput['redlineReports']>[number],
): RedlineReportSource {
  if ('report' in input) return input;
  return { report: input };
}

function redlineDetail(change: RedlineChange): string {
  const left = change.left?.value ?? '—';
  const right = change.right?.value ?? '—';
  return `V${change.fromVersionIndex + 1} → V${change.toVersionIndex + 1}\n旧值：${left}\n新值：${right}`;
}

function redlineItems(input: AggregateReviewItemsInput): ReviewItem[] {
  const matters = input.matters ?? [];
  const receipts = input.readReceipts ?? {};
  const items: ReviewItem[] = [];
  for (const raw of input.redlineReports ?? []) {
    const { report, matterId, matterTitle } = normalizeRedlineSource(raw);
    const decisions = input.redlineDecisions?.[report.id];
    for (const change of report.changes) {
      const decision = getReviewDecision(decisions, change.id);
      /** The review center aggregates pending redline changes only. */
      if (decision.status !== 'pending') continue;
      items.push(withReadReceipt({
        id: stableId('redline', report.id, change.id),
        matter: makeMatter(matterId, matters, matterTitle),
        type: 'redline',
        severity: change.changeType === 'deleted' || change.reverted ? 'high' : 'medium',
        status: 'pending',
        source: {
          kind: 'redline',
          id: change.id,
          label: `红线报告 · ${report.id}`,
          report,
          change,
        },
        /** Redline reports have no creation timestamp in their public contract. */
        createdAt: 0,
        title: change.label,
        detail: redlineDetail(change),
        consequence: '接受或拒绝只保存人工审查决定，不会自动修改原文档，也不会伪造 Word tracked changes。',
        actions: [acceptRedlineAction, rejectRedlineAction],
        sourceDecision: decision.status,
      }, receipts));
    }
  }
  return items;
}

function evidenceItems(input: AggregateReviewItemsInput): ReviewItem[] {
  const graph = input.evidenceGraph ?? buildEvidenceGraph(input.evidenceBundles ?? []);
  const matters = input.matters ?? [];
  const receipts = input.readReceipts ?? {};
  const decisions = input.evidenceDecisions ?? {};
  const bundles = new Map((input.evidenceBundles ?? []).map((bundle) => [bundle.id, bundle]));
  const items: ReviewItem[] = [];

  const add = (
    kind: 'citation' | 'conflict' | 'coverage',
    issue: InvalidCitation | EvidenceConflict | CoverageGap,
    title: string,
    detail: string,
    severity: ReviewSeverity,
    consequence: string,
  ): void => {
    const type = kind === 'citation'
      ? 'evidence-citation'
      : kind === 'conflict'
        ? 'evidence-conflict'
        : 'evidence-coverage';
    const id = stableId(kind, issue.bundleId, issue.id);
    const reviewed = decisions[id]?.status === 'reviewed';
    const bundle = bundles.get(issue.bundleId);
    items.push(withReadReceipt({
      id,
      matter: makeMatter(issue.matterId ?? bundle?.matterId, matters),
      type,
      severity,
      status: reviewed ? 'reviewed' : 'pending',
      source: {
        kind: 'evidence',
        id: issue.id,
        label: `EvidenceGraph · ${issue.bundleId}`,
        bundleId: issue.bundleId,
        issueId: issue.id,
      },
      createdAt: bundle?.createdAt ?? 0,
      title,
      detail,
      consequence,
      actions: reviewed ? [] : [reviewEvidenceAction],
      sourceDecision: reviewed ? 'reviewed' : 'pending',
    }, receipts));
  };

  for (const citation of graph.invalidCitations) {
    add(
      'citation',
      citation,
      `无效引用：${citation.reference || '(missing ref)'}`,
      `${citation.claimText}\n${citation.reason} · ${citation.detail}`,
      'high',
      '人工复核不会修复引用或将声明变成已核验；无效引用仍保留在 EvidenceGraph 中。',
    );
  }
  for (const conflict of graph.conflicts) {
    add(
      'conflict',
      conflict,
      `证据冲突：${conflict.description}`,
      `${conflict.kind}\n声明：${conflict.claimIds.join(', ') || '无'}\n来源：${conflict.sourceIds.join(', ') || '无'}`,
      'high',
      '人工复核不会选择胜出来源、消除冲突或修改任何证据；冲突仍需实质处理。',
    );
  }
  for (const gap of graph.coverage) {
    add(
      'coverage',
      gap,
      `覆盖缺口：${gap.subject}`,
      `${gap.status} · ${gap.reason}\n关联声明：${gap.claimIds.join(', ') || '无'}`,
      gap.status === 'missing' ? 'high' : 'medium',
      '人工复核不会补齐调查范围或把缺口标记为已覆盖；覆盖记录保持原样。',
    );
  }
  return items;
}

type LegalIntakeReviewSource = Extract<ReviewSource, { kind: 'legal-intake' }>;
type LegalReviewCategory =
  | 'contradiction'
  | 'missing-item'
  | 'pleading-issue'
  | 'ocr'
  | 'rejected-source'
  | 'duplicate';

interface LegalReviewItemSpec {
  category: LegalReviewCategory;
  type: ReviewItemType;
  itemId: string;
  severity: ReviewSeverity;
  title: string;
  detail: string;
  field?: LegalIntakeReviewSource['field'];
  document?: LegalSourceDocument;
  sourceRefs?: LegalSourceRef[];
}

const LEGAL_REVIEW_CONSEQUENCE = '确认已复核或驳回只持久化人工决定和理由，不修改原始材料、不消除矛盾或缺口、不认定事实，也不自动批准交付；修改成果须另行发起修订。';

function completedLegalResult(task: RuntimeTask): LegalIntakeResult | undefined {
  if (task.status !== 'completed' || (task.kind !== 'legal-intake' && task.kind !== 'legal-intake-revision')) return undefined;
  if (!task.result || typeof task.result !== 'object' || Array.isArray(task.result)) return undefined;
  const result = task.result as Partial<LegalIntakeResult>;
  if (!result.matter || typeof result.matter !== 'object' || !result.pleading || typeof result.pleading !== 'object') return undefined;
  return result as LegalIntakeResult;
}

function legalDocumentRef(document: LegalSourceDocument, locator = '原始材料'): LegalSourceRef {
  return {
    documentId: document.id,
    path: document.path,
    locator,
    excerpt: document.text.slice(0, 500) || document.name,
    ...(document.sourceUrl ? { url: document.sourceUrl } : {}),
  };
}

function sourceRefDetail(refs: readonly LegalSourceRef[]): string {
  if (!refs.length) return '';
  return refs.map((ref) => `来源：${ref.locator} · ${ref.path}\n原摘录：${ref.excerpt}`).join('\n');
}

function latestLegalDecision(
  decisions: readonly LegalReviewDecision[],
  reviewItemId: string,
  businessItemId: string,
): LegalReviewDecision | undefined {
  let latest: LegalReviewDecision | undefined;
  for (const decision of decisions) {
    if (decision.itemId !== reviewItemId && decision.itemId !== businessItemId) continue;
    if (decision.decision !== 'reviewed' && decision.decision !== 'rejected') continue;
    if (!latest || decision.decidedAt >= latest.decidedAt) latest = decision;
  }
  return latest;
}

function legalIntakeItems(input: AggregateReviewItemsInput): ReviewItem[] {
  const matters = input.matters ?? [];
  const receipts = input.readReceipts ?? {};
  const items: ReviewItem[] = [];

  for (const task of input.runtime?.tasks ?? []) {
    const result = completedLegalResult(task);
    if (!result) continue;
    const documents = Array.isArray(result.matter.sources) ? result.matter.sources : [];
    const documentsById = new Map(documents.map((document) => [document.id, document]));
    const decisions = Array.isArray(result.reviewDecisions) ? result.reviewDecisions : [];
    const label = `${task.kind === 'legal-intake-revision' ? '法律材料修订' : '法律材料受理'} · ${result.matter.title} · ${task.id}`;
    const matterId = taskMatterId(task);
    const registeredMatter = matters.find((candidate) => candidate.id === matterId);
    const matter = makeMatter(matterId, matters, registeredMatter ? undefined : result.matter.title);

    const add = (spec: LegalReviewItemSpec): void => {
      const id = stableId('legal-intake', task.id, spec.category, spec.itemId);
      const decision = latestLegalDecision(decisions, id, spec.itemId);
      const primaryDocument = spec.sourceRefs?.length
        ? documentsById.get(spec.sourceRefs[0].documentId)
        : undefined;
      items.push(withReadReceipt({
        id,
        matter,
        type: spec.type,
        severity: spec.severity,
        status: decision?.decision ?? 'pending',
        source: {
          kind: 'legal-intake',
          id: spec.itemId,
          label,
          taskId: task.id,
          itemId: spec.itemId,
          ...(spec.field ? { field: spec.field } : {}),
          ...(spec.document ?? primaryDocument ? { document: spec.document ?? primaryDocument! } : {}),
          ...(spec.sourceRefs ? { sourceRefs: spec.sourceRefs } : {}),
        },
        createdAt: task.createdAt,
        title: spec.title,
        detail: spec.detail,
        consequence: LEGAL_REVIEW_CONSEQUENCE,
        actions: decision ? [] : [reviewLegalAction, rejectLegalAction],
        sourceDecision: decision?.decision ?? 'pending',
      }, receipts));
    };

    const contradictions = Array.isArray(result.matter.contradictions) ? result.matter.contradictions : [];
    for (const contradiction of contradictions) {
      add({
        category: 'contradiction',
        type: 'legal-contradiction',
        itemId: contradiction.id,
        severity: contradiction.severity === 'error' ? 'high' : 'medium',
        title: `法律材料矛盾：${contradiction.message}`,
        detail: [`类型：${contradiction.kind} · ${contradiction.severity}`, sourceRefDetail(contradiction.sourceRefs)].filter(Boolean).join('\n'),
        sourceRefs: contradiction.sourceRefs,
      });
    }

    const missingItems = Array.isArray(result.matter.missingItems) ? result.matter.missingItems : [];
    const seenMissing = new Set<string>();
    for (const missingItem of missingItems) {
      if (typeof missingItem !== 'string' || !missingItem.trim() || seenMissing.has(missingItem)) continue;
      seenMissing.add(missingItem);
      add({
        category: 'missing-item',
        type: 'legal-missing-item',
        itemId: `missing-${stableId('text', missingItem)}`,
        severity: 'medium',
        title: `待补充或确认：${missingItem}`,
        detail: missingItem,
      });
    }

    const pleadingFields = Array.isArray(result.pleading.fields) ? result.pleading.fields : [];
    const pleadingIssues = Array.isArray(result.pleading.issues) ? result.pleading.issues : [];
    for (const issue of pleadingIssues) {
      const field = issue.fieldId ? pleadingFields.find((candidate) => candidate.id === issue.fieldId) : undefined;
      add({
        category: 'pleading-issue',
        type: 'legal-pleading-issue',
        itemId: `pleading-${issue.fieldId ?? 'general'}-${issue.code}-${stableId('text', issue.message)}`,
        severity: issue.severity === 'error' ? 'high' : 'medium',
        title: `起诉状质检：${field?.label ?? issue.fieldId ?? issue.code}`,
        detail: [`${issue.code} · ${issue.severity}\n${issue.message}`, field ? `栏目：${field.id}\n当前值：${field.value}` : '', field ? sourceRefDetail(field.sourceRefs) : ''].filter(Boolean).join('\n'),
        ...(field ? { field, sourceRefs: field.sourceRefs } : {}),
      });
    }

    for (const document of documents) {
      const pages = Array.isArray(document.ocrPages) ? document.ocrPages : [];
      for (const page of pages) {
        const failed = page.method === 'failed';
        const lowConfidence = page.method === 'ocr' && (
          (typeof page.confidence === 'number' && Number.isFinite(page.confidence) && page.confidence < 60)
          || /低|low/i.test(page.warning ?? '')
        );
        if (!failed && !lowConfidence) continue;
        const sourceRefs = [legalDocumentRef(document, `第 ${page.page} 页 OCR`)];
        add({
          category: 'ocr',
          type: 'legal-ocr',
          itemId: `${document.id}:page:${page.page}`,
          severity: failed ? 'high' : 'medium',
          title: `OCR 第 ${page.page} 页${failed ? '识别失败' : '置信度较低'}：${document.name}`,
          detail: [`材料：${document.name} · ${document.mime}`, `页码：${page.page} · 方法：${page.method}${page.confidence !== undefined ? ` · 置信度 ${page.confidence}%` : ''}`, page.warning ?? '', page.error ?? '', sourceRefDetail(sourceRefs)].filter(Boolean).join('\n'),
          document,
          sourceRefs,
        });
      }

      if (document.duplicateOf) {
        const original = documentsById.get(document.duplicateOf);
        const sourceRefs = [legalDocumentRef(document, '完全重复材料'), ...(original ? [legalDocumentRef(original, '首次保留材料')] : [])];
        add({
          category: 'duplicate',
          type: 'legal-duplicate',
          itemId: document.id,
          severity: 'medium',
          title: `完全重复材料：${document.name}`,
          detail: [`与材料 ${original?.name ?? document.duplicateOf}（${document.duplicateOf}）内容完全重复。`, `SHA-256：${document.sha256}`, '重复记录保留用于审计，不应重复计入交付或损失。', sourceRefDetail(sourceRefs)].filter(Boolean).join('\n'),
          document,
          sourceRefs,
        });
      }
    }

    const rejectedSources = Array.isArray(result.rejectedSources) ? result.rejectedSources : [];
    for (const rejected of rejectedSources) {
      const sourceRefs = [{ documentId: rejected.id, path: rejected.path, locator: '材料受理', excerpt: rejected.error }];
      add({
        category: 'rejected-source',
        type: 'legal-rejected-source',
        itemId: rejected.id,
        severity: 'high',
        title: `材料受理失败：${rejected.name}`,
        detail: [`路径：${rejected.path}`, `失败原因：${rejected.error}`, sourceRefDetail(sourceRefs)].join('\n'),
        sourceRefs,
      });
    }
  }
  return items;
}

/** Read-only aggregation across runtime, approvals, legal intake, redline and evidence sources. */
export function aggregateReviewItems(input: AggregateReviewItemsInput): ReviewItem[] {
  return [
    ...runtimeItems(input),
    ...mcpItems(input),
    ...legalIntakeItems(input),
    ...redlineItems(input),
    ...evidenceItems(input),
  ].sort((left, right) => (
    right.createdAt - left.createdAt
    || severityWeight[left.severity] - severityWeight[right.severity]
    || left.id.localeCompare(right.id)
  ));
}

export function filterReviewItems(
  items: readonly ReviewItem[],
  filters: ReviewItemFilters,
): ReviewItem[] {
  return items.filter((item) => {
    if (filters.matterId != null && item.matter.id !== filters.matterId) return false;
    if (filters.type && filters.type !== 'all' && item.type !== filters.type) return false;
    if (filters.severity && filters.severity !== 'all' && item.severity !== filters.severity) return false;
    if (filters.pendingOnly && !isReviewItemPending(item)) return false;
    return true;
  });
}
