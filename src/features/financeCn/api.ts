import type { FileInfo } from '../../types/message';
import type {
  BankTableMapping,
  InvoiceTableMapping,
  LedgerTableMapping,
} from './normalize';
import type {
  BankTransaction,
  FinanceException,
  InvoiceRecord,
  LedgerEntry,
  ReconciliationResult,
} from './types';

export const FINANCE_CN_IPC_CHANNELS = {
  run: 'finance-reconciliation:run',
  revise: 'finance-reconciliation:revise',
  review: 'finance-reconciliation:review',
  deliver: 'finance-delivery:run',
} as const;

export type FinanceSourceKind = 'invoice' | 'bank' | 'ledger';
export type FinanceSourceMapping = InvoiceTableMapping | BankTableMapping | LedgerTableMapping;

interface FinanceSourceBase {
  /** Stable caller-defined id used by checkpoints and mapping revisions. */
  id: string;
  path: string;
  name?: string;
  /** Sheet is explicit for CSV too; readTable names its only CSV sheet "CSV". */
  sheet: string;
  /** Explicit A1-style range. Set hasHeader when its first row is a header. */
  range: string;
  hasHeader: boolean;
}

export interface FinanceInvoiceSourceInput extends FinanceSourceBase {
  kind: 'invoice';
  mapping: InvoiceTableMapping;
}

export interface FinanceBankSourceInput extends FinanceSourceBase {
  kind: 'bank';
  mapping: BankTableMapping;
}

export interface FinanceLedgerSourceInput extends FinanceSourceBase {
  kind: 'ledger';
  mapping: LedgerTableMapping;
}

export type FinanceSourceInput = FinanceInvoiceSourceInput | FinanceBankSourceInput | FinanceLedgerSourceInput;

export interface FinanceReconciliationRunInput {
  /** Idempotency scope supplied by the renderer, normally a message/request UUID. */
  requestId: string;
  title?: string;
  workspaceId?: string;
  sources: FinanceSourceInput[];
  /** Honoured only in MYAGENT_TEST_MODE; normal runs use the app documents directory. */
  outputDirectory?: string;
}

export interface FinanceAmountOverrideInput {
  kind: FinanceSourceKind;
  recordId: string;
  amount: string;
  reason: string;
}

export interface FinanceMappingOverrideInput {
  sourceId: string;
  /** Complete replacement mapping; its shape must match the source kind. */
  mapping: FinanceSourceMapping;
  reason: string;
}

export interface FinanceManualAllocationInput {
  /** Allocations with the same group id form one 1:1, 1:N or N:1 group. */
  groupId: string;
  invoiceId: string;
  bankTransactionId: string;
  amount: string;
  reason: string;
}

export interface FinanceReconciliationRevisionInput {
  taskId: string;
  amountOverrides?: FinanceAmountOverrideInput[];
  mappingOverrides?: FinanceMappingOverrideInput[];
  manualAllocations?: FinanceManualAllocationInput[];
}

export interface FinanceAmountOverride extends FinanceAmountOverrideInput {
  createdAt: number;
}

export interface FinanceMappingOverride extends FinanceMappingOverrideInput {
  createdAt: number;
}

export interface FinanceManualAllocation extends FinanceManualAllocationInput {
  createdAt: number;
}

export interface FinanceReviewInput {
  taskId: string;
  exceptionIds: string[];
  decision: 'reviewed' | 'rejected';
  reason: string;
}

export interface FinanceReviewDecision {
  exceptionId: string;
  decision: FinanceReviewInput['decision'];
  reason: string;
  decidedAt: number;
}

export interface FinanceSourceAudit {
  id: string;
  kind: FinanceSourceKind;
  name: string;
  originalPath: string;
  snapshotPath: string;
  size: number;
  sha256: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  mapping: FinanceSourceMapping;
  recordCount: number;
  warnings: string[];
}

