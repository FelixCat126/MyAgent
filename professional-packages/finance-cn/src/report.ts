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
  const balances = result.balances;
  const unmatchedInvoiceAmount = balances
    ? sumCny(balances.filter((balance) => balance.kind === 'invoice' && !groupedInvoiceIds.has(balance.recordId)).map((balance) => balance.remainingAmount))
    : sumCny(result.invoices.filter((record) => !groupedInvoiceIds.has(record.id)).map((record) => record.amount));
  const unmatchedBankTransactionAmount = balances
    ? sumCny(balances.filter((balance) => balance.kind === 'bank' && !groupedBankIds.has(balance.recordId)).map((balance) => balance.remainingAmount))
    : sumCny(result.bankTransactions.filter((record) => !groupedBankIds.has(record.id)).map((record) => record.amount));
  const partialInvoiceAmount = balances
    ? sumCny(balances.filter((balance) => balance.kind === 'invoice' && balance.allocatedAmount !== '0.00').map((balance) => balance.remainingAmount))
    : sumCny(allocationGroups.map((group) => group.invoiceRemainder));
  const excessBankTransactionAmount = balances
    ? sumCny(balances.filter((balance) => balance.kind === 'bank' && balance.allocatedAmount !== '0.00').map((balance) => balance.remainingAmount))
    : sumCny(allocationGroups.map((group) => group.bankRemainder));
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
    unmatchedInvoiceAmount,
    unmatchedBankTransactionAmount,
    partialInvoiceAmount,
    excessBankTransactionAmount,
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
  ];
  if (result.period && result.periodConservation) {
    lines.push(
      '',
      '## 期间与期末余额',
      '',
      `- 期间：${result.period.id}（${result.period.start} 至 ${result.period.end}）`,
      `- 期初结转：${result.openingItems?.length ?? 0} 项；期末未决：${result.closingItems?.length ?? 0} 项；已处置清零：${result.pendingResolution?.clearedAmount ?? '0.00'}；期间外另列：${result.deferredItems?.length ?? 0} 项`,
      '',
      '| 方向 | 期初 | 本期新增 | 有效分配 | 已处置清零 | 期末未决 | 期间外（另列） | 差额 | 守恒 |',
      '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
    );
    for (const kind of ['invoice', 'bank'] as const) {
      const side = result.periodConservation[kind];
      lines.push(`| ${kind === 'invoice' ? '发票' : '银行流水'} | ${side.openingAmount} | ${side.currentAmount} | ${side.allocatedAmount} | ${side.resolvedAmount} | ${side.closingAmount} | ${side.deferredAmount} | ${side.difference} | ${side.conserved ? '是' : '否'} |`);
    }
    if (result.closingItems?.length) {
      lines.push('', '| 期末项 | 类型 | 状态 | 未决金额 | 期初/本期 | 来源 |', '| --- | --- | --- | ---: | --- | --- |');
      for (const item of result.closingItems) {
        lines.push(`| ${markdownText(item.id)} | ${item.kind} | ${item.status} | ${item.amount} | ${item.origin} | ${markdownText(`${item.source.sourceId}:${item.source.address}`)} |`);
      }
    }
    if (result.pendingResolution?.states.length) {
      lines.push('', '### 未决原因、账龄与后续处置', '', '| 期末项 | 未决原因 | 责任人 | 期限 | 账龄（天） | 原始未决 | 已清零 | 剩余 | 状态 |', '| --- | --- | --- | --- | ---: | ---: | ---: | ---: | --- |');
      for (const state of result.pendingResolution.states) {
        lines.push(`| ${markdownText(state.closingItemId)} | ${state.pendingReason} | ${markdownText(state.ownerId)} | ${state.dueOn}${state.overdue ? '（已逾期）' : ''} | ${state.ageDays ?? '缺日期'} | ${state.originalAmount} | ${state.clearedAmount} | ${state.remainingAmount} | ${state.status} |`);
      }
      lines.push('', '处置记录均为用户提供来源与人工复核，不表示自动过账、银行执行或外部核销。');
      for (const action of result.pendingResolution.actions) {
        lines.push(`- ${action.id}（revision ${action.revision}）：${action.kind}；金额=${action.amount}；清零状态=${action.clearingStatus ?? '非清零'}；来源=${markdownText(`${action.source.sourceId}:${action.source.address}`)}${action.evidence ? `；证据=${markdownText(action.evidence.evidenceId)}/${markdownText(action.evidence.reference)}；证据金额=${action.evidence.amount}；方向=${action.evidence.direction}；日期=${action.evidence.date}；verified=${action.evidence.verified ? 'true' : 'false'}；证据来源=${markdownText(`${action.evidence.source.sourceId}:${action.evidence.source.address}`)}` : ''}；复核人=${markdownText(action.reviewer)}${action.reversedByActionId ? `；已由 ${action.reversedByActionId} 全额冲回` : ''}${action.reversesActionId ? `；冲回 ${action.reversesActionId}` : ''}。`);
      }
    }
  }
  lines.push(
    '',
    '## 匹配组与分配',
    '',
    '| 匹配组 | 类型 / 状态 | 发票 | 银行流水 | 发票总额 | 流水总额 | 已分配 | allocation |',
    '| --- | --- | --- | --- | ---: | ---: | ---: | --- |',
  );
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
