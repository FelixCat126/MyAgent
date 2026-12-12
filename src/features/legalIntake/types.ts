import type { FileInfo } from '../../types/message';
import type { CaseIssue, EvidenceItem, LegalAuthority, LossResult } from '../legalPro/types';

export type LegalMaterialKind = 'contract' | 'invoice' | 'web-legal-authority' | 'web-evidence' | 'other-document';
export type LegalFieldStatus = 'filled' | 'missing' | 'conflict' | 'needs-review';

export interface LegalSourceRef {
  documentId: string;
  path: string;
  locator: string;
  excerpt: string;
  url?: string;
}

export interface SourcedField {
  id: string;
  label: string;
  value: string;
  status: LegalFieldStatus;
  sourceRefs: LegalSourceRef[];
  note?: string;
}

export interface LegalOcrPage {
  page: number;
  method: 'text' | 'ocr' | 'failed';
  confidence?: number;
  warning?: string;
  error?: string;
}

export interface LegalSourceDocument {
  id: string;
  name: string;
  kind: LegalMaterialKind;
  path: string;
  mime: string;
  size: number;
  sha256: string;
  text: string;
  extractionKind: string;
  truncated: boolean;
  warnings: string[];
  ocrPages?: LegalOcrPage[];
  /** Exact-content duplicate retained for audit; excluded from a new delivery copy. */
  duplicateOf?: string;
  sourceUrl?: string;
  capturedAt?: number;
  snapshotPaths?: { text?: string; dom?: string; screenshot?: string };
}

export interface LegalParty {
  id: 'buyer' | 'seller';
  name: SourcedField;
  creditCode?: SourcedField;
  address?: SourcedField;
  legalRepresentative?: SourcedField;
  contact?: SourcedField;
}

export interface MatterFact {
  id: string;
  date?: string;
  text: string;
  status: 'alleged' | 'reviewed' | 'inferred';
  sourceRefs: LegalSourceRef[];
}

export interface MatterAmount {
  id: string;
  label: string;
  kind: 'contract-price' | 'invoice-total' | 'payment' | 'repair-loss' | 'other';
  value: string;
  currency: 'CNY';
  sourceRefs: LegalSourceRef[];
}

export interface MatterContradiction {
  id: string;
  kind: 'party' | 'amount' | 'date' | 'duplicate' | 'source';
  severity: 'review' | 'error';
  message: string;
  sourceRefs: LegalSourceRef[];
}

export interface ContractExtraction {
  contractType: 'equipment-sale' | 'sale' | 'unknown';
  parties: LegalParty[];
  fields: SourcedField[];
  clauses: SourcedField[];
}

export interface InvoiceExtraction {
  invoiceType: 'repair' | 'purchase' | 'other';
  fields: SourcedField[];
  total?: MatterAmount;
  arithmeticWarning?: string;
  duplicateKey?: string;
}

export interface WebExtraction {
  title: string;
  sourceType: 'official-law' | 'court' | 'evidence' | 'commentary';
  fields: SourcedField[];
  authorities: LegalAuthority[];
}

export interface LegalMatterContext {
  id: string;
  title: string;
  causeOfAction: 'sale-contract' | 'unknown';
  sources: LegalSourceDocument[];
  parties: LegalParty[];
  facts: MatterFact[];
  amounts: MatterAmount[];
  contradictions: MatterContradiction[];
  missingItems: string[];
  warnings: string[];
  issues: CaseIssue[];
  evidence: EvidenceItem[];
  authorities: LegalAuthority[];
  loss?: LossResult;
  contract?: ContractExtraction;
  invoices: InvoiceExtraction[];
  web: WebExtraction[];
}

export interface PleadingField extends SourcedField {
  required: boolean;
  section: 'parties' | 'claims' | 'facts' | 'procedure' | 'signature';
}

export interface PleadingIssue {
  code: 'missing-required' | 'conflict' | 'amount-mismatch' | 'source-missing' | 'review-required' | 'template-mismatch';
  message: string;
  severity: 'error' | 'review';
  fieldId?: string;
}

