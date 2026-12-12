import type {
  LegalReviewDecision,
  LegalReviewIssue,
  LegalReviewSummary,
} from './legalIntake/types';
import { computePostDecisionDeadlines } from './legalPro/calculation';
import type { DeadlineInput, DeadlineResult } from './legalPro/types';
import { daysFromIsoDate } from './shared/date';
import {
  addDecimal,
  compareDecimal,
  decimalToString,
  isNegativeDecimal,
  parseDecimal,
  ZERO_DECIMAL,
  type DecimalValue,
} from './shared/decimal';
import { sha256Hex } from './shared/sha256';
import { stableStringify } from './shared/stable';

export interface LegalPostDecisionSource {
  sourceId: string;
  locator: string;
  excerpt: string;
  sha256?: string;
}

export interface LegalPostDecisionParty {
  partyId: string;
  name: string;
  serviceDate: string | null;
  serviceSource: LegalPostDecisionSource | null;
  effectiveDate: string | null;
  effectivenessSource: LegalPostDecisionSource | null;
}

export interface LegalPostDecisionRecord {
  decisionId: string;
  kind: 'judgment' | 'mediation';
  caseNumber: string;
  issuedDate: string;
  operativeText: string;
  source: LegalPostDecisionSource;
}

export interface LegalPostDecisionDueRule {
  trigger: 'service' | 'effective' | 'fixed';
  partyId?: string;
  fixedDate?: string;
  offsetDays: number;
  mode: 'calendar' | 'workday';
  holidays?: string[];
  extensionDays?: number;
}

export interface LegalPostDecisionObligation {
  obligationId: string;
  kind: 'money' | 'non-money';
  obligorPartyId: string;
  creditorPartyId: string;
  operativeText: string;
  source: LegalPostDecisionSource;
  amount: string | null;
  currency: string | null;
  due: LegalPostDecisionDueRule;
  nonMoneyAction: string | null;
}

export interface LegalPostDecisionRemedy {
  remedyId: string;
  partyId: string;
  kind: 'appeal' | 'retrial' | 'enforcement' | 'other';
  trigger: 'service' | 'effective';
  offsetDays: number;
  mode: 'calendar' | 'workday';
  holidays?: string[];
  extensionDays?: number;
  basisSource: LegalPostDecisionSource;
  rightsDecisionId: string;
}

export interface LegalPostDecisionReceipt {
  receiptId: string;
  uniqueReference: string;
  amount: string;
  currency: string;
  payerPartyId: string;
  payeePartyId: string;
  receivedAt: string;
  source: LegalPostDecisionSource;
}

export interface LegalPostDecisionAllocation {
  allocationId: string;
  receiptId: string;
  obligationId: string;
  amount: string;
  source: LegalPostDecisionSource;
}

export type LegalPostDecisionDispositionKind =
  | 'waiver'
  | 'setoff'
  | 'third-party-performance'
  | 'settlement-substitution'
  | 'other';

export interface LegalPostDecisionOtherDisposition {
  dispositionId: string;
  obligationId: string;
  kind: LegalPostDecisionDispositionKind;
  amount: string | null;
  evidence: LegalPostDecisionSource[];
  partyDecisionId: string | null;
  effectiveDate: string | null;
  note: string;
}

export interface LegalPostDecisionNonMoneyPerformance {
  performanceId: string;
  obligationId: string;
  performedAt: string | null;
  status: 'complete' | 'partial' | 'failed';
  evidence: LegalPostDecisionSource[];
  note: string;
}

export interface LegalPostDecisionRightsDecision {
  rightsDecisionId: string;
  partyId: string;
  subjectType: 'remedy' | 'other-disposition';
  subjectId: string;
  choice: 'undecided' | 'defer' | 'elect' | 'waive' | 'approve' | 'reject';
  decidedAt: string | null;
  note: string;
}

export interface LegalPostDecisionInput {
  schemaVersion: 1;
  asOf: string;
  decision: LegalPostDecisionRecord;
  parties: LegalPostDecisionParty[];
  obligations: LegalPostDecisionObligation[];
  remedies: LegalPostDecisionRemedy[];
  receipts: LegalPostDecisionReceipt[];
  allocations: LegalPostDecisionAllocation[];
  otherDispositions: LegalPostDecisionOtherDisposition[];
  nonMoneyPerformances: LegalPostDecisionNonMoneyPerformance[];
  rightsDecisions: LegalPostDecisionRightsDecision[];
}

interface IssueSeed {
  key: string;
  code: string;
  title: string;
  detail: string;
  resolution: 'review' | 'revise';
}

export interface LegalPostDecisionMoneyRow {
  obligationId: string;
  currency: string | null;
  confirmedPayable: string | null;
  allocatedPerformance: string | null;
  unperformed: string | null;
  evidencedOtherDisposition: string | null;
  overAllocatedAmount: string | null;
  dueDate: string | null;
  conserved: boolean;
}

export interface LegalPostDecisionNonMoneyRow {
  obligationId: string;
  status: 'performed' | 'partially-performed' | 'unperformed' | 'otherwise-disposed' | 'unknown';
  performanceIds: string[];
  otherDispositionIds: string[];
  dueDate: string | null;
}

export interface LegalPostDecisionReceiptRow {
  receipt: LegalPostDecisionReceipt;
  status: 'counted-once' | 'duplicate-excluded' | 'conflict-excluded' | 'invalid-excluded';
  canonicalReceiptId: string | null;
  allocatedTotal: string | null;
  unallocatedAmount: string | null;
  overAllocatedAmount: string | null;
}

export interface LegalPostDecisionRemedyRow {
  remedy: LegalPostDecisionRemedy;
  deadline: DeadlineResult | null;
  rightsDecision: LegalPostDecisionRightsDecision | null;
}

export interface LegalPostDecisionCurrencyTotal {
  currency: string;
  confirmedPayable: string | null;
  allocatedPerformance: string | null;
  unperformed: string | null;
  evidencedOtherDisposition: string | null;
  overAllocatedAmount: string;
  receiptUnallocatedAmount: string;
  receiptOverAllocatedAmount: string;
  partial: boolean;
}

export interface LegalPostDecisionRevisionChange {
  path: string;
  value: unknown;
  reason: string;
  changedBy: string;
  changedAt: number;
}

export interface LegalPostDecisionAppliedRevisionChange extends LegalPostDecisionRevisionChange {
  previousValue: unknown;
}

export interface LegalPostDecisionRevisionRecord {
  revision: number;
  previousSourceFingerprint: string;
  changes: LegalPostDecisionAppliedRevisionChange[];
}

export interface LegalPostDecisionDetail {
  classification: 'sensitive-post-decision-detail';
  disclosure: 'separate-authorization-required';
  input: LegalPostDecisionInput;
  lineageId: string;
  revision: number;
  moneyObligations: LegalPostDecisionMoneyRow[];
  nonMoneyObligations: LegalPostDecisionNonMoneyRow[];
  receipts: LegalPostDecisionReceiptRow[];
  remedies: LegalPostDecisionRemedyRow[];
  acceptedAllocations: LegalPostDecisionAllocation[];
  acceptedOtherDispositions: LegalPostDecisionOtherDisposition[];
  acceptedNonMoneyPerformances: LegalPostDecisionNonMoneyPerformance[];
  issueSeeds: IssueSeed[];
  revisionHistory: LegalPostDecisionRevisionRecord[];
  externalSubmission: false;
  appealFiled: false;
  enforcementApplicationSubmitted: false;
}

export interface LegalPostDecisionSummary {
  decisionCount: number;
  partyCount: number;
  serviceKnownCount: number;
  serviceUnknownCount: number;
  effectivenessKnownCount: number;
  effectivenessUnknownCount: number;
  moneyObligationCount: number;
  nonMoneyObligationCount: number;
  performedNonMoneyCount: number;
  openNonMoneyCount: number;
  unknownNonMoneyCount: number;
  remedyCount: number;
  remedyDatePassedCount: number;
  receiptCount: number;
  duplicateReceiptCount: number;
  conflictReceiptCount: number;
  currencyTotals: LegalPostDecisionCurrencyTotal[];
  conserved: boolean;
  operativeConfirmed: boolean;
  allocationsConfirmed: boolean;
  partyDecisionPendingCount: number;
  recoveryStatus: 'recovered' | 'open' | 'not-determined';
}

