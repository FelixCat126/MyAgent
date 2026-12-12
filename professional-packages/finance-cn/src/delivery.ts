import type { AccountingCloseResult } from './accounting-types';
import type { BalanceSheetStatement, IncomeStatementStatement } from './statementBuilder';
import type { FinanceManagementResult } from './financialManagement';
import { cloneFinanceJson } from './checkpoint';
import { reconciliationExceptionRows, reconciliationToMarkdown } from './report';
import { currentFinanceReviewIssues, summarizeFinanceReview } from './review';
import type {
  FinanceDeliveryPlan,
  FinanceDeliveryClassification,
  FinanceEngineCheckpoint,
  FinanceEngineInput,
  FinanceReportData,
  FinanceRunResult,
  FinanceSignedRuleResourceBasis,
  FinanceSourceAudit,
  FinanceWorkbookCell,
  FinanceWorkbookSheet,
  FinanceWorkbookSpec,
} from './engine-types';
import type { ReconciliationResult } from './types';
import { comparisonRateText } from './comparison';

/** Keep empty worksheets visibly tabular without inventing business records. */
export function rowsOrNotProvided(rows: FinanceWorkbookCell[][], columnCount: number): FinanceWorkbookCell[][] {
  if (rows.length) return rows;
  return [['无记录/not-provided', ...Array.from({ length: Math.max(0, columnCount - 1) }, () => '—')]];
}

/** Avoid right-aligned numbers visually merging into a following left-aligned text column. */
function printableTextColumns(rows: FinanceWorkbookCell[][], columnCount: number, explicit: number[]): number[] {
  const textColumns = new Set(explicit);
  for (let index = columnCount - 2; index >= 0; index -= 1) {
    const containsNumber = rows.some((row) => typeof row[index] === 'number');
    const followedByText = textColumns.has(index + 1)
      || rows.some((row) => typeof row[index + 1] === 'string' && row[index + 1] !== '');
    if (containsNumber && followedByText) textColumns.add(index);
  }
  return [...textColumns].sort((left, right) => left - right);
}

function continuationRow(name: string, columnCount: number): FinanceWorkbookCell[] {
  return [`工作表：${name}（续表标识）`, ...Array.from({ length: Math.max(0, columnCount - 1) }, () => '—')];
}

function sheet(name: string, columns: string[], rows: FinanceWorkbookCell[][], stringAmountColumns: number[] = []): FinanceWorkbookSheet {
  if (rows.some((row) => row.length !== columns.length)) throw new Error(`工作表 ${name} 存在不等宽行`);
  const normalizedRows = rowsOrNotProvided(rows, columns.length);
  // The host repeats row 1 and column A on horizontal pages. This non-business
  // row keeps the worksheet name visible on every continuation without changing data rows.
  const printableRows = columns.length > 12 ? [continuationRow(name, columns.length), ...normalizedRows] : normalizedRows;
  return {
    name,
    columns,
    rows: printableRows,
    stringAmountColumns: printableTextColumns(rows, columns.length, stringAmountColumns),
  };
}

function allocationGroupId(result: ReconciliationResult, invoiceId: string, bankTransactionId: string): string {
  return result.groups.find((group) => group.allocations.some((item) => item.invoiceId === invoiceId && item.bankTransactionId === bankTransactionId))?.id ?? '';
}

function sourceHashes(sources: readonly FinanceSourceAudit[], sourceId: string): string {
  return sources.filter((source) => source.id === sourceId)
    .map((source) => source.provenance?.sha256 ? `${source.name}:${source.provenance.sha256}` : '')
    .filter(Boolean).join('；');
}

