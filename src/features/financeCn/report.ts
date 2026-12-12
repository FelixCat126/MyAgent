import { sumCny } from './money';
import type {
  FinanceException,
  MatchGroup,
  ReconciliationResult,
  ReconciliationSummary,
} from './types';

export type ReconciliationReportInput = Omit<ReconciliationResult, 'summary'> & {
  summary?: ReconciliationSummary;
};

export interface ReconciliationExceptionRow {
  code: FinanceException['code'];
  severity: FinanceException['severity'];
  message: string;
  recordIds: string[];
  candidateIds: string[];
  sourceCells: string[];
}

/** Recompute the summary from records and groups rather than trusting persisted totals. */
export function summarizeReconciliation(result: ReconciliationReportInput): ReconciliationSummary {
  const groupedInvoiceIds = new Set(result.groups.flatMap((group) => group.invoiceIds));
  const groupedBankIds = new Set(result.groups.flatMap((group) => group.bankTransactionIds));
  const allocationGroups = result.groups.filter((group) => !group.groupOnly);
  const groupOnlyGroups = result.groups.filter((group) => group.groupOnly);
  return {
    invoiceCount: result.invoices.length,
    bankTransactionCount: result.bankTransactions.length,
    ledgerEntryCount: result.ledgerEntries.length,
    matchGroupCount: result.groups.length,
    allocationGroupCount: allocationGroups.length,
    groupOnlyCount: groupOnlyGroups.length,
    invoiceTotal: sumCny(result.invoices.map((record) => record.amount)),
    bankTransactionTotal: sumCny(result.bankTransactions.map((record) => record.amount)),
    matchedAmount: sumCny(result.groups.map((group) => group.matchedAmount)),
    groupOnlyAmount: sumCny(groupOnlyGroups.map((group) => group.invoiceTotal)),
    unmatchedInvoiceAmount: sumCny(result.invoices.filter((record) => !groupedInvoiceIds.has(record.id)).map((record) => record.amount)),
    unmatchedBankTransactionAmount: sumCny(result.bankTransactions.filter((record) => !groupedBankIds.has(record.id)).map((record) => record.amount)),
    partialInvoiceAmount: sumCny(allocationGroups.map((group) => group.invoiceRemainder)),
    excessBankTransactionAmount: sumCny(allocationGroups.map((group) => group.bankRemainder)),
    exceptionCount: result.exceptions.length,
  };
}

export function reconciliationExceptionRows(result: ReconciliationReportInput): ReconciliationExceptionRow[] {
  return result.exceptions.map((exception) => ({
    code: exception.code,
    severity: exception.severity,
    message: exception.message,
    recordIds: [...exception.recordIds],
    candidateIds: [...exception.candidateIds],
    sourceCells: exception.sourceRefs.map((source) => source.address),
  }));
}

function markdownText(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function allocationText(group: MatchGroup): string {
  if (group.groupOnly) return '无（group-only，不逐笔分摊）';
  return group.allocations.map((allocation) => `${allocation.invoiceId} ↔ ${allocation.bankTransactionId} = ${allocation.amount}`).join('；');
}

/** A deterministic, review-oriented Markdown explanation; it never claims write-back or tax treatment. */
export function reconciliationToMarkdown(result: ReconciliationResult): string {
  const summary = summarizeReconciliation(result);
  const lines = [
    '# 财务对账说明',
    '',
    '> 本说明仅由确定性规则生成，供人工复核；未调用模型，不执行自动核销、写回、外币换算或税务判断。',
    '',
    '## 汇总',
    '',
    '| 指标 | 值 |',
    '| --- | ---: |',
    `| 发票记录数 | ${summary.invoiceCount} |`,
    `| 银行流水记录数 | ${summary.bankTransactionCount} |`,
    `| 账簿分录记录数 | ${summary.ledgerEntryCount} |`,
    `| 匹配组 / 含分配组 / 仅建组 | ${summary.matchGroupCount} / ${summary.allocationGroupCount} / ${summary.groupOnlyCount} |`,
    `| 发票总额（CNY） | ${summary.invoiceTotal} |`,
    `| 银行流水总额（CNY） | ${summary.bankTransactionTotal} |`,
    `| 已明确分配金额（CNY） | ${summary.matchedAmount} |`,
    `| N:M 仅建组金额（CNY） | ${summary.groupOnlyAmount} |`,
    `| 未入组发票金额（CNY） | ${summary.unmatchedInvoiceAmount} |`,
    `| 未入组银行流水金额（CNY） | ${summary.unmatchedBankTransactionAmount} |`,
    `| 部分匹配发票余额（CNY） | ${summary.partialInvoiceAmount} |`,
    `| 超额银行流水余额（CNY） | ${summary.excessBankTransactionAmount} |`,
    `| 异常行数 | ${summary.exceptionCount} |`,
    '',
    '## 匹配组与分配',
    '',
    '| 匹配组 | 类型 / 状态 | 发票 | 银行流水 | 发票总额 | 流水总额 | 已分配 | allocation |',
    '| --- | --- | --- | --- | ---: | ---: | ---: | --- |',
  ];
  if (!result.groups.length) lines.push('| 无 | — | — | — | 0.00 | 0.00 | 0.00 | 无 |');
  for (const group of result.groups) {
    lines.push(`| ${markdownText(group.id)} | ${group.kind} / ${group.status} | ${markdownText(group.invoiceIds.join(', '))} | ${markdownText(group.bankTransactionIds.join(', '))} | ${group.invoiceTotal} | ${group.bankTotal} | ${group.matchedAmount} | ${markdownText(allocationText(group))} |`);
  }
  lines.push('', '## 异常行', '', '| 代码 | 级别 | 记录 | 来源单元格 | 说明 |', '| --- | --- | --- | --- | --- |');
  const rows = reconciliationExceptionRows(result);
  if (!rows.length) lines.push('| 无 | — | — | — | 未发现异常 |');
  for (const row of rows) {
    lines.push(`| ${row.code} | ${row.severity} | ${markdownText(row.recordIds.join(', ') || '—')} | ${markdownText(row.sourceCells.join(', ') || '—')} | ${markdownText(row.message)} |`);
  }
  lines.push(
    '',
    '## 复核边界',
    '',
    '- 强引用部分或超额匹配只分配可守恒金额，余额仍保留为异常，不做静默容差。',
    '- N:M 仅在双侧记录均不少于两条且总额相等时建立 group-only 组；其 matchedAmount 为 0.00，不生成逐笔 allocation。',
    '- 歧义、替代解、重复业务键和重复占用均不自动选择。账簿分录只通过显式 ID 关联。',
  );
  return lines.join('\n');
}
