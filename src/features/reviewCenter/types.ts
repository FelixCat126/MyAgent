import type { EvidenceBundle, EvidenceGraph } from '../evidenceGraph/types';
import type {
  LegalIntakeAPI,
  LegalSourceDocument,
  LegalSourceRef,
  SourcedField,
} from '../legalIntake/types';
import type { Matter } from '../matters/types';
import type { ProfessionalPackRendererAPI } from '../packs/api';
import type {
  McpCallResult,
  RuntimeAPI,
  RuntimeSnapshot,
  RuntimeTask,
} from '../runtime/api';
import type {
  RedlineChange,
  RedlineReport,
  ReviewDecisionsByReport,
  ReviewStatus,
} from '../redline/types';

export type PendingMcpCall = NonNullable<McpCallResult['authorizationRequired']>;

export type ReviewItemType =
  | 'runtime'
  | 'professional-pack'
  | 'event-action'
  | 'mcp'
  | 'redline'
  | 'evidence-citation'
  | 'evidence-conflict'
  | 'evidence-coverage'
  | 'legal-contradiction'
  | 'legal-missing-item'
  | 'legal-pleading-issue'
  | 'legal-ocr'
  | 'legal-rejected-source'
  | 'legal-duplicate';

export type ReviewSeverity = 'critical' | 'high' | 'medium' | 'low';

export type ReviewItemStatus =
  | 'pending'
  | 'failed'
  | 'interrupted'
  | 'approved'
  | 'accepted'
  | 'rejected'
  | 'reviewed'
  | 'completed'
  | 'cancelled';

export type ReviewActionId =
  | 'retry'
  | 'cancel'
  | 'approve'
  | 'reject'
  | 'accept'
  | 'mark-reviewed'
  | 'mark-read';

export interface ReviewMatter {
  id: string | null;
  title: string;
}

export type ReviewSource =
  | {
      kind: 'runtime';
      id: string;
      label: string;
      task: RuntimeTask;
    }
  | {
      kind: 'professional-pack';
      id: string;
      label: string;
      task: RuntimeTask;
      review: { reviewId: string; stepId: string; fingerprint: string };
    }
  | {
      kind: 'event-action';
      id: string;
      label: string;
      task: RuntimeTask;
    }
  | {
      kind: 'mcp';
      id: string;
      label: string;
      call: PendingMcpCall;
    }
  | {
      kind: 'redline';
      id: string;
      label: string;
      report: RedlineReport;
      change: RedlineChange;
    }
  | {
      kind: 'evidence';
      id: string;
      label: string;
      bundleId: string;
      issueId: string;
    }
  | {
      kind: 'legal-intake';
      id: string;
      label: string;
      taskId: string;
      /** Stable business identifier within this legal-intake task. */
      itemId: string;
      /** Original structured field and material needed by a later revise flow. */
      field?: SourcedField;
      document?: LegalSourceDocument;
      sourceRefs?: LegalSourceRef[];
    };

export interface ReviewAction {
  id: ReviewActionId;
  label: string;
  /** Read marking is the only action permitted by the batch API. */
  kind: 'read' | 'write' | 'decision';
  consequence: string;
}

export interface ReviewItem {
  id: string;
  matter: ReviewMatter;
  type: ReviewItemType;
  severity: ReviewSeverity;
  status: ReviewItemStatus;
  source: ReviewSource;
  createdAt: number;
  title: string;
  detail: string;
  /** Consequence shown even before expanding or invoking an individual action. */
  consequence: string;
  actions: ReviewAction[];
  readAt?: number;
  /** The underlying human/source decision, never inferred from a read receipt. */
  sourceDecision?: ReviewStatus | RuntimeTask['status'] | 'pending' | 'reviewed';
}

export interface EvidenceReviewDecision {
  status: 'reviewed';
  actor: 'local-user';
  reason: string;
  reviewedAt: number;
}

export interface ReviewReadReceipt {
  actor: 'local-user';
  readAt: number;
  reason: string;
}