function accountingCloseSheets(close: AccountingCloseResult): FinanceWorkbookSheet[] {
  return [
    sheet('凭证平衡', ['凭证ID', '来源类型', '调整类型', '原凭证ID', '借方', '贷方', '差额', '平衡', '行数'],
      close.voucherBalances.map((voucher) => [voucher.voucherId, voucher.origin, voucher.adjustmentKind ?? '', voucher.originalVoucherId ?? '', voucher.debit, voucher.credit, voucher.difference, voucher.balanced ? '是' : '否', voucher.lineCount]), [4, 5, 6]),
    sheet('试算平衡', ['科目代码', '期初借方', '期初贷方', '本期借方', '本期贷方', '期末借方', '期末贷方', '守恒'],
      close.trialBalance.map((row) => [row.accountCode, row.openingDebit, row.openingCredit, row.periodDebit, row.periodCredit, row.closingDebit, row.closingCredit, row.conserved ? '是' : '否']), [1, 2, 3, 4, 5, 6]),
    sheet('往来辅助余额', ['类型', '科目代码', '对手方', '单据', '到期日', '期初借方', '期初贷方', '本期借方', '本期贷方', '期末借方', '期末贷方', '账龄天数', '账龄区间'],
      [...close.receivables.map((row) => ({ ...row, type: '应收' })), ...close.payables.map((row) => ({ ...row, type: '应付' }))]
        .map((row) => [row.type, row.accountCode, row.counterparty, row.documentId, row.dueOn, row.openingDebit, row.openingCredit, row.periodDebit, row.periodCredit, row.closingDebit, row.closingCredit, row.ageDays ?? '', row.agingBucketIndex ?? '']), [5, 6, 7, 8, 9, 10]),
    sheet('账龄汇总', ['类型', '区间序号', '最小天数', '最大天数', '借方', '贷方', '余额', '方向', '项目数'],
      close.agingBuckets.map((row) => [row.auxiliary, row.bucketIndex, row.minDays, row.maxDays ?? '以上', row.debit, row.credit, row.amount, row.direction, row.itemCount]), [4, 5, 6]),
    sheet('直接法现金流', ['项目代码', '项目', '方向', '流入', '流出', '净额'],
      close.cashFlows.map((row) => [row.code, row.label, row.direction, row.inflow, row.outflow, row.net]), [3, 4, 5]),
    sheet('现金桥接', ['指标', '金额/状态'], [
      ['期初现金净额', close.cashConservation.openingNet], ['期末现金净额', close.cashConservation.closingNet],
      ['账簿现金净变动', close.cashConservation.ledgerNetChange], ['现金流净额', close.cashConservation.cashFlowNet],
      ['差额', close.cashConservation.difference], ['守恒', close.cashConservation.conserved ? '是' : '否'],
    ], [1]),
    sheet('资产负债表底稿', ['项目', '分组', '科目代码', '借方', '贷方', '映射金额', '本期损益', '报表金额'],
      close.balanceSheetWorkpaper.items.map((row) => [row.item, row.group, row.accountCodes.join(', '), row.debit, row.credit, row.mappedAmount, row.currentEarnings, row.amount]), [3, 4, 5, 6, 7]),
    sheet('利润表底稿', ['项目', '分组', '科目代码', '借方', '贷方', '映射金额', '报表金额'],
      close.incomeStatementWorkpaper.items.map((row) => [row.item, row.group, row.accountCodes.join(', '), row.debit, row.credit, row.mappedAmount, row.amount]), [3, 4, 5, 6]),
    ...(close.fixedAssets ? [
      sheet('固定资产折旧处置', ['资产ID', '期初原值', '本期新增', '处置原值', '期末原值', '原值差额', '期初累计折旧', '本期折旧', '折旧转出', '期末累计折旧', '累计折旧差额', '填报期初净值', '计算期初净值', '期初净值差额', '期末净值', '净值差额', '处置净值', '处置收入', '处置模型差额', '固定资产科目', '累计折旧科目', '追加处置记录', '守恒', '来源单元格'],
        close.fixedAssets.assets.map((row) => [row.assetId, row.openingCost, row.currentPeriodAdditions, row.disposalCost, row.closingCost, row.costDifference, row.openingAccumulatedDepreciation, row.currentPeriodDepreciation, row.disposalAccumulatedDepreciation, row.closingAccumulatedDepreciation, row.accumulatedDepreciationDifference, row.suppliedOpeningNetBookValue, row.openingNetBookValue, row.openingNetBookValueDifference, row.closingNetBookValue, row.netBookValueDifference, row.disposalNetBookValue, row.disposalProceeds, row.disposalModelDifference, row.fixedAssetAccountCode, row.accumulatedDepreciationAccountCode, row.eventIds.join(', '), row.conserved ? '是' : '否', row.sourceRefs.map((source) => `${source.sourceId}:${source.address}`).join('；')]), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18]),
      sheet('固定资产总账勾稽', ['类型', '科目代码', '卡片期末', '总账期末借方', '总账期末贷方', '总账方向余额', '差额', '守恒', '来源单元格'],
        close.fixedAssets.accountReconciliations.map((row) => [row.kind, row.accountCode, row.calculatedClosing, row.ledgerClosingDebit, row.ledgerClosingCredit, row.ledgerBalance, row.difference, row.conserved ? '是' : '否', row.sourceRefs.map((source) => `${source.sourceId}:${source.address}`).join('；')]), [2, 3, 4, 5, 6]),
      sheet('固定资产汇总', ['指标', '金额/状态'], [
        ['期初原值', close.fixedAssets.totals.openingCost], ['本期新增', close.fixedAssets.totals.currentPeriodAdditions],
        ['处置原值', close.fixedAssets.totals.disposalCost], ['期末原值', close.fixedAssets.totals.closingCost],
        ['期初累计折旧', close.fixedAssets.totals.openingAccumulatedDepreciation], ['本期折旧', close.fixedAssets.totals.currentPeriodDepreciation],
        ['累计折旧转出', close.fixedAssets.totals.disposalAccumulatedDepreciation], ['期末累计折旧', close.fixedAssets.totals.closingAccumulatedDepreciation],
        ['期初净值', close.fixedAssets.totals.openingNetBookValue], ['期末净值', close.fixedAssets.totals.closingNetBookValue],
        ['处置净值', close.fixedAssets.totals.disposalNetBookValue], ['处置收入', close.fixedAssets.totals.disposalProceeds],
        ['处置模型差额', close.fixedAssets.totals.disposalModelDifference], ['守恒与总账勾稽', close.fixedAssets.conserved ? '通过' : '未通过'],
        ['正式凭证生成', '否'], ['总账过账', '否'], ['税务折旧结论', '否'],
      ], [1]),
    ] : []),
  ];
}

