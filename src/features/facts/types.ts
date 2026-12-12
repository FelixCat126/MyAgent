export type FactEventType = 'quality-objection' | 'payment' | 'delivery' | 'demand' | 'other';
export type FactDateField = 'occurredAt' | 'sourceCreatedAt' | 'capturedAt' | 'recordedAt';
export type FactConfirmationStatus = 'unconfirmed' | 'confirmed';

export interface ExactFactDate {
  kind: 'exact';
  /** ISO calendar day (YYYY-MM-DD) or ISO datetime with an explicit Z/offset timezone. */
  value: string;
}

export interface RelativeFactDate {
  kind: 'relative';
  /** Exactly one anchor is required. No natural-language date guessing is performed. */
  anchorFactId?: string;
  anchorDate?: string;
  anchorField?: FactDateField;
  offsetDays: number;
  label?: string;
}

export interface InheritedFactDate {
  kind: 'inherited';
  factId: string;
  field?: FactDateField;
}

export interface UnknownFactDate {
  kind: 'unknown';
  reason?: string;
}

export type FactDate = ExactFactDate | RelativeFactDate | InheritedFactDate | UnknownFactDate;

export interface FactSource {
  /** A real citation/reference id from the evidence inventory. */
  ref: string;
  artifactId?: string;
  bundleId?: string;
  sourceId?: string;
  url?: string;
  path?: string;
  excerpt?: string;
  locator?: string;
}

export interface CaseFact {
  id: string;
  workspaceId: string;
  eventType: FactEventType;
  /** Groups alternative statements about the same real-world event for conflict checks. */
  eventKey?: string;
  text: string;
  occurredAt: FactDate;
  sourceCreatedAt: FactDate;
  capturedAt: FactDate;
  recordedAt: FactDate;
  sources: FactSource[];
  status: FactConfirmationStatus;
  revision: number;
  confirmedAt?: number;
  confirmedBy?: string;
}

export interface CaseFactInput {
  workspaceId: string;
  eventType: FactEventType;
  eventKey?: string;
  text: string;
  occurredAt: FactDate;
  sourceCreatedAt?: FactDate;
  capturedAt?: FactDate;
  sources?: FactSource[];
}

export type CaseFactPatch = Partial<Pick<CaseFact, 'eventType' | 'eventKey' | 'text' | 'occurredAt' | 'sourceCreatedAt' | 'capturedAt' | 'sources'>>;

export interface ResolvedFactDate {
  value: string;
  timestamp: number;
  precision: 'day' | 'instant';
  /** Describes deterministic exact/relative/inherited derivation, never an inferred date. */
  derivation: 'exact' | 'relative' | 'inherited';
}

export interface FactConflict {
  id: string;
  workspaceId: string;
  eventType: FactEventType;
  eventKey: string;
  kind: 'occurred-at-mismatch';
  factIds: string[];
  dates: Array<{ factId: string; value: string }>;
}

export interface FactTimelineIssue {
  factId: string;
  field: FactDateField;
  code: 'invalid-date' | 'missing-anchor' | 'date-cycle' | 'duplicate-fact-id';
  message: string;
}

export interface FactTimeline {
  facts: CaseFact[];
  resolutions: Record<string, ResolvedFactDate | null>;
  conflicts: FactConflict[];
  issues: FactTimelineIssue[];
}

export type FirstFactQuery = 'first-quality-objection' | 'first-payment' | 'first-delivery' | 'first-demand';
export type FirstFactQueryMode = 'stable' | 'confirmed-only' | 'all';

export interface FirstFactQueryResult {
  query: FirstFactQuery;
  eventType: FactEventType;
  status: 'answered' | 'no-source-backed-fact';
  fact?: CaseFact;
  occurredAt?: ResolvedFactDate;
  sources: FactSource[];
  certainty: 'confirmed' | 'provisional' | 'unknown';
  /** Stable means a human-confirmed candidate set controls the answer. */
  stable: boolean;
  conflicts: FactConflict[];
  excludedUnsourced: number;
  excludedUnresolved: number;
}