export interface RedlineReportSource {
  report: RedlineReport;
  matterId?: string;
  matterTitle?: string;
}

export type RedlineReportInput = RedlineReport | RedlineReportSource;

/** Runtime remains the host API; legal review is optional for older/web embedders. */
export type ReviewCenterAPI = RuntimeAPI & Partial<LegalIntakeAPI> & Pick<ProfessionalPackRendererAPI, 'professionalPackReview'>;

export interface AggregateReviewItemsInput {
  runtime?: RuntimeSnapshot | null;
  redlineReports?: readonly RedlineReportInput[];
  redlineDecisions?: ReviewDecisionsByReport;
  /** Supply a graph directly, or bundles from which a graph will be built. */
  evidenceGraph?: EvidenceGraph | null;
  evidenceBundles?: readonly EvidenceBundle[];
  evidenceDecisions?: Readonly<Record<string, EvidenceReviewDecision>>;
  readReceipts?: Readonly<Record<string, ReviewReadReceipt>>;
  matters?: readonly Matter[];
  /** Optional host metadata because the runtime MCP approval shape has no workspace field. */
  mcpMatterIds?: Readonly<Record<string, string>>;
}

export interface ReviewItemFilters {
  /** Undefined/null means all matters, including unscoped items. */
  matterId?: string | null;
  type?: ReviewItemType | 'all';
  severity?: ReviewSeverity | 'all';
  pendingOnly?: boolean;
}

export interface ReviewAuditSnapshot {
  status: string;
  read: boolean;
  sourceDecision?: string;
  detail?: string;
}

export interface ReviewAuditEntry {
  id: string;
  sequence: number;
  itemId: string;
  itemTitle: string;
  itemType: ReviewItemType;
  matterId: string | null;
  action: ReviewActionId;
  actor: 'local-user';
  at: number;
  reason: string;
  before: ReviewAuditSnapshot;
  after: ReviewAuditSnapshot;
  outcome: 'success' | 'failure';
  error?: string;
  previousHash: string;
  integrity: string;
}

export type ReviewAuditInput = Omit<
  ReviewAuditEntry,
  'id' | 'sequence' | 'previousHash' | 'integrity'
>;

export interface ReviewActionResult {
  itemId: string;
  action: ReviewActionId;
  before: ReviewAuditSnapshot;
  after: ReviewAuditSnapshot;
  audit: ReviewAuditEntry;
}

export const REVIEW_ITEM_TYPE_LABELS: Record<ReviewItemType, string> = {
  runtime: 'Runtime 任务',
  'professional-pack': '职业包人工复核',
  'event-action': '事件动作审批',
  mcp: 'MCP 外部调用',
  redline: '红线变化',
  'evidence-citation': '无效证据引用',
  'evidence-conflict': '证据冲突',
  'evidence-coverage': '证据覆盖缺口',
  'legal-contradiction': '法律材料矛盾',
  'legal-missing-item': '法律材料缺口',
  'legal-pleading-issue': '起诉状质检',
  'legal-ocr': 'OCR 页复核',
  'legal-rejected-source': '材料受理失败',
  'legal-duplicate': '完全重复材料',
};

export const REVIEW_SEVERITY_LABELS: Record<ReviewSeverity, string> = {
  critical: '严重',
  high: '高',
  medium: '中',
  low: '低',
};

export const REVIEW_STATUS_LABELS: Record<ReviewItemStatus, string> = {
  pending: '待处理',
  failed: '失败',
  interrupted: '已中断',
  approved: '已批准',
  accepted: '已接受',
  rejected: '已拒绝',
  reviewed: '人工已复核',
  completed: '已完成',
  cancelled: '已取消',
};

/** Read receipts deliberately do not make an item resolved. */
export function isReviewItemPending(item: Pick<ReviewItem, 'status'>): boolean {
  return item.status === 'pending' || item.status === 'failed' || item.status === 'interrupted';
}