/** Detailed workbook data used only by the independently authorized sensitive delivery. */
export function financeWorkbookSpec(
  result: ReconciliationResult,
  sources: readonly FinanceSourceAudit[],
  close?: AccountingCloseResult,
): FinanceWorkbookSpec {
  const data = result;
  const sheets: FinanceWorkbookSheet[] = [
    sheet('汇总', ['指标', '值'], [
      ['发票记录数', data.summary.invoiceCount], ['银行流水记录数', data.summary.bankTransactionCount],
      ['账簿分录记录数', data.summary.ledgerEntryCount], ['匹配组数', data.summary.matchGroupCount],
      ['含分摊组数', data.summary.allocationGroupCount], ['N:M 仅建组数', data.summary.groupOnlyCount],
      ['发票总额（CNY）', data.summary.invoiceTotal], ['银行流水总额（CNY）', data.summary.bankTransactionTotal],
      ['已明确分摊金额（CNY）', data.summary.matchedAmount], ['N:M 仅建组金额（CNY）', data.summary.groupOnlyAmount],
      ['未入组发票金额（CNY）', data.summary.unmatchedInvoiceAmount], ['未入组银行流水金额（CNY）', data.summary.unmatchedBankTransactionAmount],
      ['部分匹配发票余额（CNY）', data.summary.partialInvoiceAmount], ['超额银行流水余额（CNY）', data.summary.excessBankTransactionAmount],
      ['异常行数', data.summary.exceptionCount], ['已处置清零（CNY）', data.pendingResolution?.clearedAmount ?? '0.00'],
      ['实际剩余未决（CNY）', data.pendingResolution?.remainingAmount ?? '0.00'],
    ], [1]),
    sheet('匹配组',
      ['匹配组ID', '类型', '状态', '方向', '发票ID', '银行流水ID', '账簿分录ID', '发票总额', '流水总额', '已分摊', '发票余额', '流水余额', '仅建组'],
      data.groups.map((group) => [group.id, group.kind, group.status, group.direction, group.invoiceIds.join(', '), group.bankTransactionIds.join(', '), group.ledgerEntryIds.join(', '), group.invoiceTotal, group.bankTotal, group.matchedAmount, group.invoiceRemainder, group.bankRemainder, group.groupOnly ? '是' : '否']), [7, 8, 9, 10, 11]),
    sheet('分摊', ['匹配组ID', '发票ID', '银行流水ID', '金额（CNY）', '发票来源', '流水来源'],
      data.allocations.map((allocation) => [allocationGroupId(data, allocation.invoiceId, allocation.bankTransactionId), allocation.invoiceId, allocation.bankTransactionId, allocation.amount, data.invoices.find((record) => record.id === allocation.invoiceId)?.source.address ?? '', data.bankTransactions.find((record) => record.id === allocation.bankTransactionId)?.source.address ?? '']), [3]),
    sheet('异常', ['代码', '级别', '记录ID', '候选组ID', '来源单元格', '说明'],
      data.exceptions.map((exception) => [exception.code, exception.severity, exception.recordIds.join(', '), exception.candidateIds.join(', '), exception.sourceRefs.map((source) => source.address).join(', '), exception.message])),
  ];
  if (close) sheets.push(...accountingCloseSheets(close));
  if (data.period && data.balances && data.closingItems && data.deferredItems && data.periodConservation) {
    sheets.push(
      sheet('期间与守恒', ['方向', '期初', '本期新增', '有效分配', '已处置清零', '期末未决', '期间外（另列）', '差额', '守恒'],
        (['invoice', 'bank'] as const).map((kind) => {
          const side = data.periodConservation![kind];
          return [kind === 'invoice' ? '发票' : '银行流水', side.openingAmount, side.currentAmount, side.allocatedAmount, side.resolvedAmount, side.closingAmount, side.deferredAmount, side.difference, side.conserved ? '是' : '否'];
        }), [1, 2, 3, 4, 5, 6, 7]),
      sheet('记录余额', ['类型', '记录ID', '来源', '期初/本期', '可用金额', '累计分配', '剩余金额'], data.balances.map((balance) => [balance.kind, balance.recordId, balance.source.address, balance.origin, balance.availableAmount, balance.allocatedAmount, balance.remainingAmount]), [4, 5, 6]),
      sheet('期末未决', ['期末项ID', '类型', '记录ID', '状态', '期初/本期', '未决金额', '上期期间', '上期revision', '来源'], data.closingItems.map((item) => [item.id, item.kind, item.recordId, item.status, item.origin, item.amount, item.carriedFrom?.periodId ?? '', item.carriedFrom?.revision ?? '', item.source.address]), [5]),
      sheet('期间外记录', ['类型', '记录ID', '日期', '金额', '原因', '来源'], data.deferredItems.map((item) => [item.kind, item.recordId, item.date, item.amount, item.reason, item.source.address]), [3]),
      sheet('未决处置状态', ['期末项ID', '类型', '记录ID', '未决原因', '责任人', '处理期限', '账龄天数', '逾期', '原始未决', '已清零', '剩余未决', '状态', '处理记录数'],
        (data.pendingResolution?.states ?? []).map((state) => [state.closingItemId, state.kind, state.recordId, state.pendingReason, state.ownerId, state.dueOn, state.ageDays ?? '缺日期', state.overdue ? '是' : '否', state.originalAmount, state.clearedAmount, state.remainingAmount, state.status, state.actionIds.length]), [6, 8, 9, 10, 12]),
      sheet('未决处理链', ['处理ID', 'revision', '期末项ID', '类型', '金额', '未决原因', '责任人', '期限', '处理日期', '复核人', '复核时间', '来源ID', '来源单元格', '证据ID', '证据reference', '证据金额', '证据方向', '证据日期', '已核验', '清零状态', '证据字段来源JSON', '冲回原记录', '被冲回记录', '说明'],
        (data.pendingResolution?.actions ?? []).map((action) => [action.id, action.revision, action.closingItemId, action.kind, action.amount, action.pendingReason, action.ownerId, action.dueOn, action.actionOn, action.reviewer, action.reviewedAt, action.source.sourceId, action.source.address, action.evidence?.evidenceId ?? '', action.evidence?.reference ?? '', action.evidence?.amount ?? '', action.evidence?.direction ?? '', action.evidence?.date ?? '', action.evidence ? (action.evidence.verified ? '是' : '否') : '', action.clearingStatus ?? '', JSON.stringify(action.evidence?.fieldSources ?? {}), action.reversesActionId ?? '', action.reversedByActionId ?? '', action.note]), [1, 4, 15]),
    );
  }
  const sourceRows: FinanceWorkbookCell[][] = [];
  for (const invoice of data.invoices) sourceRows.push(['invoice', invoice.id, invoice.businessKey ?? '', invoice.invoiceNumber, invoice.amount, invoice.direction, invoice.date ?? '', invoice.counterparty ?? '', invoice.source.address, JSON.stringify(invoice.fieldSources ?? {}), sourceHashes(sources, invoice.source.sourceId)]);
  for (const bank of data.bankTransactions) sourceRows.push(['bank', bank.id, bank.businessKey ?? '', bank.invoiceNumber ?? '', bank.amount, bank.direction, bank.date ?? '', bank.counterparty ?? '', bank.source.address, JSON.stringify(bank.fieldSources ?? {}), sourceHashes(sources, bank.source.sourceId)]);
  for (const entry of data.ledgerEntries) sourceRows.push(['ledger', entry.id, entry.businessKey ?? '', entry.invoiceId ?? '', entry.amount, entry.direction, entry.date ?? '', entry.matchGroupId ?? '', entry.source.address, JSON.stringify(entry.fieldSources ?? {}), sourceHashes(sources, entry.source.sourceId)]);
  sheets.push(
    sheet('明细', ['类型', '记录ID', '业务键', '发票号或引用', '金额（CNY）', '方向', '日期', '对手方或匹配组', '主来源', '字段来源JSON', '来源文件SHA256'], sourceRows, [4]),
    sheet('来源', ['来源ID', '类型', '文件名', 'Sheet', '范围', '首行表头', '有效记录数', '原件SHA256', '快照路径', '来源警告'], sources.map((source) => [source.id, source.kind, source.name, source.sheet, source.range, source.hasHeader ? '是' : '否', source.recordCount, source.provenance?.sha256 ?? '', source.provenance?.snapshotPath ?? '', source.warnings.join('；')])),
  );
  return { name: '财务结账工作底稿.xlsx', sheets };
}