export interface ElementPleading {
  templateId: string;
  templateName: string;
  templateKind: 'official' | 'generic';
  causeOfAction: 'sale-contract';
  officialSourceUrl?: string;
  templateVersion: string;
  fields: PleadingField[];
  issues: PleadingIssue[];
  claimedAmount?: string;
}

export interface LegalIntakeRejectedSource {
  id: string;
  name: string;
  path: string;
  error: string;
  rejectedAt: number;
}

export interface LegalReviewDecision {
  itemId: string;
  decision: 'reviewed' | 'rejected';
  reason: string;
  decidedAt: number;
}

export interface LegalFieldOverrideInput {
  documentId: string;
  fieldId: string;
  value: string;
  reason: string;
}

export interface LegalFieldOverride extends LegalFieldOverrideInput {
  id: string;
  previousValue: string;
  createdAt: number;
}

export interface LegalIntakeRevisionRequest {
  taskId: string;
  overrides: LegalFieldOverrideInput[];
}

export interface LegalIntakeReviewRequest {
  taskId: string;
  itemIds: string[];
  decision: 'reviewed' | 'rejected';
  reason: string;
}

export interface LegalIntakeRequest {
  sessionId: string;
  userMessageId: string;
  text: string;
  files: FileInfo[];
  urls: string[];
  workspaceId?: string;
  matterName?: string;
  /** Isolated acceptance tests only; normal chats always use the app documents directory. */
  outputDirectory?: string;
}

export interface LegalIntakeCheckpoint {
  version: 1;
  request: LegalIntakeRequest;
  outputDirectory: string;
  documents: LegalSourceDocument[];
  rejectedSources?: LegalIntakeRejectedSource[];
  reviewDecisions?: LegalReviewDecision[];
  overrides?: LegalFieldOverride[];
  lineageId?: string;
  revision?: number;
  revisionOfTaskId?: string;
  sourceFingerprint?: string;
  deliveries?: import('../legalDelivery/types').LegalDeliveryRecord[];
  matter?: LegalMatterContext;
  pleading?: ElementPleading;
  caseLaw?: import('../legalCaseLaw/types').CaseLawSearchResult;
  artifacts: FileInfo[];
}

export interface LegalIntakeResult {
  matter: LegalMatterContext;
  pleading: ElementPleading;
  caseLaw?: import('../legalCaseLaw/types').CaseLawSearchResult;
  artifacts: FileInfo[];
  rejectedSources?: LegalIntakeRejectedSource[];
  reviewDecisions?: LegalReviewDecision[];
  overrides?: LegalFieldOverride[];
  lineageId?: string;
  revision?: number;
  sourceFingerprint?: string;
  deliveries?: import('../legalDelivery/types').LegalDeliveryRecord[];
  summary: string;
}

export interface LegalIntakeProgress {
  taskId: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
  currentStep?: string;
  result?: LegalIntakeResult;
  error?: string;
}

export interface LegalIntakeAPI {
  legalIntakeRun(input: LegalIntakeRequest): Promise<{ ok: boolean; taskId?: string; error?: string }>;
  legalIntakeChooseMaterials(input: { directory: boolean }): Promise<{ ok: boolean; files?: FileInfo[]; rejected?: LegalIntakeRejectedSource[]; canceled?: boolean; error?: string }>;
  legalIntakeRevise(input: LegalIntakeRevisionRequest): Promise<{ ok: boolean; taskId?: string; error?: string }>;
  legalIntakeReview(input: LegalIntakeReviewRequest): Promise<{ ok: boolean; error?: string }>;
  legalDeliveryRun(input: import('../legalDelivery/types').LegalDeliveryRequest): Promise<{ ok: boolean; taskId?: string; error?: string }>;
}

export interface LegalIntakeMessageMeta {
  taskId: string;
  status: LegalIntakeProgress['status'];
  currentStep?: string;
  result?: LegalIntakeResult;
  error?: string;
}