export interface LegalPostDecisionResult {
  schemaVersion: 1;
  kind: 'legal-post-decision';
  lineageId: string;
  revision: number;
  asOf: string;
  status: 'pending-review' | 'reconciled' | 'needs-revision';
  sourceFingerprint: string;
  summary: LegalPostDecisionSummary;
  issues: LegalReviewIssue[];
  reviewSummary: LegalReviewSummary;
  reviewDecisions: LegalReviewDecision[];
  revisionCount: number;
  documentStatus: 'working-draft';
  externalSubmission: false;
  appealFiled: false;
  enforcementApplicationSubmitted: false;
  rightsDispositionDecidedByLawyer: false;
  disclaimer: string;
}

export interface LegalPostDecisionComputation {
  result: LegalPostDecisionResult;
  detail: LegalPostDecisionDetail;
}

export interface LegalPostDecisionBuildOptions {
  revision?: number;
  lineageId?: string;
  reviewDecisions?: LegalReviewDecision[];
  revisionHistory?: LegalPostDecisionRevisionRecord[];
}

export interface LegalPostDecisionSensitiveAuthorization {
  approved: true;
  authorizationId: string;
  authorizedBy: string;
  authorizedAt: number;
  sourceFingerprint: string;
  revision: number;
}

const ROOTS = new Set([
  'asOf', 'decision', 'parties', 'obligations', 'remedies', 'receipts', 'allocations',
  'otherDispositions', 'nonMoneyPerformances', 'rightsDecisions',
]);
const ARRAY_ROOTS = new Set([...ROOTS].filter((root) => !['asOf', 'decision'].includes(root)));
const FORBIDDEN_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);
const DISCLAIMER = '仅为判后义务、救济期限与履行回收工作底稿；主文和分配须由律师按当前 revision 确认，权利处分由当事人决定，不自动上诉、申请再审、申请执行或对外发送。';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function compareText(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function nonempty(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim());
}

function validDate(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try { daysFromIsoDate(value); return true; } catch { return false; }
}

function validSource(source: LegalPostDecisionSource | null | undefined): source is LegalPostDecisionSource {
  return Boolean(source && nonempty(source.sourceId) && nonempty(source.locator) && nonempty(source.excerpt)
    && (source.sha256 === undefined || /^[a-f0-9]{64}$/.test(source.sha256)));
}

function validSources(sources: LegalPostDecisionSource[] | undefined): sources is LegalPostDecisionSource[] {
  return Array.isArray(sources) && sources.length > 0 && sources.every(validSource);
}