/** 正式三表工作底稿工作表（含比较列/流动小计/多步式），仍标注为内部工作底稿。 */
function statementSheets(close: AccountingCloseResult): FinanceWorkbookSheet[] {
  const sheets: FinanceWorkbookSheet[] = [];
  const bs: BalanceSheetStatement | undefined = close.balanceSheetStatement;
  if (bs) {
    const liquidityLabel = (value: string): string => value === 'current' ? '流动' : value === 'non-current' ? '非流动' : '—';
    sheets.push(sheet('资产负债表底稿(三表)',
      ['行次', '项目', '方向', '流动性', '期末余额', '期初余额(比较)', '来源科目', '变动额', '变动率'],
      bs.lines.map((line) => [
        line.line, line.label, line.side, liquidityLabel(line.liquidity), line.closing, line.opening, line.accountCodes.join('、'),
        line.comparison?.delta ?? '—', comparisonRateText(line.comparison),
      ]), [4, 5, 6]));
    sheets.push(sheet('资产负债表小计(三表)',
      ['项目', '期末余额', '期初余额(比较)', '变动额', '变动率'],
      [
        ['流动资产合计', bs.totalCurrentAssets.closing, bs.totalCurrentAssets.opening, bs.totalCurrentAssets.comparison?.delta ?? '—', comparisonRateText(bs.totalCurrentAssets.comparison)],
        ['非流动资产合计', bs.totalNonCurrentAssets.closing, bs.totalNonCurrentAssets.opening, bs.totalNonCurrentAssets.comparison?.delta ?? '—', comparisonRateText(bs.totalNonCurrentAssets.comparison)],
        ['资产总计', bs.totalAssets.closing, bs.totalAssets.opening, bs.totalAssets.comparison?.delta ?? '—', comparisonRateText(bs.totalAssets.comparison)],
        ['流动负债合计', bs.totalCurrentLiabilities.closing, bs.totalCurrentLiabilities.opening, bs.totalCurrentLiabilities.comparison?.delta ?? '—', comparisonRateText(bs.totalCurrentLiabilities.comparison)],
        ['非流动负债合计', bs.totalNonCurrentLiabilities.closing, bs.totalNonCurrentLiabilities.opening, bs.totalNonCurrentLiabilities.comparison?.delta ?? '—', comparisonRateText(bs.totalNonCurrentLiabilities.comparison)],
        ['负债合计', bs.totalLiabilities.closing, bs.totalLiabilities.opening, bs.totalLiabilities.comparison?.delta ?? '—', comparisonRateText(bs.totalLiabilities.comparison)],
        ['所有者权益合计', bs.totalEquity.closing, bs.totalEquity.opening, bs.totalEquity.comparison?.delta ?? '—', comparisonRateText(bs.totalEquity.comparison)],
        ['负债和所有者权益总计', bs.totalLiabilitiesAndEquity.closing, bs.totalLiabilitiesAndEquity.opening, bs.totalLiabilitiesAndEquity.comparison?.delta ?? '—', comparisonRateText(bs.totalLiabilitiesAndEquity.comparison)],
        ['差额(资产−负债及权益)', bs.difference, '—', '—', '—'],
      ], [1, 2, 3]));
  }
  const is: IncomeStatementStatement | undefined = close.incomeStatementStatement;
  if (is) {
    const comparisonFor = (item: string) => is.lines.find((line) => line.item === item)?.comparison;
    sheets.push(sheet('利润表底稿(多步式)',
      ['行次', '项目', '方向', '本期金额', '比较期发生额', '变动额', '变动率'],
      is.lines.map((line) => [
        line.line, line.label, line.side, line.closing,
        line.comparison?.prior ?? '—', line.comparison?.delta ?? '—', comparisonRateText(line.comparison),
      ]), [3, 4, 5]));
    sheets.push(sheet('利润分层(三表)', ['层级', '金额', '比较期发生额', '变动额', '变动率'], [
      ['营业利润', is.operatingProfit, comparisonFor('operating-profit')?.prior ?? '—', comparisonFor('operating-profit')?.delta ?? '—', comparisonRateText(comparisonFor('operating-profit'))],
      ['利润总额', is.totalProfit, comparisonFor('total-profit')?.prior ?? '—', comparisonFor('total-profit')?.delta ?? '—', comparisonRateText(comparisonFor('total-profit'))],
      ['净利润', is.netProfit, comparisonFor('net-profit')?.prior ?? '—', comparisonFor('net-profit')?.delta ?? '—', comparisonRateText(comparisonFor('net-profit'))],
    ], [1, 2, 3]));
  }
  const cf = close.cashFlowStatement;
  if (cf) {
    sheets.push(sheet('现金流量表(三分类)',
      ['类别', '流入', '流出', '净额', '比较期流入', '比较期流出', '比较期净额', '净额变动', '变动率'],
      cf.categoryTotals.map((total) => [
        total.label, total.inflow, total.outflow, total.net,
        total.prior?.inflow ?? '—', total.prior?.outflow ?? '—', total.prior?.net ?? '—',
        total.comparison?.delta ?? '—', comparisonRateText(total.comparison),
      ]), [1, 2, 3, 4, 5, 6, 7, 8]));
    sheets.push(sheet('现金流净增加额', ['项目', '金额', '比较期净增加额', '变动额', '变动率'], [[
      '现金及现金等价物净增加额', cf.netIncrease, cf.netIncreaseComparison?.prior ?? '—',
      cf.netIncreaseComparison?.delta ?? '—', comparisonRateText(cf.netIncreaseComparison),
    ]], [1, 2, 3]));
    if (cf.indirect) {
      sheets.push(sheet('间接法补充资料', ['项目', '金额', '说明'],
        [
          ['净利润', cf.indirect.netProfit, '多步式利润表净利润'],
          ...cf.indirect.adjustments.map((adj) => [adj.label, adj.amount, adj.sourceRefs.map((ref) => ref.address).join('、')]),
          ['经营活动现金流量(间接法)', cf.indirect.operatingCashFlow, '净利润 + 调整项合计'],
          ['与直接法差额', cf.indirect.difference, cf.indirect.conserved ? '一致' : '不一致，需复核'],
        ], [1]));
    }
  }
  if (close.notes) {
    for (const note of close.notes.disclosures) {
      if (note.table) {
        sheets.push(sheet(`附注 ${note.noteId}`,
          note.table.columns, note.table.rows));
      }
    }
  }
  return sheets;
}

