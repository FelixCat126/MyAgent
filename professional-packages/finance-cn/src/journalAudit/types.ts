import type { CnyAmount, Direction, FinancePeriod, FinanceSourceRef } from '../types';
import type { FinanceAccountCategory } from '../accounting-types';
import type { FinanceWorkbookSpec } from '../engine-types';

/** 差错：确定违反簿记规则；疑似：需核实；提示：需职业判断。 */
export type JournalAuditSeverity = 'error' | 'warning' | 'info';
export type JournalAuditRuleCategory =
  | 'arithmetic' | 'completeness' | 'account' | 'balance' | 'duplicate' | 'period' | 'closing' | 'tax' | 'pattern' | 'control';

/** 由《企业会计准则——应用指南》常用科目编码与名称解析的语义角色，仅用于确定性规则。 */
export type JournalAccountRole =
  | 'unresolved' | 'cash' | 'bank' | 'other-money' | 'receivable' | 'prepayment' | 'provision' | 'inventory'
  | 'work-in-progress' | 'fixed-asset' | 'accumulated-depreciation' | 'construction-in-progress' | 'fixed-asset-clearing'
  | 'intangible' | 'accumulated-amortization' | 'long-term-prepaid' | 'payable' | 'advance-receipt' | 'tax'
  | 'payroll-payable' | 'other-payable' | 'borrowing' | 'paid-in-capital' | 'capital-reserve' | 'surplus-reserve'
  | 'current-year-profit' | 'profit-distribution' | 'revenue' | 'other-income' | 'cost' | 'expense' | 'impairment-loss'
  | 'non-operating-expense' | 'income-tax';

export type JournalVatDetail = 'input' | 'input-transfer' | 'output' | 'other';
export type JournalRoleBasis = 'name+code' | 'name' | 'code' | 'none';

export interface JournalRuleDefinition {
  id: string;
  category: JournalAuditRuleCategory;
  severity: JournalAuditSeverity;
  title: string;
  /** 判断逻辑，供使用者核对规则到底检查了什么。 */
  description: string;
  /** 规则依据；不是法律意见或鉴证结论。 */
  basis: string;
  suggestion: string;
}

export interface JournalAuditOptions {
  /** 缺省 true。false 时不输出“提示”级发现，只保留差错与疑似。 */
  informational?: boolean;
}

export interface JournalLine {
  voucherId: string;
  lineId: string;
  /** 规范化 ISO 日期；无法解析时为 null。 */
  date: string | null;
  accountCode: string;
  accountName: string;
  summary: string;
  /** 借方 − 贷方的带符号净额；负数表示贷方。 */
  net: CnyAmount;
  debit: CnyAmount;
  credit: CnyAmount;
  inPeriod: boolean;
  rowNumber: number;
  counterparty: string;
  documentId: string;
  source: FinanceSourceRef;
}

export interface JournalVoucher {
  voucherId: string;
  date: string | null;
  dates: string[];
  lines: JournalLine[];
  debit: CnyAmount;
  credit: CnyAmount;
  difference: CnyAmount;
}

export interface JournalAccount {
  code: string;
  name: string;
  /** 科目表类别；无科目表时取角色类别，仍未知时为 null。 */
  category: FinanceAccountCategory | null;
  /** 用于余额方向检查的正常余额方向；未知时为 null。 */
  normalDirection: Direction | null;
  role: JournalAccountRole;
  roleLabel: string;
  roleBasis: JournalRoleBasis;
  vatDetail: JournalVatDetail | null;
  leaf: boolean;
  childCodes: string[];
  /** 余额方向检查所需的期初净额是否来自真实期初来源。 */
  inChart: boolean;
}

export type JournalDiagnosticMethod = 'exact-line' | 'divide-2' | 'divide-9-shift' | 'divide-9-transpose' | 'manual';

export interface JournalDiagnostic {
  method: JournalDiagnosticMethod;
  message: string;
  lineIds: string[];
}

export interface JournalFinding {
  id: string;
  fingerprint: string;
  ruleId: string;
  severity: JournalAuditSeverity;
  severityLabel: '差错' | '疑似' | '提示';
  category: JournalAuditRuleCategory;
  categoryLabel: string;
  title: string;
  /** 一行定位：凭证/行或科目范围，供表格与对话摘要直接展示。 */
  subject: string;
  message: string;
  explanation: string;
  suggestion: string;
  basis: string;
  voucherIds: string[];
  lineIds: string[];
  accountCodes: string[];
  amount: CnyAmount;
  date: string | null;
  sourceRefs: FinanceSourceRef[];
  details: Array<{ label: string; value: string }>;
  diagnostics: JournalDiagnostic[];
}