export interface FinanceReconciliationResult {
  taskId: string;
  lineageId: string;
  revision: number;
  parentTaskId?: string;
  sources: FinanceSourceAudit[];
  reconciliation: ReconciliationResult;
  warnings: string[];
  amountOverrides: FinanceAmountOverride[];
  mappingOverrides: FinanceMappingOverride[];
  manualAllocations: FinanceManualAllocation[];
  reviewDecisions: FinanceReviewDecision[];
  deliveries?: FinanceDeliveryRecord[];
  fingerprint: string;
}

export interface FinanceDeliveryRequest {
  taskId: string;
}

export type FinanceDeliveryArtifactKind = 'workbook' | 'explanation' | 'run';

export interface FinanceDeliveryArtifact extends FileInfo {
  kind: FinanceDeliveryArtifactKind;
  relativePath: string;
  sha256: string;
}

export interface FinanceDeliveryManifest {
  schemaVersion: 1;
  generationId: string;
  sourceTaskId: string;
  lineageId: string;
  revision: number;
  createdAt: number;
  sourceFingerprint: string;
  generatorVersion: 'finance-cn-1.0.0';
  archiveName: string;
  sources: Array<Pick<FinanceSourceAudit, 'id' | 'kind' | 'name' | 'size' | 'sha256' | 'sheet' | 'range'>>;
  artifacts: FinanceDeliveryArtifact[];
  summary: ReconciliationResult['summary'];
  warnings: string[];
}

export interface FinanceDeliveryRecord {
  generationId: string;
  sourceTaskId: string;
  lineageId: string;
  revision: number;
  createdAt: number;
  sourceFingerprint: string;
  directory: string;
  manifestPath: string;
  workbook: FileInfo;
  explanation: FileInfo;
  run: FileInfo;
  archive: FileInfo;
  archiveSha256: string;
}

export interface FinanceDeliveryResult {
  manifest: FinanceDeliveryManifest;
  record: FinanceDeliveryRecord;
}

export type FinanceTaskStartResponse = { ok: true; taskId: string } | { ok: false; error: string };
export type FinanceReviewResponse = { ok: true } | { ok: false; error: string };

/** Stable public identifier used by review and run.json. */
export function financeExceptionId(exception: FinanceException): string {
  return [
    exception.code,
    exception.recordIds.join(','),
    exception.candidateIds.join(','),
    exception.sourceRefs.map((source) => `${source.address}:${source.field ?? ''}`).join(','),
  ].join('|');
}

export interface FinanceCnRendererAPI {
  financeReconciliationRun(input: FinanceReconciliationRunInput): Promise<FinanceTaskStartResponse>;
  financeReconciliationRevise(input: FinanceReconciliationRevisionInput): Promise<FinanceTaskStartResponse>;
  financeReconciliationReview(input: FinanceReviewInput): Promise<FinanceReviewResponse>;
  financeDeliveryRun(input: FinanceDeliveryRequest): Promise<FinanceTaskStartResponse>;
}

function rendererApi(): FinanceCnRendererAPI {
  const candidate = (window as unknown as { electron?: Partial<FinanceCnRendererAPI> }).electron;
  if (!candidate?.financeReconciliationRun || !candidate.financeReconciliationRevise
    || !candidate.financeReconciliationReview || !candidate.financeDeliveryRun) {
    throw new Error('Finance CN IPC 尚未由 preload 注册');
  }
  return candidate as FinanceCnRendererAPI;
}

export function financeReconciliationRun(input: FinanceReconciliationRunInput): Promise<FinanceTaskStartResponse> {
  return rendererApi().financeReconciliationRun(input);
}

export function financeReconciliationRevise(input: FinanceReconciliationRevisionInput): Promise<FinanceTaskStartResponse> {
  return rendererApi().financeReconciliationRevise(input);
}

export function financeReconciliationReview(input: FinanceReviewInput): Promise<FinanceReviewResponse> {
  return rendererApi().financeReconciliationReview(input);
}

export function financeDeliveryRun(input: FinanceDeliveryRequest): Promise<FinanceTaskStartResponse> {
  return rendererApi().financeDeliveryRun(input);
}

/** Utility narrowing for consumers displaying normalized records by source. */
export type FinanceNormalizedRecord = InvoiceRecord | BankTransaction | LedgerEntry;