/** 财管结果工作表：比率带分子/分母取数明细，其余为参数驱动的指标明细。 */
function financialManagementSheets(fm: FinanceManagementResult): FinanceWorkbookSheet[] {
  const sheets: FinanceWorkbookSheet[] = [];
  if (fm.ratios) {
    sheets.push(sheet('财管比率',
      ['代码', '名称', '公式', '值', '分子取数', '分子金额', '分母取数', '分母金额', '口径', '不可算原因'],
      fm.ratios.map((r) => [
        r.code, r.label, r.formula, r.value ?? '不可算',
        r.numerator?.label ?? '', r.numerator?.amount ?? '', r.denominator?.label ?? '', r.denominator?.amount ?? '',
        r.basis ?? '', r.unavailableReason ?? '',
      ])));
  }
  const detail: FinanceWorkbookCell[][] = [];
  if (fm.cvp) {
    detail.push(['本量利', '单位边际贡献', fm.cvp.contributionPerUnit, '单价 − 单位变动成本']);
    detail.push(['本量利', '边际贡献率', fm.cvp.contributionMarginRatio, '单位边际贡献 / 单价']);
    detail.push(['本量利', '保本点销量', fm.cvp.breakEvenUnits ?? '不适用', '固定成本 / 单位边际贡献']);
    detail.push(['本量利', '保本点销售额', fm.cvp.breakEvenSales ?? '不适用', '固定成本 / 边际贡献率']);
    detail.push(['本量利', '保利点销量', fm.cvp.targetProfitUnits ?? '不适用', '(固定成本+目标利润) / 单位边际贡献']);
    detail.push(['本量利', '安全边际量', fm.cvp.safetyMarginUnits ?? '不适用', '实际销量 − 保本点销量']);
    detail.push(['本量利', '安全边际率', fm.cvp.safetyMarginRatio ?? '不适用', '安全边际量 / 实际销量']);
    detail.push(['本量利', '当前经营杠杆', fm.cvp.operatingLeverageAtVolume ?? '不适用', '边际贡献总额 / 息税前利润']);
  }
  if (fm.leverage) {
    detail.push(['杠杆', '经营杠杆 DOL', fm.leverage.operatingLeverage ?? '不适用', '边际贡献 / EBIT']);
    detail.push(['杠杆', '财务杠杆 DFL', fm.leverage.financialLeverage ?? '不适用', 'EBIT / (EBIT − 利息)']);
    detail.push(['杠杆', '总杠杆 DTL', fm.leverage.totalLeverage ?? '不适用', 'DOL × DFL']);
  }
  if (fm.capitalCost) {
    if (fm.capitalCost.afterTaxDebtCost) detail.push(['资本成本', '税后债务成本', fm.capitalCost.afterTaxDebtCost, '税前利率 × (1 − 所得税率)']);
    if (fm.capitalCost.capmEquityCost) detail.push(['资本成本', 'CAPM 股权成本', fm.capitalCost.capmEquityCost, '无风险利率 + β × (市场收益率 − 无风险利率)']);
    if (fm.capitalCost.wacc) {
      detail.push(['资本成本', 'WACC', fm.capitalCost.wacc.wacc, 'Σ(权重 × 税后成本)']);
      for (const c of fm.capitalCost.wacc.components) detail.push(['资本成本', `WACC 权重 ${c.label}`, c.weight, `${c.label} 市值权重，加权成本 ${c.weightedCost}`]);
    }
  }
  if (fm.investment) {
    detail.push(['投资评价', '净现值 NPV', fm.investment.npv, 'Σ 现金流折现']);
    detail.push(['投资评价', '内部收益率 IRR', fm.investment.irr ?? '不存在/未收敛', 'NPV(r)=0 迭代求根']);
    detail.push(['投资评价', '静态回收期(年)', fm.investment.paybackPeriod ?? '未回收', '累计现金流转正插值']);
    detail.push(['投资评价', '动态回收期(年)', fm.investment.discountedPaybackPeriod ?? '未回收', '折现累计现金流转正插值']);
    detail.push(['投资评价', '现值指数', fm.investment.profitabilityIndex ?? '不适用', '未来现金流现值 / 初始投资']);
  }
  if (fm.valuation) {
    if (fm.valuation.bond) detail.push(['估值', '债券价值', fm.valuation.bond.value, '利息年金现值 + 本金到期现值']);
    if (fm.valuation.stockZeroGrowth) detail.push(['估值', '零增长股票价值', fm.valuation.stockZeroGrowth, '股利 / 必要收益率']);
    if (fm.valuation.stockConstantGrowth) detail.push(['估值', '固定增长股票价值', fm.valuation.stockConstantGrowth, '下期股利 / (必要收益率 − 增长率)']);
    if (fm.valuation.salesPercentage) detail.push(['估值', '外部融资需求(销售百分比法)', fm.valuation.salesPercentage.externalFinancingNeed, '资产增加 − 自发负债增加 − 留存收益增加']);
    if (fm.valuation.sustainableGrowthRate) detail.push(['估值', '可持续增长率', fm.valuation.sustainableGrowthRate, 'ROE×留存率 / (1 − ROE×留存率)']);
  }
  if (detail.length) sheets.push(sheet('财管计算明细', ['模块', '指标', '值', '公式说明'], detail));
  return sheets;
}

function financialManagementMarkdown(fm: FinanceManagementResult): string {
  const lines: string[] = ['', '## 财管计算（CPA 财务管理，非审计或估值结论）', ''];
  if (fm.ratios) {
    lines.push('### 财务比率', '', '| 名称 | 公式 | 值 | 口径 |', '| --- | --- | --- | --- |');
    for (const r of fm.ratios) lines.push(`| ${r.label} | ${r.formula} | ${r.value ?? '不可算'} | ${r.basis ?? r.unavailableReason ?? ''} |`);
    lines.push('');
  }
  const detail = financialManagementSheets(fm).find((s) => s.name === '财管计算明细');
  if (detail) {
    lines.push('### 参数化计算', '', '| 模块 | 指标 | 值 |', '| --- | --- | --- |');
    for (const row of detail.rows) lines.push(`| ${row[0]} | ${row[1]} | ${row[2]} |`);
    lines.push('');
  }
  lines.push('> 财管结果为基于用户参数与三表底稿的确定性计算，供复核与学习对照，不构成投资建议、估值结论或审计意见。');
  return lines.join('\n');
}