function decimal(value: unknown, positive = false): DecimalValue | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  try {
    const parsed = parseDecimal(value);
    if (isNegativeDecimal(parsed) || (positive && parsed.numerator === 0n)) return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function sum(values: readonly DecimalValue[]): DecimalValue {
  return values.reduce((total, value) => addDecimal(total, value), ZERO_DECIMAL);
}

function subtract(left: DecimalValue, right: DecimalValue): DecimalValue {
  return addDecimal(left, { numerator: -right.numerator, denominator: right.denominator });
}

function zero(): string {
  return decimalToString(ZERO_DECIMAL);
}

function token(kind: string, id: string): string {
  return sha256Hex(`${kind}\u0000${id}`).slice(0, 24);
}

function duplicates<T>(values: readonly T[], id: (value: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const value of values) {
    const key = id(value);
    groups.set(key, [...(groups.get(key) ?? []), value]);
  }
  return new Map([...groups].filter(([key, rows]) => key && rows.length > 1));
}

function deadlineInput(id: string, label: string, start: string, rule: {
  offsetDays: number;
  mode: 'calendar' | 'workday';
  holidays?: string[];
  extensionDays?: number;
}): DeadlineInput {
  return {
    id, label, start, offsetDays: rule.offsetDays, mode: rule.mode,
    ...(rule.holidays ? { holidays: [...rule.holidays] } : {}),
    ...(rule.extensionDays !== undefined ? { extensionDays: rule.extensionDays } : {}),
  };
}

function validDeadlineRule(rule: {
  offsetDays: number;
  mode: 'calendar' | 'workday';
  holidays?: string[];
  extensionDays?: number;
}): boolean {
  return Number.isSafeInteger(rule.offsetDays) && rule.offsetDays >= 0
    && ['calendar', 'workday'].includes(rule.mode)
    && Number.isSafeInteger(rule.extensionDays ?? 0) && (rule.extensionDays ?? 0) >= 0
    && (rule.holidays ?? []).every(validDate);
}

function materializeIssues(seeds: readonly IssueSeed[], decisions: readonly LegalReviewDecision[], revision: number): LegalReviewIssue[] {
  const unique = [...new Map(seeds.map((seed) => [seed.key, seed])).values()]
    .sort((left, right) => compareText(left.key, right.key));
  return unique.map((seed) => {
    const id = `post-decision-${token('issue', seed.key)}`;
    const fingerprint = sha256Hex(stableStringify({
      id, code: seed.code, title: seed.title, detail: seed.detail,
      severity: seed.resolution === 'revise' ? 'error' : 'review', resolution: seed.resolution,
    }));
    const current = decisions.find((decision) => decision.revision === revision && decision.itemId === id);
    return {
      id, fingerprint, revision,
      status: current?.decision === 'rejected' ? 'rejected' : current?.decision === 'reviewed' ? 'reviewed' : 'pending',
      resolution: seed.resolution,
      code: seed.code,
      title: seed.title,
      message: seed.detail,
      detail: seed.detail,
      severity: seed.resolution === 'revise' ? 'error' : 'review',
    };
  });
}

function reviewSummary(issues: readonly LegalReviewIssue[], revision: number): LegalReviewSummary {
  const pendingCount = issues.filter((issue) => issue.resolution === 'review' && issue.status === 'pending').length;
  const rejectedCount = issues.filter((issue) => issue.status === 'rejected').length;
  const reviseRequiredCount = issues.filter((issue) => issue.resolution === 'revise').length;
  return {
    revision,
    total: issues.length,
    pendingCount,
    reviewedCount: issues.filter((issue) => issue.status === 'reviewed').length,
    rejectedCount,
    reviseRequiredCount,
    readyForFinalDelivery: pendingCount === 0 && rejectedCount === 0 && reviseRequiredCount === 0,
  };
}

class IssueCollector {
  readonly seeds: IssueSeed[] = [];

  add(key: string, code: string, title: string, detail: string, resolution: 'review' | 'revise' = 'revise'): void {
    this.seeds.push({ key, code, title, detail, resolution });
  }
}

function emptyCurrencyTotal(currency: string): LegalPostDecisionCurrencyTotal {
  return {
    currency,
    confirmedPayable: zero(),
    allocatedPerformance: zero(),
    unperformed: zero(),
    evidencedOtherDisposition: zero(),
    overAllocatedAmount: zero(),
    receiptUnallocatedAmount: zero(),
    receiptOverAllocatedAmount: zero(),
    partial: false,
  };
}

function addNullable(left: string | null, right: string | null): string | null {
  if (left === null || right === null) return null;
  return decimalToString(addDecimal(parseDecimal(left), parseDecimal(right)));
}

function summarize(
  input: LegalPostDecisionInput,
  moneyRows: readonly LegalPostDecisionMoneyRow[],
  nonMoneyRows: readonly LegalPostDecisionNonMoneyRow[],
  receiptRows: readonly LegalPostDecisionReceiptRow[],
  remedyRows: readonly LegalPostDecisionRemedyRow[],
  issues: readonly LegalReviewIssue[],
): LegalPostDecisionSummary {
  const totals = new Map<string, LegalPostDecisionCurrencyTotal>();
  for (const row of moneyRows) {
    if (!row.currency) continue;
    const total = totals.get(row.currency) ?? emptyCurrencyTotal(row.currency);
    total.confirmedPayable = addNullable(total.confirmedPayable, row.confirmedPayable);
    total.allocatedPerformance = addNullable(total.allocatedPerformance, row.allocatedPerformance);
    total.unperformed = addNullable(total.unperformed, row.unperformed);
    total.evidencedOtherDisposition = addNullable(total.evidencedOtherDisposition, row.evidencedOtherDisposition);
    if (row.overAllocatedAmount !== null) {
      total.overAllocatedAmount = decimalToString(addDecimal(parseDecimal(total.overAllocatedAmount), parseDecimal(row.overAllocatedAmount)));
    }
    total.partial = total.partial || !row.conserved || row.confirmedPayable === null || row.unperformed === null;
    totals.set(row.currency, total);
  }
  for (const row of receiptRows) {
    if (row.status !== 'counted-once' || !decimal(row.receipt.amount)) continue;
    const total = totals.get(row.receipt.currency) ?? emptyCurrencyTotal(row.receipt.currency);
    if (row.unallocatedAmount !== null) {
      total.receiptUnallocatedAmount = decimalToString(addDecimal(parseDecimal(total.receiptUnallocatedAmount), parseDecimal(row.unallocatedAmount)));
    }
    if (row.overAllocatedAmount !== null) {
      total.receiptOverAllocatedAmount = decimalToString(addDecimal(parseDecimal(total.receiptOverAllocatedAmount), parseDecimal(row.overAllocatedAmount)));
    }
    totals.set(row.receipt.currency, total);
  }
  const operative = issues.filter((issue) => issue.code === 'PD_OPERATIVE_REVIEW');
  const allocations = issues.filter((issue) => issue.code === 'PD_ALLOCATION_REVIEW');
  const knownMoney = [...totals.values()].every((total) => !total.partial
    && total.confirmedPayable !== null && total.allocatedPerformance !== null
    && total.unperformed !== null && total.evidencedOtherDisposition !== null);
  const openMoney = moneyRows.some((row) => row.unperformed !== null && compareDecimal(parseDecimal(row.unperformed), ZERO_DECIMAL) > 0);
  const unknownMoney = moneyRows.some((row) => row.confirmedPayable === null || row.unperformed === null);
  const openNonMoney = nonMoneyRows.some((row) => row.status === 'unperformed' || row.status === 'partially-performed');
  const unknownNonMoney = nonMoneyRows.some((row) => row.status === 'unknown');
  return {
    decisionCount: input.decision && nonempty(input.decision.decisionId) ? 1 : 0,
    partyCount: input.parties.length,
    serviceKnownCount: input.parties.filter((party) => validDate(party.serviceDate) && validSource(party.serviceSource)).length,
    serviceUnknownCount: input.parties.filter((party) => !validDate(party.serviceDate) || !validSource(party.serviceSource)).length,
    effectivenessKnownCount: input.parties.filter((party) => validDate(party.effectiveDate) && validSource(party.effectivenessSource)).length,
    effectivenessUnknownCount: input.parties.filter((party) => !validDate(party.effectiveDate) || !validSource(party.effectivenessSource)).length,
    moneyObligationCount: moneyRows.length,
    nonMoneyObligationCount: nonMoneyRows.length,
    performedNonMoneyCount: nonMoneyRows.filter((row) => row.status === 'performed' || row.status === 'otherwise-disposed').length,
    openNonMoneyCount: nonMoneyRows.filter((row) => row.status === 'partially-performed' || row.status === 'unperformed').length,
    unknownNonMoneyCount: nonMoneyRows.filter((row) => row.status === 'unknown').length,
    remedyCount: remedyRows.length,
    remedyDatePassedCount: remedyRows.filter((row) => row.deadline && validDate(input.asOf) && row.deadline.dueDate < input.asOf).length,
    receiptCount: receiptRows.length,
    duplicateReceiptCount: receiptRows.filter((row) => row.status === 'duplicate-excluded').length,
    conflictReceiptCount: receiptRows.filter((row) => row.status === 'conflict-excluded').length,
    currencyTotals: [...totals.values()].sort((left, right) => compareText(left.currency, right.currency)),
    conserved: knownMoney && moneyRows.every((row) => row.conserved) && !unknownNonMoney
      && !issues.some((issue) => issue.resolution === 'revise'),
    operativeConfirmed: operative.length > 0 && operative.every((issue) => issue.status === 'reviewed'),
    allocationsConfirmed: allocations.every((issue) => issue.status === 'reviewed'),
    partyDecisionPendingCount: issues.filter((issue) => issue.code === 'PD_PARTY_DECISION_REQUIRED').length,
    recoveryStatus: unknownMoney || unknownNonMoney ? 'not-determined' : openMoney || openNonMoney ? 'open' : 'recovered',
  };
}

/**
 * Builds a source-bound post-decision ledger. Unknown, duplicate, conflicting and
 * over-allocated values remain visible as current issues; none are silently netted.
 */
export function calculateLegalPostDecision(
  rawInput: LegalPostDecisionInput,
  options: LegalPostDecisionBuildOptions = {},
): LegalPostDecisionComputation {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) throw new Error('postDecision 必须是结构化对象');
  const input = clone(rawInput);
  const revision = options.revision ?? 1;
  if (!Number.isSafeInteger(revision) || revision < 1) throw new Error('判后 revision 必须是正整数');
  const lineageId = nonempty(options.lineageId) ? options.lineageId : 'post-decision-local-v1';
  const reviewDecisions = clone(options.reviewDecisions ?? []);
  const revisionHistory = clone(options.revisionHistory ?? []);
  const collector = new IssueCollector();
  const array = <T,>(value: T[] | undefined, root: string): T[] => {
    if (Array.isArray(value)) return value;
    collector.add(`global:${root}`, 'PD_STRUCTURE_INVALID', '判后结构需要修订', '判后记录的数组字段缺失或结构无效，请修订当前记录。');
    return [];
  };
  const parties = array(input.parties, 'parties');
  const obligations = array(input.obligations, 'obligations');
  const remedies = array(input.remedies, 'remedies');
  const receipts = array(input.receipts, 'receipts');
  const allocations = array(input.allocations, 'allocations');
  const otherDispositions = array(input.otherDispositions, 'otherDispositions');
  const nonMoneyPerformances = array(input.nonMoneyPerformances, 'nonMoneyPerformances');
  const rightsDecisions = array(input.rightsDecisions, 'rightsDecisions');
  input.parties = parties;
  input.obligations = obligations;
  input.remedies = remedies;
  input.receipts = receipts;
  input.allocations = allocations;
  input.otherDispositions = otherDispositions;
  input.nonMoneyPerformances = nonMoneyPerformances;
  input.rightsDecisions = rightsDecisions;

  if (input.schemaVersion !== 1) collector.add('global:schemaVersion', 'PD_STRUCTURE_INVALID', '判后结构需要修订', '判后 schemaVersion 必须为 1。');
  if (!validDate(input.asOf)) collector.add('global:asOf', 'PD_DATE_UNKNOWN', '基准日期未知', '必须提供有效的判后台账基准日期。');
  if (!input.decision || !nonempty(input.decision.decisionId) || !['judgment', 'mediation'].includes(input.decision.kind)
    || !validDate(input.decision.issuedDate) || !nonempty(input.decision.operativeText) || !validSource(input.decision.source)) {
    collector.add('decision:structure', 'PD_DECISION_INVALID', '判决或调解记录需要修订', '裁判/调解记录必须具有类型、日期、主文和可定位来源；不得据此自动生成官方结论。');
  }
  const decisionKey = nonempty(input.decision?.decisionId) ? input.decision.decisionId : 'unknown-decision';
  collector.add(`decision:${decisionKey}:operative`, 'PD_OPERATIVE_REVIEW', '律师确认裁判或调解主文', '律师须对照当前来源确认主文及义务映射；系统不代替律师作最终法律判断。', 'review');

  const partyById = new Map<string, LegalPostDecisionParty>();
  for (const [partyId] of duplicates(parties, (party) => party.partyId)) {
    collector.add(`party:${partyId}:duplicate`, 'PD_PARTY_DUPLICATE', '当事人记录重复', '同一当事人 ID 出现多次，禁止猜测或自动合并。');
  }
  if (!parties.length) collector.add('parties:empty', 'PD_PARTY_MISSING', '当事人记录缺失', '至少需要结构化当事人及其送达、生效记录。');
  for (const [index, party] of parties.entries()) {
    const key = nonempty(party?.partyId) ? party.partyId : `index-${index}`;
    if (!nonempty(party?.partyId) || !nonempty(party?.name)) {
      collector.add(`party:${key}:identity`, 'PD_PARTY_INVALID', '当事人身份需要修订', '当事人 ID 和名称必须完整；普通成果不会公开该身份明细。');
    } else if (!partyById.has(party.partyId)) partyById.set(party.partyId, party);
    if (!validDate(party?.serviceDate) || !validSource(party?.serviceSource)) {
      collector.add(`party:${key}:service`, 'PD_SERVICE_UNKNOWN', '送达日期或来源未知', '该方送达日期与来源必须明确，未知不得当作已送达。');
    }
    if (!validDate(party?.effectiveDate) || !validSource(party?.effectivenessSource)) {
      collector.add(`party:${key}:effective`, 'PD_EFFECTIVENESS_UNKNOWN', '生效日期或来源未知', '该方生效日期与来源必须明确，未知不得当作已生效。');
    }
    if (validDate(party?.serviceDate) && validDate(party?.effectiveDate) && party.effectiveDate < party.serviceDate) {
      collector.add(`party:${key}:date-order`, 'PD_DATE_SEQUENCE_DIFFERENCE', '送达与生效日期存在差异', '生效日期早于所录送达日期，须核对记录，不自动调整任何日期。');
    }
  }

  const obligationById = new Map<string, LegalPostDecisionObligation>();
  const duplicateObligationIds = duplicates(obligations, (obligation) => obligation.obligationId);
  for (const [obligationId] of duplicateObligationIds) {
    collector.add(`obligation:${obligationId}:duplicate`, 'PD_OBLIGATION_DUPLICATE', '判后义务重复', '同一义务 ID 出现多次，禁止自动合并或选择性计数。');
  }
  if (!obligations.length) collector.add('obligations:empty', 'PD_OBLIGATION_MISSING', '判后义务缺失', '至少需要一项结构化金钱或非金钱义务。');
  for (const [index, obligation] of obligations.entries()) {
    const key = nonempty(obligation?.obligationId) ? obligation.obligationId : `index-${index}`;
    if (!nonempty(obligation?.obligationId) || !['money', 'non-money'].includes(obligation?.kind)
      || !nonempty(obligation?.operativeText) || !validSource(obligation?.source)) {
      collector.add(`obligation:${key}:structure`, 'PD_OBLIGATION_INVALID', '判后义务结构需要修订', '义务必须具有唯一 ID、金钱/非金钱类型、主文和来源。');
    } else if (!obligationById.has(obligation.obligationId)) obligationById.set(obligation.obligationId, obligation);
    if (!partyById.has(obligation?.obligorPartyId) || !partyById.has(obligation?.creditorPartyId)) {
      collector.add(`obligation:${key}:parties`, 'PD_UNKNOWN_REFERENCE', '义务主体引用未知', '义务双方必须引用当前当事人记录。');
    }
    if (obligation?.kind === 'money') {
      if (obligation.amount === null) {
        collector.add(`obligation:${key}:amount`, 'PD_AMOUNT_UNKNOWN', '确认应付金额未知', '金钱义务的确认应付金额未知，不得按零处理。');
      } else if (!decimal(obligation.amount)) {
        collector.add(`obligation:${key}:amount`, 'PD_AMOUNT_INVALID', '确认应付金额无效', '金钱义务金额必须是非负十进制字符串。');
      }
      if (!nonempty(obligation.currency) || !/^[A-Z]{3}$/.test(obligation.currency)) {
        collector.add(`obligation:${key}:currency`, 'PD_CURRENCY_INVALID', '金钱义务币种无效', '金钱义务必须使用三位大写币种代码。');
      }
    } else if (obligation?.kind === 'non-money' && !nonempty(obligation.nonMoneyAction)) {
      collector.add(`obligation:${key}:action`, 'PD_NON_MONEY_UNKNOWN', '非金钱义务内容未知', '非金钱义务必须明确行为内容，不能用金额守恒替代行为核验。');
    }
    collector.add(`obligation:${key}:operative`, 'PD_OPERATIVE_REVIEW', '律师确认义务主文', '律师须确认该项义务与当前裁判/调解主文一致。', 'review');
  }

  const rightsById = new Map<string, LegalPostDecisionRightsDecision>();
  for (const [rightsDecisionId] of duplicates(rightsDecisions, (decision) => decision.rightsDecisionId)) {
    collector.add(`rights:${rightsDecisionId}:duplicate`, 'PD_PARTY_DECISION_DUPLICATE', '当事人决定重复', '同一权利处分决定 ID 重复，禁止自动合并。');
  }
  for (const [index, decision] of rightsDecisions.entries()) {
    const key = nonempty(decision?.rightsDecisionId) ? decision.rightsDecisionId : `index-${index}`;
    if (!nonempty(decision?.rightsDecisionId) || !partyById.has(decision?.partyId)
      || !['remedy', 'other-disposition'].includes(decision?.subjectType)
      || !['undecided', 'defer', 'elect', 'waive', 'approve', 'reject'].includes(decision?.choice)) {
      collector.add(`rights:${key}:structure`, 'PD_PARTY_DECISION_INVALID', '当事人决定需要修订', '权利救济或其他处置决定必须绑定当事人、事项和明确选择。');
    } else if (!rightsById.has(decision.rightsDecisionId)) rightsById.set(decision.rightsDecisionId, decision);
    if (decision?.choice !== 'undecided' && !validDate(decision?.decidedAt)) {
      collector.add(`rights:${key}:date`, 'PD_PARTY_DECISION_INVALID', '当事人决定日期未知', '非未决的当事人决定必须记录有效决定日期。');
    }
    if (validDate(decision?.decidedAt) && validDate(input.asOf) && decision.decidedAt! > input.asOf) {
      collector.add(`rights:${key}:future`, 'PD_DATE_SEQUENCE_DIFFERENCE', '当事人决定日期存在差异', '当事人决定日期晚于台账基准日期，请核对当前记录。');
    }
  }

  const resolveRights = (
    subjectType: LegalPostDecisionRightsDecision['subjectType'],
    subjectId: string,
    rightsDecisionId: string | null,
    ownerPartyId: string,
    allowed: readonly LegalPostDecisionRightsDecision['choice'][],
    key: string,
  ): LegalPostDecisionRightsDecision | null => {
    const decision = rightsDecisionId ? rightsById.get(rightsDecisionId) : undefined;
    if (!decision || decision.subjectType !== subjectType || decision.subjectId !== subjectId || decision.partyId !== ownerPartyId) {
      collector.add(`${key}:rights`, 'PD_PARTY_DECISION_REQUIRED', '需要当事人决定', '该救济或权利处置必须由对应当事人明确决定，律师不能代为处分。');
      return null;
    }
    if (decision.choice === 'undecided' || !allowed.includes(decision.choice)) {
      collector.add(`${key}:rights-choice`, 'PD_PARTY_DECISION_REQUIRED', '需要当事人决定', '当事人选择尚未明确或不适用于该事项；不得由期限或律师复核推定。');
      return null;
    }
    return decision;
  };

  for (const [remedyId] of duplicates(remedies, (remedy) => remedy.remedyId)) {
    collector.add(`remedy:${remedyId}:duplicate`, 'PD_REMEDY_DUPLICATE', '救济事项重复', '同一救济事项 ID 重复，禁止自动合并期限或当事人决定。');
  }
  const remedyDeadlineJobs: Array<{ index: number; input: DeadlineInput }> = [];
  for (const [index, remedy] of remedies.entries()) {
    const key = nonempty(remedy?.remedyId) ? remedy.remedyId : `index-${index}`;
    if (!nonempty(remedy?.remedyId) || !partyById.has(remedy?.partyId)
      || !['appeal', 'retrial', 'enforcement', 'other'].includes(remedy?.kind)
      || !['service', 'effective'].includes(remedy?.trigger) || !validSource(remedy?.basisSource)
      || !validDeadlineRule(remedy)) {
      collector.add(`remedy:${key}:structure`, 'PD_REMEDY_INVALID', '救济期限结构需要修订', '救济事项必须具有当事人、起算口径、天数、历法及依据来源。');
      continue;
    }
    const party = partyById.get(remedy.partyId)!;
    const start = remedy.trigger === 'service' ? party.serviceDate : party.effectiveDate;
    if (!validDate(start)) {
      collector.add(`remedy:${key}:start`, 'PD_REMEDY_START_UNKNOWN', '救济期限起算日未知', '该方送达或生效日期未知，不能推定救济期限。');
      continue;
    }
    remedyDeadlineJobs.push({
      index,
      input: deadlineInput(`remedy-${token('deadline', `${key}:${index}`)}`, '判后救济期限（待律师确认）', start, remedy),
    });
  }
  const computedRemedyDeadlines = computePostDecisionDeadlines(remedyDeadlineJobs.map((job) => job.input));
  const remedyDeadlineByIndex = new Map(remedyDeadlineJobs.map((job, index) => [job.index, computedRemedyDeadlines[index]]));
  const remedyRows: LegalPostDecisionRemedyRow[] = remedies.map((remedy, index) => {
    const key = nonempty(remedy?.remedyId) ? remedy.remedyId : `index-${index}`;
    const deadline = remedyDeadlineByIndex.get(index) ?? null;
    if (deadline) {
      collector.add(`remedy:${key}:deadline-review`, 'PD_REMEDY_DEADLINE_REVIEW', '律师确认救济期限', '期限结果仅为计算辅助，律师须核对当前起算事实、历法、延期与适用依据。', 'review');
      if (validDate(input.asOf) && deadline.dueDate < input.asOf) {
        collector.add(`remedy:${key}:date-passed`, 'PD_REMEDY_DATE_PASSED', '救济期限日期已过', '基准日晚于计算日期；不据此自动认定权利丧失，仍须律师和当事人核查决定。', 'review');
      }
    }
    const rightsDecision = remedy && partyById.has(remedy.partyId)
      ? resolveRights('remedy', remedy.remedyId, remedy.rightsDecisionId, remedy.partyId, ['defer', 'elect', 'waive'], `remedy:${key}`)
      : null;
    return { remedy: clone(remedy), deadline, rightsDecision: rightsDecision ? clone(rightsDecision) : null };
  });

  const duplicateReceiptIds = duplicates(receipts, (receipt) => receipt.receiptId);
  const duplicateReceiptRefs = duplicates(receipts, (receipt) => receipt.uniqueReference);
  const conflictingRefs = new Set<string>();
  const conflictingIds = new Set<string>();
  for (const [receiptId, rows] of duplicateReceiptIds) {
    collector.add(`receipt:${receiptId}:duplicate-id`, 'PD_RECEIPT_DUPLICATE', '履行回执重复', '回执 ID 重复；仅相同回执可去重，冲突记录全部排除并待修订。');
    if (new Set(rows.map((row) => stableStringify(row))).size > 1) {
      conflictingIds.add(receiptId);
      for (const row of rows) if (nonempty(row.uniqueReference)) conflictingRefs.add(row.uniqueReference);
      collector.add(`receipt:${receiptId}:id-conflict`, 'PD_RECEIPT_CONFLICT', '履行回执内容冲突', '同一回执 ID 对应不同内容，不能选择性采纳。');
    }
  }
  for (const [reference, rows] of duplicateReceiptRefs) {
    collector.add(`receipt-ref:${reference}:duplicate`, 'PD_RECEIPT_DUPLICATE', '履行回执重复', '同一唯一回执引用重复，至多计入一次且必须修订重复记录。');
    const core = new Set(rows.map((row) => stableStringify({ ...row, receiptId: '' })));
    if (core.size > 1) {
      conflictingRefs.add(reference);
      collector.add(`receipt-ref:${reference}:conflict`, 'PD_RECEIPT_CONFLICT', '履行回执内容冲突', '同一唯一回执引用对应不同金额或主体等字段，整组不计入回收。');
    }
  }
  const canonicalByRef = new Map<string, LegalPostDecisionReceipt>();
  for (const [reference, rows] of duplicateReceiptRefs) {
    if (!conflictingRefs.has(reference)) {
      canonicalByRef.set(reference, [...rows].sort((left, right) => compareText(left.receiptId, right.receiptId))[0]);
    }
  }
  const validReceiptIds = new Set<string>();
  const receiptAliasById = new Map<string, LegalPostDecisionReceipt>();
  for (const [index, receipt] of receipts.entries()) {
    const key = nonempty(receipt?.receiptId) ? receipt.receiptId : `index-${index}`;
    const valid = nonempty(receipt?.receiptId) && nonempty(receipt?.uniqueReference)
      && Boolean(decimal(receipt?.amount, true)) && /^[A-Z]{3}$/.test(receipt?.currency ?? '')
      && partyById.has(receipt?.payerPartyId) && partyById.has(receipt?.payeePartyId)
      && validDate(receipt?.receivedAt) && validSource(receipt?.source)
      && !conflictingIds.has(receipt?.receiptId) && !conflictingRefs.has(receipt?.uniqueReference);
    if (!nonempty(receipt?.receiptId) || !nonempty(receipt?.uniqueReference) || !decimal(receipt?.amount, true)
      || !/^[A-Z]{3}$/.test(receipt?.currency ?? '') || !partyById.has(receipt?.payerPartyId)
      || !partyById.has(receipt?.payeePartyId) || !validDate(receipt?.receivedAt) || !validSource(receipt?.source)) {
      collector.add(`receipt:${key}:invalid`, 'PD_RECEIPT_INVALID', '履行回执需要修订', '回执必须具有唯一引用、正数金额、币种、双方、日期和来源；无效回执不计入履行。');
    }
    if (valid) validReceiptIds.add(receipt.receiptId);
  }
  for (const receipt of receipts) {
    if (!validReceiptIds.has(receipt.receiptId)) continue;
    const sameRef = receipts.filter((candidate) => candidate.uniqueReference === receipt.uniqueReference);
    const canonical = sameRef.length === 1 ? receipt : canonicalByRef.get(receipt.uniqueReference);
    if (canonical && !receiptAliasById.has(receipt.receiptId)) receiptAliasById.set(receipt.receiptId, canonical);
  }

  const duplicateAllocationIds = duplicates(allocations, (allocation) => allocation.allocationId);
  const conflictingAllocationIds = new Set<string>();
  for (const [allocationId, rows] of duplicateAllocationIds) {
    collector.add(`allocation:${allocationId}:duplicate`, 'PD_ALLOCATION_DUPLICATE', '履行分配重复', '分配 ID 重复；仅完全相同记录去重，冲突分配全部排除。');
    if (new Set(rows.map((row) => stableStringify(row))).size > 1) {
      conflictingAllocationIds.add(allocationId);
      collector.add(`allocation:${allocationId}:conflict`, 'PD_ALLOCATION_CONFLICT', '履行分配内容冲突', '同一分配 ID 的内容不一致，禁止选择性计入。');
    }
  }
  const canonicalAllocations = allocations.filter((allocation, index) => {
    if (!duplicateAllocationIds.has(allocation.allocationId)) return true;
    return allocations.findIndex((candidate) => candidate.allocationId === allocation.allocationId) === index;
  });
  const acceptedAllocations: LegalPostDecisionAllocation[] = [];
  for (const [index, allocation] of canonicalAllocations.entries()) {
    const key = nonempty(allocation?.allocationId) ? allocation.allocationId : `index-${index}`;
    const receipt = receiptAliasById.get(allocation?.receiptId);
    const obligation = obligationById.get(allocation?.obligationId);
    const amount = decimal(allocation?.amount, true);
    if (conflictingAllocationIds.has(allocation?.allocationId) || !receipt || !obligation || obligation.kind !== 'money'
      || !amount || !validSource(allocation?.source)) {
      collector.add(`allocation:${key}:invalid`, 'PD_ALLOCATION_INVALID', '履行分配需要修订', '分配必须唯一引用有效回执和金钱义务，具有正数金额及来源；无效分配不计入。');
      continue;
    }
    if (receipt.currency !== obligation.currency) {
      collector.add(`allocation:${key}:currency`, 'PD_CURRENCY_DIFFERENCE', '分配币种存在差异', '回执、分配与义务币种不一致，不能自动换算或抵销。');
      continue;
    }
    const accepted = { ...clone(allocation), receiptId: receipt.receiptId };
    acceptedAllocations.push(accepted);
    collector.add(`allocation:${key}:review`, 'PD_ALLOCATION_REVIEW', '律师确认履行分配', '律师须确认回执到本项主文义务的分配；当事人权利处分不因复核自动发生。', 'review');
  }

  const acceptedOtherDispositions: LegalPostDecisionOtherDisposition[] = [];
  const duplicateDispositionIds = duplicates(otherDispositions, (disposition) => disposition.dispositionId);
  const conflictingDispositionIds = new Set<string>();
  for (const [dispositionId, rows] of duplicateDispositionIds) {
    collector.add(`disposition:${dispositionId}:duplicate`, 'PD_DISPOSITION_DUPLICATE', '其他处置记录重复', '其他处置 ID 重复，禁止自动合并或重复扣减。');
    if (new Set(rows.map((row) => stableStringify(row))).size > 1) {
      conflictingDispositionIds.add(dispositionId);
      collector.add(`disposition:${dispositionId}:conflict`, 'PD_DISPOSITION_CONFLICT', '其他处置内容冲突', '同一其他处置 ID 对应不同内容，整组不计入确认应付守恒。');
    }
  }
  const seenDispositions = new Set<string>();
  for (const [index, disposition] of otherDispositions.entries()) {
    const key = nonempty(disposition?.dispositionId) ? disposition.dispositionId : `index-${index}`;
    if (seenDispositions.has(disposition?.dispositionId)) continue;
    seenDispositions.add(disposition?.dispositionId);
    if (conflictingDispositionIds.has(disposition?.dispositionId)) continue;
    const obligation = obligationById.get(disposition?.obligationId);
    if (!obligation || !validSources(disposition?.evidence) || !validDate(disposition?.effectiveDate)
      || (obligation?.kind === 'money' && !decimal(disposition?.amount))) {
      collector.add(`disposition:${key}:invalid`, 'PD_DISPOSITION_INVALID', '其他处置需要修订', '其他处置必须关联义务、有效日期和证据；金钱金额必须为非负十进制字符串。');
      continue;
    }
    const rights = resolveRights('other-disposition', disposition.dispositionId, disposition.partyDecisionId,
      obligation.creditorPartyId, ['approve', 'reject'], `disposition:${key}`);
    if (!rights || rights.choice !== 'approve') continue;
    acceptedOtherDispositions.push(clone(disposition));
    collector.add(`disposition:${key}:review`, 'PD_ALLOCATION_REVIEW', '律师确认其他处置分配', '律师须确认有证据的其他处置与本项义务的对应关系；处分决定仍归属于当事人。', 'review');
  }

  const acceptedNonMoneyPerformances: LegalPostDecisionNonMoneyPerformance[] = [];
  const duplicatePerformanceIds = duplicates(nonMoneyPerformances, (performance) => performance.performanceId);
  const conflictingPerformanceIds = new Set<string>();
  for (const [performanceId, rows] of duplicatePerformanceIds) {
    collector.add(`performance:${performanceId}:duplicate`, 'PD_PERFORMANCE_DUPLICATE', '非金钱履行记录重复', '非金钱履行 ID 重复，禁止自动合并。');
    if (new Set(rows.map((row) => stableStringify(row))).size > 1) {
      conflictingPerformanceIds.add(performanceId);
      collector.add(`performance:${performanceId}:conflict`, 'PD_PERFORMANCE_CONFLICT', '非金钱履行内容冲突', '同一非金钱履行 ID 的内容不同，整组不计入完成状态。');
    }
  }
  const seenPerformances = new Set<string>();
  for (const [index, performance] of nonMoneyPerformances.entries()) {
    const key = nonempty(performance?.performanceId) ? performance.performanceId : `index-${index}`;
    if (seenPerformances.has(performance?.performanceId)) continue;
    seenPerformances.add(performance?.performanceId);
    if (conflictingPerformanceIds.has(performance?.performanceId)) continue;
    const obligation = obligationById.get(performance?.obligationId);
    if (!obligation || obligation.kind !== 'non-money' || !['complete', 'partial', 'failed'].includes(performance?.status)
      || !validDate(performance?.performedAt) || !validSources(performance?.evidence)) {
      collector.add(`performance:${key}:invalid`, 'PD_PERFORMANCE_INVALID', '非金钱履行需要修订', '非金钱履行必须关联非金钱义务，并记录状态、日期和证据。');
      continue;
    }
    acceptedNonMoneyPerformances.push(clone(performance));
    collector.add(`performance:${key}:review`, 'PD_ALLOCATION_REVIEW', '律师确认非金钱履行', '律师须对照主文和证据确认非金钱履行状态，系统不自动作法律完成结论。', 'review');
  }

  const obligationDeadlineJobs: Array<{ key: string; input: DeadlineInput }> = [];
  for (const [index, obligation] of obligations.entries()) {
    const key = nonempty(obligation?.obligationId) ? obligation.obligationId : `index-${index}`;
    if (!obligation?.due || !validDeadlineRule(obligation.due) || !['service', 'effective', 'fixed'].includes(obligation.due.trigger)) {
      collector.add(`obligation:${key}:due`, 'PD_DUE_DATE_UNKNOWN', '履行期限未知', '履行期限必须具有明确起算口径、天数和历法。');
      continue;
    }
    let start: string | null | undefined;
    if (obligation.due.trigger === 'fixed') start = obligation.due.fixedDate;
    else {
      const party = obligation.due.partyId ? partyById.get(obligation.due.partyId) : partyById.get(obligation.obligorPartyId);
      start = obligation.due.trigger === 'service' ? party?.serviceDate : party?.effectiveDate;
    }
    if (!validDate(start)) {
      collector.add(`obligation:${key}:due-start`, 'PD_DUE_DATE_UNKNOWN', '履行期限起算日未知', '履行期限起算日期未知，不得默认已到期。');
      continue;
    }
    obligationDeadlineJobs.push({ key, input: deadlineInput(`obligation-${token('due', key)}`, '判后履行期限（待律师确认）', start, obligation.due) });
  }
  const obligationDeadlines = computePostDecisionDeadlines(obligationDeadlineJobs.map((job) => job.input));
  const dueByObligation = new Map(obligationDeadlineJobs.map((job, index) => [job.key, obligationDeadlines[index].dueDate]));

  const moneyRows: LegalPostDecisionMoneyRow[] = [];
  const nonMoneyRows: LegalPostDecisionNonMoneyRow[] = [];
  for (const [index, obligation] of obligations.entries()) {
    const key = nonempty(obligation?.obligationId) ? obligation.obligationId : `index-${index}`;
    const dueDate = dueByObligation.get(key) ?? null;
    if (obligation.kind === 'money') {
      if (duplicateObligationIds.has(obligation.obligationId)) {
        moneyRows.push({
          obligationId: obligation.obligationId,
          currency: nonempty(obligation.currency) ? obligation.currency : null,
          confirmedPayable: null, allocatedPerformance: null, unperformed: null,
          evidencedOtherDisposition: null, overAllocatedAmount: null, dueDate, conserved: false,
        });
        continue;
      }
      const payable = decimal(obligation.amount);
      const rows = acceptedAllocations.filter((allocation) => allocation.obligationId === obligation.obligationId);
      const dispositions = acceptedOtherDispositions.filter((disposition) => disposition.obligationId === obligation.obligationId);
      const performedValue = sum(rows.map((allocation) => decimal(allocation.amount, true)!));
      const otherValue = sum(dispositions.map((disposition) => decimal(disposition.amount)!));
      let unperformed: string | null = null;
      let overAllocated: string | null = null;
      let conserved = false;
      if (payable) {
        const remainder = subtract(subtract(payable, performedValue), otherValue);
        if (compareDecimal(remainder, ZERO_DECIMAL) >= 0) {
          unperformed = decimalToString(remainder);
          overAllocated = zero();
          conserved = true;
          if (compareDecimal(remainder, ZERO_DECIMAL) > 0) {
            collector.add(`obligation:${key}:open`, 'PD_UNPERFORMED_BALANCE', '仍有未履行余额', '本项确认应付仍有未履行余额；不自动生成执行申请或对外通知。', 'review');
          }
        } else {
          overAllocated = decimalToString(subtract(ZERO_DECIMAL, remainder));
          collector.add(`obligation:${key}:over`, 'PD_OBLIGATION_OVER_ALLOCATED', '义务分配或其他处置超额', '已履行分配与有证据其他处置超过确认应付；未履行保持未知，超额不得抵销其他义务。');
        }
      }
      moneyRows.push({
        obligationId: obligation.obligationId,
        currency: nonempty(obligation.currency) ? obligation.currency : null,
        confirmedPayable: payable ? decimalToString(payable) : null,
        allocatedPerformance: decimalToString(performedValue),
        unperformed,
        evidencedOtherDisposition: decimalToString(otherValue),
        overAllocatedAmount: overAllocated,
        dueDate,
        conserved,
      });
    } else if (obligation.kind === 'non-money') {
      if (duplicateObligationIds.has(obligation.obligationId)) {
        nonMoneyRows.push({ obligationId: obligation.obligationId, status: 'unknown', performanceIds: [], otherDispositionIds: [], dueDate });
        continue;
      }
      const performances = acceptedNonMoneyPerformances.filter((performance) => performance.obligationId === obligation.obligationId);
      const dispositions = acceptedOtherDispositions.filter((disposition) => disposition.obligationId === obligation.obligationId);
      let status: LegalPostDecisionNonMoneyRow['status'] = 'unknown';
      if (!performances.length && !dispositions.length) status = 'unperformed';
      else if (performances.length === 1 && !dispositions.length) {
        status = performances[0].status === 'complete' ? 'performed' : performances[0].status === 'partial' ? 'partially-performed' : 'unperformed';
      } else if (!performances.length && dispositions.length === 1) status = 'otherwise-disposed';
      else {
        collector.add(`obligation:${key}:non-money-conflict`, 'PD_NON_MONEY_DIFFERENCE', '非金钱履行状态存在差异', '多项履行或其他处置不能自动合并为完成，请修订并明确当前状态。');
      }
      if (status === 'partially-performed' || status === 'unperformed') {
        collector.add(`obligation:${key}:non-money-open`, 'PD_NON_MONEY_OPEN', '非金钱义务仍未完成', '非金钱义务仍待履行或仅部分履行；不自动申请强制执行。', 'review');
      }
      nonMoneyRows.push({
        obligationId: obligation.obligationId,
        status,
        performanceIds: performances.map((performance) => performance.performanceId).sort(compareText),
        otherDispositionIds: dispositions.map((disposition) => disposition.dispositionId).sort(compareText),
        dueDate,
      });
    }
  }

  const receiptRows: LegalPostDecisionReceiptRow[] = receipts.map((receipt) => {
    const canonical = receiptAliasById.get(receipt.receiptId);
    const status: LegalPostDecisionReceiptRow['status'] = conflictingRefs.has(receipt.uniqueReference) || conflictingIds.has(receipt.receiptId)
      ? 'conflict-excluded'
      : !validReceiptIds.has(receipt.receiptId) ? 'invalid-excluded'
        : canonical === receipt ? 'counted-once' : 'duplicate-excluded';
    const relevant = canonical === receipt
      ? acceptedAllocations.filter((allocation) => allocation.receiptId === canonical.receiptId) : [];
    const allocated = sum(relevant.map((allocation) => decimal(allocation.amount, true)!));
    const amount = decimal(receipt.amount, true);
    let unallocated: string | null = null;
    let over: string | null = null;
    if (status === 'counted-once' && amount) {
      const remainder = subtract(amount, allocated);
      unallocated = compareDecimal(remainder, ZERO_DECIMAL) >= 0 ? decimalToString(remainder) : zero();
      over = compareDecimal(remainder, ZERO_DECIMAL) < 0 ? decimalToString(subtract(ZERO_DECIMAL, remainder)) : zero();
      const key = nonempty(receipt.receiptId) ? receipt.receiptId : token('receipt', stableStringify(receipt));
      if (compareDecimal(remainder, ZERO_DECIMAL) < 0) {
        collector.add(`receipt:${key}:over`, 'PD_RECEIPT_OVER_ALLOCATED', '回执分配超额', '回执分配合计超过回执金额，超额部分不得静默抵销其他义务。');
      } else if (compareDecimal(remainder, ZERO_DECIMAL) > 0) {
        collector.add(`receipt:${key}:unallocated`, 'PD_RECEIPT_UNALLOCATED', '回执尚有未分配金额', '回执存在未分配余额，律师须核查用途，不得自动计入其他义务。', 'review');
      }
    }
    return {
      receipt: clone(receipt), status, canonicalReceiptId: canonical?.receiptId ?? null,
      allocatedTotal: status === 'counted-once' ? decimalToString(allocated) : null,
      unallocatedAmount: unallocated, overAllocatedAmount: over,
    };
  });

  const issueSeeds = collector.seeds;
  const detailCore = {
    classification: 'sensitive-post-decision-detail' as const,
    disclosure: 'separate-authorization-required' as const,
    input,
    lineageId,
    revision,
    moneyObligations: moneyRows.sort((left, right) => compareText(left.obligationId, right.obligationId)),
    nonMoneyObligations: nonMoneyRows.sort((left, right) => compareText(left.obligationId, right.obligationId)),
    receipts: receiptRows,
    remedies: remedyRows,
    acceptedAllocations,
    acceptedOtherDispositions,
    acceptedNonMoneyPerformances,
    issueSeeds,
    revisionHistory,
    externalSubmission: false as const,
    appealFiled: false as const,
    enforcementApplicationSubmitted: false as const,
  };
  const issues = materializeIssues(issueSeeds, reviewDecisions, revision);
  const summary = summarize(input, moneyRows, nonMoneyRows, receiptRows, remedyRows, issues);
  const currentReviewSummary = reviewSummary(issues, revision);
  const sourceFingerprint = sha256Hex(stableStringify({
    schema: 'legal-post-decision-source-v1', input, lineageId, revision, reviewDecisions, revisionHistory,
  }));
  const result: LegalPostDecisionResult = {
    schemaVersion: 1,
    kind: 'legal-post-decision',
    lineageId,
    revision,
    asOf: nonempty(input.asOf) ? input.asOf : '',
    status: currentReviewSummary.reviseRequiredCount > 0 || currentReviewSummary.rejectedCount > 0
      ? 'needs-revision' : currentReviewSummary.pendingCount > 0 ? 'pending-review' : 'reconciled',
    sourceFingerprint,
    summary,
    issues,
    reviewSummary: currentReviewSummary,
    reviewDecisions,
    revisionCount: revisionHistory.length,
    documentStatus: 'working-draft',
    externalSubmission: false,
    appealFiled: false,
    enforcementApplicationSubmitted: false,
    rightsDispositionDecidedByLawyer: false,
    disclaimer: DISCLAIMER,
  };
  return { result, detail: detailCore };
}