export interface JournalCorrectionLine {
  accountCode: string;
  accountName: string;
  debit: CnyAmount;
  credit: CnyAmount;
}

export interface JournalCorrection {
  findingId: string;
  kind: 'side-flip' | 'reversal' | 'pl-close';
  note: string;
  lines: JournalCorrectionLine[];
  /** 建议分录的单行可读文本；lines 仍是结构化依据。 */
  text: string;
}

export interface JournalBalanceRow {
  accountCode: string;
  accountName: string;
  category: FinanceAccountCategory | null;
  normalDirection: Direction | null;
  openingProvided: boolean;
  openingDebit: CnyAmount;
  openingCredit: CnyAmount;
  periodDebit: CnyAmount;
  periodCredit: CnyAmount;
  closingDebit: CnyAmount;
  closingCredit: CnyAmount;
  abnormal: boolean;
  /** 期间内滚动余额首次与正常方向相反的日期及金额；无则为 null。 */
  runningAbnormalDate: string | null;
  runningAbnormalAmount: CnyAmount;
  lineCount: number;
}

export interface JournalRuleCount {
  ruleId: string;
  severity: JournalAuditSeverity;
  severityLabel: '差错' | '疑似' | '提示';
  title: string;
  count: number;
}

export interface JournalRuleStatus {
  ruleId: string;
  status: 'run' | 'skipped';
  reason: string;
}

export interface FinanceJournalAuditSummary {
  voucherCount: number;
  lineCount: number;
  invalidRowCount: number;
  accountCount: number;
  openingProvided: boolean;
  chartProvided: boolean;
  periodProvided: boolean;
  totalDebit: CnyAmount;
  totalCredit: CnyAmount;
  totalDifference: CnyAmount;
  balanced: boolean;
  unbalancedVoucherCount: number;
  errorCount: number;
  warningCount: number;
  infoCount: number;
  findingCounts: JournalRuleCount[];
  /** 全部“差错”级发现均为零时为 true；不表示账簿已被鉴证。 */
  pass: boolean;
}

export interface FinanceJournalAuditResult {
  schemaVersion: 1;
  generatorVersion: 'finance-cn-1.12.0';
  requestId: string;
  title: string;
  /** 未显式提供时取自凭证日期范围，此时 periodSource 为 derived。 */
  period: FinancePeriod | null;
  periodSource: 'provided' | 'derived' | 'unavailable';
  resultFingerprint: string;
  options: Required<JournalAuditOptions>;
  sources: Array<{
    id: string;
    kind: 'vouchers' | 'accounts' | 'opening-balances';
    name: string;
    sheet: string;
    range: string;
    hasHeader: boolean;
    recordCount: number;
    sha256: string;
  }>;
  summary: FinanceJournalAuditSummary;
  findings: JournalFinding[];
  corrections: JournalCorrection[];
  balances: JournalBalanceRow[];
  roleResolution: Array<{
    accountCode: string;
    accountName: string;
    role: JournalAccountRole;
    roleLabel: string;
    roleBasis: JournalRoleBasis;
  }>;
  ruleStatuses: JournalRuleStatus[];
  rules: JournalRuleDefinition[];
  /** 仅在宿主真实发布回执登记后出现；计划不是成果。 */
  publications?: Array<Record<string, unknown>>;
  boundaries: string[];
  externalPosting: false;
  ledgerWriteback: false;
  externalSubmission: false;
}

export interface FinanceJournalAuditCheckpoint {
  kind: 'finance-journal-audit';
  schemaVersion: 1;
  requestId: string;
  resultFingerprint: string;
  result: FinanceJournalAuditResult;
  deliveryPreparations: unknown[];
  publications: unknown[];
}

export interface FinanceJournalAuditDeliveryPlan {
  generationId: string;
  sourceRequestId: string;
  revision: number;
  mode: 'draft';
  testDraft: false;
  scope: 'sensitive-detail';
  resultFingerprint: string;
  document: { name: string; format: 'docx'; content: { format: 'markdown'; text: string } };
  pdf: { name: string; format: 'pdf'; content: { format: 'markdown'; text: string } };
  workbook: FinanceWorkbookSpec;
  archive: {
    name: string;
    entries: Array<
      | { kind: 'artifact-step'; stepId: 'render-document' | 'render-pdf' | 'render-workbook'; path: 'artifact'; name: string }
      | { kind: 'inline-json'; name: string; content: unknown }
    >;
    manifest: { name: 'manifest.json'; content: Record<string, unknown> };
  };
}