function closeMarkdown(close: AccountingCloseResult): string {  return [
    '', '## 期末结账工作底稿', '',
    `- 凭证平衡：${close.voucherBalances.filter((row) => row.balanced).length}/${close.voucherBalances.length}`,
    `- 试算平衡：${close.trialBalanceConservation.conserved ? '通过' : '未通过'}；期末借/贷 ${close.trialBalanceConservation.closingDebit}/${close.trialBalanceConservation.closingCredit}`,
    `- 往来辅助：应收 ${close.receivables.length} 项，应付 ${close.payables.length} 项；账龄 ${close.agingBuckets.length} 行`,
    `- 现金桥接：${close.cashConservation.conserved ? '通过' : '未通过'}；账簿净变动 ${close.cashConservation.ledgerNetChange}，现金流净额 ${close.cashConservation.cashFlowNet}`,
    `- 资产负债表底稿：资产 ${close.balanceSheetWorkpaper.assets}，负债及权益 ${close.balanceSheetWorkpaper.liabilitiesAndEquity}，差额 ${close.balanceSheetWorkpaper.difference}`,
    `- 利润表底稿：收入 ${close.incomeStatementWorkpaper.income}，费用 ${close.incomeStatementWorkpaper.expense}，利润 ${close.incomeStatementWorkpaper.profit}`,
    ...(close.fixedAssets ? [
      `- 固定资产卡片：${close.fixedAssets.assets.length} 项；期初原值 ${close.fixedAssets.totals.openingCost} + 本期新增 ${close.fixedAssets.totals.currentPeriodAdditions} - 处置原值 ${close.fixedAssets.totals.disposalCost} = 期末原值 ${close.fixedAssets.totals.closingCost}`,
      `- 固定资产累计折旧：期初 ${close.fixedAssets.totals.openingAccumulatedDepreciation} + 本期折旧 ${close.fixedAssets.totals.currentPeriodDepreciation} - 处置转出 ${close.fixedAssets.totals.disposalAccumulatedDepreciation} = 期末 ${close.fixedAssets.totals.closingAccumulatedDepreciation}；期末净值 ${close.fixedAssets.totals.closingNetBookValue}`,
      `- 固定资产处置模型：处置净值 ${close.fixedAssets.totals.disposalNetBookValue}，处置收入 ${close.fixedAssets.totals.disposalProceeds}，处置收入减处置净值 ${close.fixedAssets.totals.disposalModelDifference}；总账勾稽 ${close.fixedAssets.conserved ? '通过' : '未通过'}`,
      '- 固定资产仅为内部折旧—处置—总账勾稽底稿，不生成正式凭证、不过账，也不形成税务折旧结论。',
    ] : []),
    '', '> 以上均为内部工作底稿，不是正式过账、法定财务报表、审计意见或鉴证结论。',
  ].join('\n');
}

export function buildFinanceReport(checkpoint: FinanceEngineCheckpoint, sources: readonly FinanceSourceAudit[]): FinanceReportData {
  if (!checkpoint.reconciliation) throw new Error('对账结果检查点不完整');
  const issues = currentFinanceReviewIssues(checkpoint.reconciliation.exceptions, checkpoint.reviewDecisions, checkpoint.revision);
  const review = summarizeFinanceReview(issues);
  const markdown = reconciliationToMarkdown(checkpoint.reconciliation) + [
    '', '## 版本与人工复核', '',
    `- 请求：${checkpoint.requestId}`,
    `- lineage / revision：${checkpoint.lineageId} / v${checkpoint.revision}`,
    `- 金额修订：${checkpoint.amountOverrides.length} 项；映射修订：${checkpoint.mappingOverrides.length} 项；人工分摊：${checkpoint.manualAllocations.length} 项；来源修订：${checkpoint.sourceRevisions.length} 项；结账调整：${checkpoint.closeAdjustments.length} 项`,
    `- 已记录复核决定：${checkpoint.reviewDecisions.length} 项`,
    `- 当前 revision 待复核 / 已复核 / 驳回 / 必须修订：${review.pendingCount} / ${review.reviewedCount} / ${review.rejectedCount} / ${review.reviseRequiredCount}`,
    `- 最终期末交付门禁：${review.readyForFinalDelivery ? '通过' : '未通过'}；草稿不等同正式成果`,
    '', '## 来源与文件指纹', '',
    '| 来源ID | 类型 | 文件 | Sheet / 范围 | 原件SHA-256 |', '| --- | --- | --- | --- | --- |',
    ...sources.map((source) => `| ${source.id} | ${source.kind} | ${source.name.replace(/\|/g, '\\|')} | ${source.sheet} / ${source.range} | ${source.provenance?.sha256 ?? '未提供'} |`),
  ].join('\n') + (checkpoint.accountingClose ? closeMarkdown(checkpoint.accountingClose) : '')
    + (checkpoint.financialManagement ? financialManagementMarkdown(checkpoint.financialManagement) : '');
  const workbook = financeWorkbookSpec(checkpoint.reconciliation, sources, checkpoint.accountingClose);
  if (checkpoint.accountingClose) workbook.sheets.push(...statementSheets(checkpoint.accountingClose));
  if (checkpoint.financialManagement) workbook.sheets.push(...financialManagementSheets(checkpoint.financialManagement));
  if (checkpoint.sourceRevisions.length) {
    const escape = (value: string): string => value.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
    const sourceSnapshots = checkpoint.sourceRevisions.map((revision) => JSON.stringify(revision.source));
    const revisionMarkdown = [
      '', '## 来源修订审计链', '',
      '| revision | 操作 | 来源ID | 原SHA-256 | 新SHA-256 | 复核人 | 复核时间 | 理由 | 完整来源配置与provenance |',
      '| ---: | --- | --- | --- | --- | --- | --- | --- | --- |',
      ...checkpoint.sourceRevisions.map((revision, index) => `| ${revision.revision} | ${revision.operation} | ${revision.sourceId} | ${revision.expectedPreviousSha256 ?? '新增/不适用'} | ${revision.newSha256} | ${escape(revision.reviewer)} | ${revision.reviewedAt} | ${escape(revision.reason)} | ${escape(sourceSnapshots[index]!)} |`),
    ].join('\n');
    const withSources = `${markdown}${revisionMarkdown}`;
    workbook.sheets.push(sheet('来源修订链',
      ['revision', '操作', '来源ID', '原SHA-256', '新SHA-256', '复核人', '复核时间', '理由', '完整来源配置与provenance JSON'],
      checkpoint.sourceRevisions.map((revision) => [
        revision.revision, revision.operation, revision.sourceId, revision.expectedPreviousSha256 ?? '',
        revision.newSha256, revision.reviewer, revision.reviewedAt, revision.reason, JSON.stringify(revision.source),
      ]), [0, 3, 4]));
    if (checkpoint.closeAdjustments.length) workbook.sheets.push(sheet('结账调整', ['调整ID', '原凭证ID', '类型', 'revision', '复核人', '复核时间', '理由'], checkpoint.closeAdjustments.map((item) => [item.id, item.originalVoucherId, item.kind, item.revision, item.reviewer, item.reviewedAt, item.reason]), [3]));
    return { markdown: withSources, exceptionRows: reconciliationExceptionRows(checkpoint.reconciliation), workbook };
  }
  if (checkpoint.closeAdjustments.length) workbook.sheets.push(sheet('结账调整', ['调整ID', '原凭证ID', '类型', 'revision', '复核人', '复核时间', '理由'], checkpoint.closeAdjustments.map((item) => [item.id, item.originalVoucherId, item.kind, item.revision, item.reviewer, item.reviewedAt, item.reason]), [3]));
  return { markdown, exceptionRows: reconciliationExceptionRows(checkpoint.reconciliation), workbook };
}