export function applyLegalPostDecisionRevisionChanges(
  base: LegalPostDecisionInput,
  changes: readonly LegalPostDecisionRevisionChange[],
): { input: LegalPostDecisionInput; applied: LegalPostDecisionAppliedRevisionChange[] } {
  if (!Array.isArray(changes) || !changes.length || changes.length > 50) throw new Error('每次判后修订需包含 1–50 项结构化变更');
  const next = clone(base);
  const paths = new Set<string>();
  const applied: LegalPostDecisionAppliedRevisionChange[] = [];
  for (const change of changes) {
    if (!change || !nonempty(change.path) || change.path.length > 200 || !nonempty(change.reason) || change.reason.length > 500
      || !nonempty(change.changedBy) || change.changedBy.length > 200
      || !Number.isSafeInteger(change.changedAt) || change.changedAt < 0) throw new Error('判后修订路径、值、理由、修订人或时间无效');
    const path = change.path;
    if (paths.has(path) || [...paths].some((other) => path.startsWith(`${other}.`) || other.startsWith(`${path}.`))) {
      throw new Error('同一判后修订不得重复或嵌套修改同一路径');
    }
    paths.add(path);
    if (!/^[A-Za-z][A-Za-z0-9]*(?:\.(?:[A-Za-z][A-Za-z0-9]*|0|[1-9]\d*))*$/.test(path)) throw new Error('判后修订路径格式无效');
    const segments = path.split('.');
    if (segments.length > 8 || segments.some((segment: string) => FORBIDDEN_SEGMENTS.has(segment)) || !ROOTS.has(segments[0])) {
      throw new Error('判后修订只能修改判后业务字段');
    }
    if (segments.length === 1 && !ARRAY_ROOTS.has(segments[0]) && !['asOf', 'decision'].includes(segments[0])) {
      throw new Error('判后修订根字段无效');
    }
    let parent: unknown = next;
    for (let index = 0; index < segments.length - 1; index += 1) {
      const segment = segments[index];
      if (Array.isArray(parent)) {
        if (!/^\d+$/.test(segment) || Number(segment) >= parent.length) throw new Error('判后修订数组索引不存在；新增记录请替换完整数组');
        parent = parent[Number(segment)];
      } else if (parent && typeof parent === 'object' && Object.prototype.hasOwnProperty.call(parent, segment)) {
        parent = (parent as Record<string, unknown>)[segment];
      } else throw new Error('判后修订必须指向当前已有字段');
      if (parent === null || parent === undefined) throw new Error('判后修订不得穿过未知值');
    }
    const leaf = segments[segments.length - 1];
    let previousValue: unknown;
    if (Array.isArray(parent)) {
      if (!/^\d+$/.test(leaf) || Number(leaf) >= parent.length) throw new Error('判后修订数组索引不存在');
      previousValue = parent[Number(leaf)];
      parent[Number(leaf)] = clone(change.value);
    } else if (parent && typeof parent === 'object' && (segments.length === 1 || Object.prototype.hasOwnProperty.call(parent, leaf))) {
      previousValue = (parent as Record<string, unknown>)[leaf];
      (parent as Record<string, unknown>)[leaf] = clone(change.value);
    } else throw new Error('判后修订必须指向当前已有字段');
    if (stableStringify(previousValue) === stableStringify(change.value)) throw new Error('判后修订值未发生变化');
    const serialized = JSON.stringify(change.value);
    if (serialized === undefined || serialized.length > 100_000) throw new Error('判后修订值必须是最大 100000 字符的 JSON');
    applied.push({ ...clone(change), previousValue: clone(previousValue) });
  }
  return { input: next, applied };
}