function redactedReport(result: FinanceRunResult): FinanceReportData {
  const issueCounts = new Map<string, number>();
  for (const issue of result.issues) issueCounts.set(issue.code, (issueCounts.get(issue.code) ?? 0) + 1);
  const sources = result.sources.map((source) => ({ id: source.id, kind: source.kind, recordCount: source.recordCount }));
  const conservation = [
    ['发票期间守恒', result.reconciliation.periodConservation?.invoice.conserved],
    ['银行期间守恒', result.reconciliation.periodConservation?.bank.conserved],
    ['期末结账守恒', result.accountingClose?.conserved],
    ['固定资产折旧处置守恒', result.accountingClose?.fixedAssets?.conserved],
    ['固定资产总账勾稽', result.accountingClose?.fixedAssets?.accountReconciliations.every((row) => row.conserved)],
  ] as const;
  const workbook: FinanceWorkbookSpec = {
    name: '财务脱敏摘要.xlsx',
    sheets: [
      sheet('脱敏摘要', ['指标', '值'], [
        ['当前revision', result.revision], ['来源数', sources.length], ['问题数', result.issues.length],
        ['固定资产卡片数', result.accountingClose?.fixedAssets?.assets.length ?? 0],
        ['固定资产追加/处置记录数', result.accountingClose?.fixedAssets?.assets.reduce((count, row) => count + row.eventIds.length, 0) ?? 0],
        ['待复核', result.reviewSummary.pendingCount], ['已复核', result.reviewSummary.reviewedCount],
        ['驳回', result.reviewSummary.rejectedCount], ['必须修订', result.reviewSummary.reviseRequiredCount],
        ['final复核门', result.reviewSummary.readyForFinalDelivery ? '通过' : '未通过'],
        ...conservation.map(([label, value]) => [label, value === undefined ? '未启用' : value ? '通过' : '未通过'] as FinanceWorkbookCell[]),
      ]),
      sheet('匿名问题聚合', ['静态问题代码', '数量'], [...issueCounts.entries()].sort(([left], [right]) => left < right ? -1 : 1).map(([code, count]) => [code, count])),
      sheet('安全来源概况', ['来源ID', '类型', '记录数'], sources.map((source) => [source.id, source.kind, source.recordCount])),
    ],
  };
  const markdown = [
    '# 财务对账与期末结账脱敏摘要', '',
    '> 本成果只含脱敏聚合信息，不是正式过账、法定财务报表、审计意见或外部提交。', '',
    `- 当前 revision：${result.revision}`,
    `- 来源 / 问题：${sources.length} / ${result.issues.length}`,
    `- 待复核 / 已复核 / 驳回 / 必须修订：${result.reviewSummary.pendingCount}/${result.reviewSummary.reviewedCount}/${result.reviewSummary.rejectedCount}/${result.reviewSummary.reviseRequiredCount}`,
    ...(result.accountingClose?.fixedAssets ? [`- 固定资产卡片 / 追加处置记录：${result.accountingClose.fixedAssets.assets.length} / ${result.accountingClose.fixedAssets.assets.reduce((count, row) => count + row.eventIds.length, 0)}`] : []),
    ...conservation.map(([label, value]) => `- ${label}：${value === undefined ? '未启用' : value ? '通过' : '未通过'}`),
  ].join('\n');
  return { markdown, exceptionRows: [], workbook };
}

function redactedRunResult(result: FinanceRunResult): Record<string, unknown> {
  const issueCounts = new Map<string, number>();
  for (const issue of result.issues) issueCounts.set(issue.code, (issueCounts.get(issue.code) ?? 0) + 1);
  return {
    requestId: result.requestId,
    lineageId: result.lineageId,
    revision: result.revision,
    resultFingerprint: result.resultFingerprint,
    sources: result.sources.map((source) => ({ id: source.id, kind: source.kind, recordCount: source.recordCount })),
    counts: {
      invoices: result.reconciliation.summary.invoiceCount,
      bankTransactions: result.reconciliation.summary.bankTransactionCount,
      ledgerEntries: result.reconciliation.summary.ledgerEntryCount,
      accounts: result.accountingClose?.trialBalance.length ?? 0,
      voucherLines: result.accountingClose?.voucherBalances.reduce((total, row) => total + row.lineCount, 0) ?? 0,
      fixedAssetCards: result.accountingClose?.fixedAssets?.assets.length ?? 0,
      fixedAssetEvents: result.accountingClose?.fixedAssets?.assets.reduce((count, row) => count + row.eventIds.length, 0) ?? 0,
      issues: result.issues.length,
    },
    issueCounts: [...issueCounts.entries()].sort(([left], [right]) => left < right ? -1 : 1).map(([code, count]) => ({ code, count })),
    reviewSummary: result.reviewSummary,
    conservation: {
      invoice: result.reconciliation.periodConservation?.invoice.conserved,
      bank: result.reconciliation.periodConservation?.bank.conserved,
      accountingClose: result.accountingClose?.conserved,
      fixedAssets: result.accountingClose?.fixedAssets?.conserved,
      fixedAssetLedger: result.accountingClose?.fixedAssets?.accountReconciliations.every((row) => row.conserved),
    },
    externalPosting: false,
    ledgerWriteback: false,
    externalSubmission: false,
  };
}

export function prepareFinanceDelivery(
  checkpoint: FinanceEngineCheckpoint,
  result: FinanceRunResult,
  delivery: NonNullable<FinanceEngineInput['delivery']>,
  ruleResourceBasis?: FinanceSignedRuleResourceBasis,
  resourceDisposition?: FinanceEngineInput['resourceDisposition'],
): FinanceDeliveryPlan {
  const { generationId } = delivery;
  const mode = delivery.mode ?? 'draft';
  const scope = delivery.scope ?? 'redacted-summary';
  const sensitive = scope === 'sensitive-detail';
  const authorization = delivery.sensitiveAuthorization;
  if (sensitive && (authorization?.detailGranted !== true || authorization.scopeGranted !== true)) {
    throw new Error('敏感结账底稿需要两个不同的显式授权');
  }
  if (!sensitive && authorization && (authorization.detailGranted || authorization.scopeGranted)) {
    throw new Error('普通脱敏交付不得混用敏感交付授权');
  }
  const report = sensitive ? result.report : redactedReport(result);
  const runResult = sensitive ? (() => {
    const detailed = cloneFinanceJson(result);
    detailed.deliveryPreparations = [];
    return detailed;
  })() : redactedRunResult(result);
  const workbook = cloneFinanceJson(report.workbook);
  if (sensitive) workbook.name = '财务敏感结账底稿.xlsx';
  if (sensitive) workbook.sheets.push(sheet('复核状态', ['问题ID', '当前revision', '代码', '处置', '状态', '来源'],
    result.issues.map((issue) => [issue.id, issue.revision, issue.code, issue.resolution, issue.status, issue.sourceRefs.map((source) => `${source.sourceId}:${source.address}`).join('；')])));
  if (mode === 'final' && result.issues.some((issue) => issue.code === 'UNVERIFIED_MATERIAL')) {
    throw new Error('未验真材料只能生成草稿，不能最终交付');
  }
  if (mode === 'final' && !ruleResourceBasis) throw new Error('final 缺少已验证签名规则 basis');
  const testDraft = mode === 'draft' && resourceDisposition === 'test-only';
  const classification: FinanceDeliveryClassification = {
    mode,
    testDraft,
    scope,
    resultFingerprint: result.resultFingerprint,
    readyForFinalDelivery: !testDraft && result.reviewSummary.readyForFinalDelivery,
    ruleBasis: ruleResourceBasis
      ? cloneFinanceJson(ruleResourceBasis)
      : { kind: 'rule-free-deterministic', reason: '草稿仅依据显式来源和当前重算结果，不表示正式成果。' },
  };
  const baseName = `${testDraft ? 'TEST-ONLY-' : ''}${sensitive ? '财务敏感结账底稿' : '财务脱敏摘要'}`;
  const text = `${testDraft ? '> TEST-ONLY 草稿：结构测试资源不得作为生产依据。' : mode === 'final' ? '> 当前 revision 已通过包内 final 门禁；仍不表示正式过账、法定财务报表、审计意见或外部提交。' : '> 草稿：可能仍有未决事项，不能作为最终期末复核成果。'}\n\n${report.markdown}`;
  return {
    generationId,
    sourceRequestId: checkpoint.requestId,
    lineageId: checkpoint.lineageId,
    revision: checkpoint.revision,
    mode,
    testDraft,
    scope,
    resultFingerprint: result.resultFingerprint,
    review: cloneFinanceJson(result.reviewSummary),
    document: { name: `${baseName}.docx`, format: 'docx', content: { format: 'markdown', text } },
    pdf: { name: `${baseName}.pdf`, format: 'pdf', content: { format: 'markdown', text } },
    workbook,
    archive: {
      name: `${baseName}-v${checkpoint.revision}-${generationId}.zip`,
      entries: [
        { kind: 'artifact-step', stepId: 'render-document', path: 'artifact', name: `${baseName}.docx` },
        { kind: 'artifact-step', stepId: 'render-pdf', path: 'artifact', name: `${baseName}.pdf` },
        { kind: 'artifact-step', stepId: 'render-workbook', path: 'artifact', name: workbook.name },
        { kind: 'inline-json', name: 'run.json', content: { schemaVersion: 1, generationId, scope, result: runResult } },
      ],
      manifest: {
        name: 'manifest.json',
        content: {
          schemaVersion: 1,
          generationId,
          sourceRequestId: checkpoint.requestId,
          lineageId: checkpoint.lineageId,
          revision: checkpoint.revision,
          mode,
          testDraft,
          scope,
          resultFingerprint: result.resultFingerprint,
          readyForFinalDelivery: classification.readyForFinalDelivery,
          ruleBasis: cloneFinanceJson(classification.ruleBasis),
          classification: cloneFinanceJson(classification),
          review: cloneFinanceJson(result.reviewSummary),
          generatorVersion: 'finance-cn-1.12.0',
          sources: sensitive ? cloneFinanceJson(result.sources) : result.sources.map((source) => ({ id: source.id, kind: source.kind, recordCount: source.recordCount })),
          warnings: sensitive ? [...result.warnings] : ['普通成果仅含脱敏聚合摘要，不包含敏感明细、路径或自由文本。'],
        },
      },
    },
  };
}