/** Ordinary artifact projection: no party names, case number, operative text, sources or receipt references. */
export function legalPostDecisionPublicArtifact(result: LegalPostDecisionResult): unknown {
  return {
    schemaVersion: result.schemaVersion,
    kind: result.kind,
    lineageId: result.lineageId,
    revision: result.revision,
    asOf: result.asOf,
    status: result.status,
    sourceFingerprint: result.sourceFingerprint,
    summary: result.summary,
    issues: result.issues.map((issue) => ({
      id: issue.id, fingerprint: issue.fingerprint, revision: issue.revision, status: issue.status,
      resolution: issue.resolution, code: issue.code, title: issue.title, severity: issue.severity,
    })),
    reviewSummary: result.reviewSummary,
    revisionCount: result.revisionCount,
    documentStatus: result.documentStatus,
    externalSubmission: false,
    appealFiled: false,
    enforcementApplicationSubmitted: false,
    rightsDispositionDecidedByLawyer: false,
    disclaimer: result.disclaimer,
  };
}

export function legalPostDecisionMarkdown(result: LegalPostDecisionResult): string {
  const lines = [
    '# 判后义务、救济与履行回收工作底稿', '',
    '> 工作草稿；不是法院、调解组织或执行机关出具的 official/final 结论。', '',
    `- 当前 revision：${result.revision}`,
    `- 来源指纹：${result.sourceFingerprint}`,
    `- 状态：${result.status}`,
    `- 守恒状态：${result.summary.conserved ? '当前已知金额守恒' : '存在未知、差异或超额，未通过守恒'}`,
    `- 回收状态：${result.summary.recoveryStatus}`, '',
    '## 金钱义务聚合', '',
  ];
  if (!result.summary.currencyTotals.length) lines.push('无可用金钱义务聚合。');
  for (const total of result.summary.currencyTotals) {
    lines.push(`### ${total.currency}`, '');
    lines.push(`- 确认应付：${total.confirmedPayable ?? '待核查'}`);
    lines.push(`- 已履行分配：${total.allocatedPerformance ?? '待核查'}`);
    lines.push(`- 未履行：${total.unperformed ?? '待核查'}`);
    lines.push(`- 有证据其他处置：${total.evidencedOtherDisposition ?? '待核查'}`);
    lines.push(`- 义务超额（不抵销其他义务）：${total.overAllocatedAmount}`);
    lines.push(`- 回执未分配/超额分配：${total.receiptUnallocatedAmount} / ${total.receiptOverAllocatedAmount}`, '');
  }
  lines.push('## 非金钱与救济聚合', '',
    `- 非金钱义务：共 ${result.summary.nonMoneyObligationCount} 项，已完成/有证据其他处置 ${result.summary.performedNonMoneyCount} 项，未决 ${result.summary.openNonMoneyCount} 项，未知 ${result.summary.unknownNonMoneyCount} 项。`,
    `- 救济期限：共 ${result.summary.remedyCount} 项，计算日期早于基准日 ${result.summary.remedyDatePassedCount} 项；日期经过不等于权利自动丧失。`,
    `- 送达/生效未知：${result.summary.serviceUnknownCount} / ${result.summary.effectivenessUnknownCount} 方。`, '',
    '## 当前问题', '');
  if (!result.issues.length) lines.push('无。');
  for (const issue of result.issues) lines.push(`- ${issue.code}：${issue.title}（${issue.status}）`);
  lines.push('', '## 边界', '', `- ${result.disclaimer}`,
    '- 普通成果不含当事人名称、案号、主文原文、来源定位、回执唯一引用或逐项敏感明细；这些内容仅在单独授权且绑定当前指纹后导出。');
  return lines.join('\n');
}

export function assertLegalPostDecisionSensitiveAuthorization(
  result: LegalPostDecisionResult,
  authorization: LegalPostDecisionSensitiveAuthorization | undefined,
): void {
  if (!authorization || authorization.approved !== true || !nonempty(authorization.authorizationId)
    || !nonempty(authorization.authorizedBy) || !Number.isSafeInteger(authorization.authorizedAt) || authorization.authorizedAt < 0
    || authorization.revision !== result.revision || authorization.sourceFingerprint !== result.sourceFingerprint) {
    throw new Error('敏感判后明细需要绑定当前 revision 与 sourceFingerprint 的独立授权');
  }
}
