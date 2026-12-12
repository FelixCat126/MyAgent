import { compareText } from './normalize';
import { TAX_DISCLAIMERS } from './types';
import type {
  ExpenseCalculation,
  SourceCell,
  TaxCalculation,
  TaxCaseData,
  TaxDeliveryMode,
  TaxFilingState,
  TaxIssue,
  TaxLineCalculation,
  TaxPeriodCascadeResult,
  TaxReport,
  TaxReviewSummary,
  TaxSourceAudit,
  TaxStaleArtifact,
  TaxWorkbookSheet,
} from './types';

function text(value: unknown): string {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/[\r\n]+/g, ' ').trim();
}

function sources(cells: readonly SourceCell[]): string {
  return cells.map((cell) => `${cell.sourceId}:${cell.field}=${cell.address}`).join('; ');
}

function sourceColumnIndex(column: string): number {
  let value = 0;
  for (const character of column) value = value * 26 + character.charCodeAt(0) - 64;
  return value;
}

/** Keep narrative reports readable; full field-to-cell mappings remain in XLSX/JSON. */
function sourceSummary(cells: readonly SourceCell[]): string {
  const bySheet = new Map<string, SourceCell[]>();
  for (const cell of cells) bySheet.set(cell.sheet, [...(bySheet.get(cell.sheet) ?? []), cell]);
  return [...bySheet.entries()].sort(([left], [right]) => compareText(left, right)).map(([sheet, entries]) => {
    const parsed = entries.map((entry) => {
      const match = /^([A-Z]+)(\d+)$/.exec(entry.cell);
      return match ? { column: match[1]!, columnIndex: sourceColumnIndex(match[1]!), row: Number(match[2]) } : undefined;
    }).sort((left, right) => (left?.row ?? 0) - (right?.row ?? 0) || (left?.columnIndex ?? 0) - (right?.columnIndex ?? 0));
    const first = parsed[0];
    const last = parsed[parsed.length - 1];
    const contiguous = first && last && parsed.every((cell, index) => cell
      && cell.row === first.row && cell.columnIndex === first.columnIndex + index);
    if (first && last && contiguous) {
      return `${sheet}!${first.column}${first.row}${parsed.length > 1 ? `:${last.column}${last.row}` : ''}`;
    }
    return `${sheet}!${entries.map((entry) => entry.cell).sort(compareText).join(',')}`;
  }).join('; ');
}

function issueStatus(issue: TaxIssue, review: TaxReviewSummary): string {
  if (review.rejectedIssueIds.includes(issue.id)) return 'rejected';
  if (review.acknowledgedIssueIds.includes(issue.id)) return 'acknowledged';
  if (issue.resolution === 'revise') return 'revision-required';
  return 'pending';
}

function lineRow(line: TaxLineCalculation): string[] {
  return [
    line.id,
    line.documentKind,
    line.direction,
    line.date,
    line.taxCode,
    line.rate ?? '',
    line.lineAmounts?.netAmount ?? '',
    line.lineAmounts?.taxAmount ?? '',
    line.lineAmounts?.grossAmount ?? '',
    line.summaryContribution?.netAmount ?? '',
    line.summaryContribution?.taxAmount ?? '',
    line.summaryContribution?.grossAmount ?? '',
    line.residualAdjustment?.netAmount ?? '',
    line.residualAdjustment?.taxAmount ?? '',
    line.ruleContext?.ruleVersion ?? '',
    line.ruleContext?.ruleId ?? '',
    line.ruleContext?.effectiveFrom ?? '',
    line.ruleContext?.effectiveTo ?? '',
    sources(line.sourceCells),
    line.status,
  ];
}

function expenseRow(line: ExpenseCalculation): string[] {
  return [
    line.id,
    line.date,
    line.category,
    line.lineAmounts?.bookAmount ?? '',
    line.lineAmounts?.baseDeduction ?? '',
    line.lineAmounts?.additionalDeduction ?? '',
    line.lineAmounts?.totalDeduction ?? '',
    line.lineAmounts?.adjustmentIncrease ?? '',
    line.lineAmounts?.adjustmentDecrease ?? '',
    line.summaryContribution?.bookAmount ?? '',
    line.summaryContribution?.totalDeduction ?? '',
    line.summaryContribution?.adjustmentIncrease ?? '',
    line.summaryContribution?.adjustmentDecrease ?? '',
    line.ruleContext?.ruleVersion ?? '',
    line.ruleContext?.ruleId ?? '',
    line.ruleContext?.effectiveFrom ?? '',
    line.ruleContext?.effectiveTo ?? '',
    sources(line.sourceCells),
    line.status,
  ];
}

function markdownLine(line: TaxLineCalculation): string {
  return `| ${text(line.id)} | ${text(line.direction)} / ${text(line.date)} | ${text(line.taxCode)} / ${text(line.rate)} | ${text(line.lineAmounts?.netAmount)} | ${text(line.lineAmounts?.taxAmount)} | ${text(line.lineAmounts?.grossAmount)} | ${text(sourceSummary(line.sourceCells))} |`;
}

function markdownExpense(line: ExpenseCalculation): string {
  return `| ${text(line.id)} | ${text(line.category)} | ${text(line.lineAmounts?.bookAmount)} | ${text(line.lineAmounts?.totalDeduction)} | ${text(line.lineAmounts?.adjustmentIncrease)} / ${text(line.lineAmounts?.adjustmentDecrease)} | ${text(line.ruleContext?.ruleId)} | ${text(sourceSummary(line.sourceCells))} |`;
}

export function buildTaxReport(
  caseData: TaxCaseData,
  calculation: TaxCalculation,
  review: TaxReviewSummary,
  sourceAudits: readonly TaxSourceAudit[],
  metadata: { requestId: string; lineageId: string; revision: number },
  filing: TaxFilingState,
  mode: 'working' | TaxDeliveryMode = 'working',
  periodCascade?: TaxPeriodCascadeResult,
  staleArtifacts: TaxStaleArtifact[] = [],
): TaxReport {
  const vat = calculation.vat;
  const enterprise = calculation.enterprise;
  const testDraft = mode === 'draft' && (caseData.rules.synthetic || caseData.rules.testOnly);
  const visibleMark = testDraft ? '【测试草稿 TEST DRAFT】'
    : mode === 'draft' ? '【草稿 DRAFT】' : mode === 'final' ? '【FINAL 本地底稿；未申报】' : '【工作中 WORKING】';
  const cascadeMarkdown = periodCascade ? [
    '## 历史更正后续期间级联重算',
    '',
    `级联 ${text(periodCascade.id)} 从期间 ${text(periodCascade.targetPeriodId)} 开始，按 continuation DAG 拓扑重算；旧复核和旧处置不会自动批准新结果。`,
    '',
    '| 期间 | 当前请求 | 期初原值 | 前一期最新期末 | 新期初 | 原期末 | 新期末 | 期末 delta | 实际超额 | 未决超额 | 处置守恒 | 当前确认 |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- |',
    ...periodCascade.periods.map((period) => `| ${text(period.period.id)} | ${text(period.requestId)} | ${period.creditBridge.openingBefore} | ${period.creditBridge.openingFromPreviousEnding ?? '根期间'} | ${period.creditBridge.openingAfter} | ${period.creditBridge.endingBefore} | ${period.creditBridge.endingAfter} | ${period.delta.endingCredit} | ${period.dispositionSummary.overpaymentAmount} | ${period.dispositionSummary.unresolvedOverpaymentAmount} | ${period.dispositionSummary.conserved} | ${period.confirmed ? '已确认' : '待逐期复核/处置'} |`),
    '',
    `全部期间确认：${periodCascade.allPeriodsConfirmed ? '是' : '否'}；externalSubmission=false；filingDeclared=false；taxPayment=false；taxRefund=false。`,
    '',
    ...(staleArtifacts.length ? [
      '| 陈旧成果 | generation | 原请求/revision | 替代请求/revision |',
      '| --- | --- | --- | --- |',
      ...staleArtifacts.map((item) => `| ${item.kind} | ${text(item.generationId)} | ${text(item.requestId)}/${item.revision} | ${text(item.supersededByRequestId)}/${text(item.supersededByRevision)} |`),
      '',
    ] : []),
    '陈旧成果只追加标识，不覆盖、不删除历史字节，也不表示申报、缴税或退款。',
    '',
  ] : [];
  const markdown = [
    `# ${visibleMark}税务计算与人工复核底稿`,
    '',
    ...TAX_DISCLAIMERS.map((item) => `> ${item}`),
    '',
    '## 版本、辖区与规则',
    '',
    `- 请求：${text(metadata.requestId)}；lineage：${text(metadata.lineageId)}；revision：${metadata.revision}`,
    `- 期间：${text(caseData.period.id)}（${caseData.period.start} 至 ${caseData.period.end}，起止日均包含）`,
    `- 辖区：${text(caseData.jurisdiction)}；币种：CNY`,
    `- 规则集：${text(caseData.rules.id)} / ${text(caseData.rules.version)}；synthetic：${String(caseData.rules.synthetic)}；testOnly：${String(caseData.rules.testOnly)}`,
    `- 规则验证：${text(caseData.rules.verification.status)} / ${text(caseData.rules.verification.verifier)} / ${text(caseData.rules.verification.verifiedAt)}`,
    `- 规则来源：${text(caseData.rules.provenance ? `${caseData.rules.provenance.issuer} / ${caseData.rules.provenance.citation} / ${caseData.rules.provenance.retrievedAt}` : '未提供')}`,
    `- 规则复核：${text(caseData.rules.review.status)} / ${text(caseData.rules.review.reviewer)} / ${text(caseData.rules.review.reviewedAt)}`,
    `- 舍入：中间除法 ${caseData.rounding.calculationScale} 位；分行 ${caseData.rounding.lineScale} 位 ${caseData.rounding.lineMode}；汇总 ${caseData.rounding.summaryScale} 位 ${caseData.rounding.summaryMode}`,
    '',
    '## 增值税汇总（Decimal 字符串）',
    '',
    '| 项目 | 金额 |',
    '| --- | ---: |',
    `| 销项税额 | ${vat.outputTax} |`,
    `| 进项税额 | ${vat.inputTax} |`,
    `| 当期可抵扣进项 | ${vat.deductibleInputTax} |`,
    `| 抵扣待审进项（未计入当期抵扣） | ${vat.pendingReviewInputTax} |`,
    `| 不可抵扣进项（未计入当期抵扣） | ${vat.nonDeductibleInputTax} |`,
    `| 期初留抵 | ${vat.openingCredit} |`,
    `| 抵减期初留抵前应纳增值税 | ${vat.payableBeforeCredit} |`,
    `| 应纳增值税（当前计算值，非付款结果） | ${vat.currentPayable} |`,
    `| 当前留抵 | ${vat.currentCredit} |`,
    `| 期末留抵 | ${vat.endingCredit} |`,
    `| 下一期间结转计算值（须经人工处置才可信任） | ${vat.nextPeriodCarryforward} |`,
    '',
    `留抵恒等式与进项分态守恒：${vat.conserved ? '通过' : '未通过'}。红字/负数按原符号参与汇总。`,
    '',
    '## 发票与交易逐行轨迹摘要',
    '',
    '| ID | 方向 / 日期 | 税码 / 税率 | 分行净额 | 分行税额 | 分行价税合计 | 来源范围 |',
    '| --- | --- | --- | ---: | ---: | ---: | --- |',
    ...(calculation.lines.length ? calculation.lines.map(markdownLine) : ['| - | - | - | - | - | - | 无行 |']),
    '',
    '完整 multiply/divide/quantize、逐字段来源、规则、状态与尾差分摊轨迹见工作簿“计算轨迹”和 tax-calculation.json。',
    '',
    '## 企业所得税费用与调整',
    '',
    '| 项目 | 金额 |',
    '| --- | ---: |',
    `| 账面费用 | ${enterprise.bookExpenses} |`,
    `| 基础扣除 | ${enterprise.baseDeduction} |`,
    `| 加计扣除 | ${enterprise.additionalDeduction} |`,
    `| 税前扣除合计 | ${enterprise.totalDeduction} |`,
    `| 纳税调增 | ${enterprise.adjustmentIncrease} |`,
    `| 纳税调减 | ${enterprise.adjustmentDecrease} |`,
    `| 会计利润 | ${enterprise.accountingProfit} |`,
    `| 调整后所得 | ${enterprise.adjustedIncome} |`,
    `| 计税所得（负数按零列示，不代表亏损弥补结论） | ${enterprise.taxableIncome} |`,
    `| 企业所得税计算值（非申报结果） | ${enterprise.incomeTaxAmount ?? '规则未唯一确定，需复核'} |`,
    '',
    `企税规则：${text(enterprise.ruleContext?.ruleId ?? '未选择')}；规则版本：${text(enterprise.ruleContext?.ruleVersion ?? caseData.rules.version)}；生效区间：${text(enterprise.ruleContext?.effectiveFrom)}..${text(enterprise.ruleContext?.effectiveTo)}`,
    '',
    '| 费用 ID | 类别 | 账面 | 扣除 | 调增 / 调减 | 规则 ID | 来源范围 |',
    '| --- | --- | ---: | ---: | ---: | --- | --- |',
    ...(calculation.expenses.length ? calculation.expenses.map(markdownExpense) : ['| - | - | - | - | - | 无行 | - |']),
    '',
    '## 申报复核计划、更正与人工处置',
    '',
    `- 计划：${text(filing.schedule.id)}；复核计划日 ${filing.schedule.reviewDueDate}；申报计划日 ${filing.schedule.filingDueDate}；状态 ${filing.schedule.status}`,
    `- 当前 filing：${text(filing.current.id)}；revision=${filing.current.revision}；类型=${filing.current.kind}；fingerprint=${text(filing.current.fingerprint)}`,
    `- 当前记录不等于申报成功；externalSubmission=false，filingDeclared=false。`,
    `- 付款/留抵处置守恒：currentPayable=${filing.dispositionSummary.currentPayable}；用户付款记录合计=${filing.dispositionSummary.recordedPaymentAmount}；remainingPayable=${filing.dispositionSummary.remainingPayable}（保留原签名差额，负数表示实际超额付款）；retainedCredit=${filing.dispositionSummary.recordedRetainedCredit}；trustedNextPeriodOpening=${filing.dispositionSummary.trustedNextPeriodOpening ?? '尚未形成'}`,
    `- 超额付款处置：overpaymentAmount=${filing.dispositionSummary.overpaymentAmount}；recordedRefundAmount=${filing.dispositionSummary.recordedRefundAmount}；recordedOtherDispositionAmount=${filing.dispositionSummary.recordedOtherDispositionAmount}；unresolvedOverpaymentAmount=${filing.dispositionSummary.unresolvedOverpaymentAmount}；conserved=${filing.dispositionSummary.conserved}。unresolvedOverpaymentAmount 大于零表示超额仍未全部覆盖；全额有效证据覆盖后为 0。taxRefund=false，不自动退款、申请退税或声明税务机关受理/批准。`,
    '',
    '| 更正税行 | 原税额 | 更正税额 | 税额 delta | 来源 |',
    '| --- | ---: | ---: | ---: | --- |',
    ...(filing.current.deltaByTaxLine.length ? filing.current.deltaByTaxLine.map((delta) => `| ${text(delta.lineId)} | ${text(delta.previous?.taxAmount ?? '新增前行不存在')} | ${text(delta.current?.taxAmount ?? '更正后排除')} | ${delta.delta.taxAmount} | ${text(sources(delta.sourceRefs))} |`) : ['| - | - | - | - | 当前非更正 filing |']),
    '',
    ...(filing.current.kind === 'corrected' ? [`更正理由：${text(filing.current.reason)}；reviewer=${text(filing.current.reviewer)}；currentRevision=${filing.current.revision}；sourceRefs=${text(sources(filing.current.sourceRefs))}`, ''] : []),
    ...(filing.reviews.filter((item) => item.revision === filing.current.revision).map((item) => `用户 filing 复核记录：${item.decision}；reviewer=${text(item.reviewer)}；reason=${text(item.reason)}；receipt=${text(item.receipt?.reference ?? '未提供')}。回执仅为用户引用，不表示申报成功。`)),
    ...(filing.dispositions.filter((item) => item.revision === filing.current.revision).map((item) => `用户处置记录：${item.kind}；amount=${item.amount}；reviewer=${text(item.reviewer)}；recordedAt=${item.recordedAt}；receipt=${text(item.receipt?.reference ?? '不适用/未提供')}；paymentReceiptReference=${text(item.kind === 'refund' || item.kind === 'other-disposition' ? item.paymentReceiptReference : '不适用')}；仅为用户记录，不表示银行结果、自动付款、退款或税务机关受理/批准。`)),
    '',
    ...cascadeMarkdown,
    '## 舍入与尾差守恒',
    '',
    '| 分量 | 分行合计 | 汇总精度分行合计 | 汇总值 | 精度调整 | 尾差分摊 | 独立舍入差额 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...calculation.rounding.map((item) => `| ${item.component} | ${item.lineTotal} | ${item.scaledLineTotal} | ${item.summaryTotal} | ${item.scaleAdjustment} | ${item.residualAdjustment} | ${item.derivedDifference} |`),
    '',
    '汇总净额与价税合计分别锚定未舍入合计；税额由两者之差派生，确保每行和汇总均满足“净额 + 税额 = 价税合计”。',
    '',
    '## 异常与人工复核',
    '',
    '| 异常 ID | 代码 | 级别 | 处置 | 复核状态 | 说明 | 来源 |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...(calculation.issues.length ? calculation.issues.map((issue) => `| ${text(issue.id)} | ${text(issue.code)} | ${issue.severity} | ${issue.resolution} | ${issueStatus(issue, review)} | ${text(issue.message)} | ${text(sources(issue.sourceCells))} |`) : ['| - | - | - | - | - | 无异常 | - |']),
    '',
    `可交付状态：${review.readyForDelivery ? '是，仍只生成本地计划' : '否'}。revision-required 异常必须修订规则或数据，不能仅点击复核消除。`,
    '',
    '## 来源快照（由宿主提供）',
    '',
    ...(sourceAudits.length ? sourceAudits.map((source) => `- ${text(source.id)}：${text(source.sheet)}!${text(source.range)}，${source.recordCount} 行；SHA-256=${text(source.provenance?.sha256 ?? '未提供')}`) : ['- 无表格来源；使用显式结构化行及其来源单元格。']),
  ].join('\n');

  const summarySheet: TaxWorkbookSheet = {
    name: '汇总',
    columns: ['项目', '值', '来源或规则'],
    rows: [
      ['规则集', `${caseData.rules.id} / ${caseData.rules.version}`, caseData.rules.provenance?.citation ?? 'synthetic/testOnly/未提供来源'],
      ['交付标记', visibleMark, `mode=${mode}; 不表示申报或付款成功`],
      ['期间', `${caseData.period.start}..${caseData.period.end}`, caseData.period.id],
      ['销项税额', vat.outputTax, '销项行汇总分摊税额'],
      ['进项税额', vat.inputTax, '进项行汇总分摊税额'],
      ['可抵扣进项', vat.deductibleInputTax, 'deductible 行'],
      ['抵扣待审进项', vat.pendingReviewInputTax, 'pending-review 行，不计入当期抵扣'],
      ['不可抵扣进项', vat.nonDeductibleInputTax, 'non-deductible 行，不计入当期抵扣'],
      ['期初留抵', vat.openingCredit, caseData.openingCredit.sourceCell.address],
      ['应纳增值税计算值', vat.currentPayable, '当前计算值，非付款结果'],
      ['当前留抵', vat.currentCredit, '期初留抵+可抵扣进项-销项'],
      ['期末留抵', vat.endingCredit, '留抵恒等式'],
      ['下一期间结转计算值', vat.nextPeriodCarryforward, filing.dispositionSummary.trustedNextPeriodOpening === null ? '尚未完成人工处置' : '已形成可信任结转'],
      ['用户付款记录合计', filing.dispositionSummary.recordedPaymentAmount, '仅用户记录，不是银行结果'],
      ['剩余应纳/付款差额', filing.dispositionSummary.remainingPayable, '兼容字段：currentPayable-用户付款记录；负数=实际超额付款，不随退款改写'],
      ['实际超额付款', filing.dispositionSummary.overpaymentAmount, 'max(recordedPaymentAmount-currentPayable,0)，不是 VAT 留抵'],
      ['已记录退款', filing.dispositionSummary.recordedRefundAmount, '独立用户回执并关联有效付款；taxRefund=false'],
      ['已记录其他超额处置', filing.dispositionSummary.recordedOtherDispositionAmount, '独立用户回执并关联有效付款；不自动抵减其他期间'],
      ['未决超额付款', filing.dispositionSummary.unresolvedOverpaymentAmount, '部分处置时大于零并阻断；全额有效证据覆盖后为零'],
      ['超额及付款/留抵处置守恒', String(filing.dispositionSummary.conserved), '仅守恒且复核 ready 时才可形成 trustedNextPeriodOpening'],
      ['账面费用', enterprise.bookExpenses, '费用行汇总'],
      ['税前扣除合计', enterprise.totalDeduction, '费用规则'],
      ['纳税调增', enterprise.adjustmentIncrease, '费用行汇总'],
      ['纳税调减', enterprise.adjustmentDecrease, '费用行汇总'],
      ['会计利润', enterprise.accountingProfit, caseData.enterprise.accountingProfit.sourceCell.address],
      ['调整后所得', enterprise.adjustedIncome, '会计利润+调增-调减'],
      ['计税所得', enterprise.taxableIncome, '负数按零列示，不处理亏损弥补'],
      ['企业所得税计算值', enterprise.incomeTaxAmount ?? '', enterprise.ruleContext?.ruleId ?? '需复核'],
    ],
    stringAmountColumns: [1],
  };
  const vatSheet: TaxWorkbookSheet = {
    name: '发票交易明细',
    columns: ['ID', '类型', '方向', '日期', '税码', '税率', '分行净额', '分行税额', '分行价税', '汇总净额', '汇总税额', '汇总价税', '净额尾差', '税额尾差', '规则版本', '规则ID', '生效日', '失效日', '来源单元格', '状态'],
    rows: calculation.lines.map(lineRow),
    stringAmountColumns: [5, 6, 7, 8, 9, 10, 11, 12, 13],
  };
  const expenseSheet: TaxWorkbookSheet = {
    name: '企税费用明细',
    columns: ['ID', '日期', '类别', '分行账面', '分行基础扣除', '分行加计扣除', '分行扣除合计', '分行调增', '分行调减', '汇总账面', '汇总扣除', '汇总调增', '汇总调减', '规则版本', '规则ID', '生效日', '失效日', '来源单元格', '状态'],
    rows: calculation.expenses.map(expenseRow),
    stringAmountColumns: [3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
  };
  const issueSheet: TaxWorkbookSheet = {
    name: '异常与复核',
    columns: ['异常ID', '代码', '级别', '处置', '复核状态', '说明', '关联行', '来源单元格'],
    rows: calculation.issues.length
      ? calculation.issues.map((issue) => [issue.id, issue.code, issue.severity, issue.resolution, issueStatus(issue, review), issue.message, issue.lineIds.join(','), sources(issue.sourceCells)])
      : [['-', '-', '-', '-', '-', '无异常', '-', '-']],
    stringAmountColumns: [],
  };
  const traceRows: string[][] = [];
  for (const [kind, lines] of [['VAT', calculation.lines], ['CIT', calculation.expenses]] as const) {
    for (const line of lines) for (const step of line.trace) {
      traceRows.push([kind, line.id, String(step.sequence), step.operation, step.inputs.join(' | '), step.output, step.scale === undefined ? '' : String(step.scale), step.roundingMode ?? '', step.note]);
    }
  }
  const traceSheet: TaxWorkbookSheet = {
    name: '计算轨迹',
    columns: ['类型', '行ID', '序号', '操作', '输入', '输出', '精度', '舍入模式', '说明'],
    rows: traceRows,
    stringAmountColumns: [4, 5],
  };
  const ruleRows: string[][] = [];
  for (const rule of caseData.rules.vatRates) ruleRows.push(['VAT', rule.id, rule.taxCode, rule.rate, rule.effectiveFrom, rule.effectiveTo ?? '', caseData.rules.version, caseData.rules.jurisdiction]);
  for (const rule of caseData.rules.corporateIncomeTaxRates) ruleRows.push(['CIT_RATE', rule.id, '', rule.rate, rule.effectiveFrom, rule.effectiveTo ?? '', caseData.rules.version, caseData.rules.jurisdiction]);
  for (const rule of caseData.rules.expenseDeductions) ruleRows.push(['EXPENSE', rule.id, rule.category, [rule.costRate, rule.revenueRate, rule.fixedLimit, rule.additionalRate].filter((item) => item !== undefined).join('|'), rule.effectiveFrom, rule.effectiveTo ?? '', caseData.rules.version, caseData.rules.jurisdiction]);
  const ruleSheet: TaxWorkbookSheet = {
    name: '规则快照',
    columns: ['类型', '规则ID', '税码或类别', '税率或限额参数', '生效日', '失效日', '规则版本', '辖区'],
    rows: ruleRows.sort((left, right) => compareText(`${left[0]}|${left[1]}`, `${right[0]}|${right[1]}`)),
    stringAmountColumns: [3],
  };
  const roundingSheet: TaxWorkbookSheet = {
    name: '舍入守恒',
    columns: ['分量', '未舍入合计', '分行合计', '汇总精度分行合计', '汇总值', '精度调整', '尾差分摊', '独立舍入值', '派生差额', '守恒'],
    rows: calculation.rounding.map((item) => [item.component, item.unroundedTotal, item.lineTotal, item.scaledLineTotal, item.summaryTotal, item.scaleAdjustment, item.residualAdjustment, item.independentlyRoundedRawTotal, item.derivedDifference, String(item.conserved)]),
    stringAmountColumns: [1, 2, 3, 4, 5, 6, 7, 8],
  };
  const filingSheet: TaxWorkbookSheet = {
    name: '申报复核与更正',
    columns: ['requestId', 'revision', '类型', '理由', '复核人', 'fingerprint', '税行', '原税额', '更正税额', '税额delta', 'sourceId+Sheet!Cell'],
    rows: filing.history.flatMap((record) => record.deltaByTaxLine.length
      ? record.deltaByTaxLine.map((delta) => [record.requestId, String(record.revision), record.kind, record.reason, record.reviewer ?? '', record.fingerprint, delta.lineId, delta.previous?.taxAmount ?? '', delta.current?.taxAmount ?? '', delta.delta.taxAmount, sources(delta.sourceRefs)])
      : [[record.requestId, String(record.revision), record.kind, record.reason, record.reviewer ?? '', record.fingerprint, '', '', '', '', sources(record.sourceRefs)]]),
    stringAmountColumns: [7, 8, 9],
  };
  const dispositionSheet: TaxWorkbookSheet = {
    name: '人工处置与结转',
    columns: ['requestId', 'revision', 'periodId', '类型', '金额', '理由', '记录人', '记录时间', '用户提供处置回执引用', '关联有效付款回执', 'sourceId+Sheet!Cell', '边界'],
    rows: filing.dispositions.length ? filing.dispositions.map((record) => [
      record.requestId, String(record.revision), record.periodId ?? '', record.kind, record.amount, record.reason, record.reviewer,
      String(record.recordedAt), record.receipt?.reference ?? '',
      record.kind === 'refund' || record.kind === 'other-disposition' ? record.paymentReceiptReference : '',
      sources(record.sourceRefs),
      record.kind === 'refund' || record.kind === 'other-disposition'
        ? '仅用户超额处置记录；taxRefund=false；非自动退款/抵税/跨期抵减/税务机关受理或批准'
        : '仅用户记录；非银行结果/非自动付款',
    ]) : [
      ['-', '-', '-', '-', '-', '无付款/处置回执记录（不表示已付款、已退款或已申报）', '-', '-', '-', '-', '-', '仅用户记录；非银行结果/非自动付款或退款'],
    ],
    stringAmountColumns: [4],
  };
  const cascadeSheets: TaxWorkbookSheet[] = periodCascade ? [
    {
      name: '期间级联重算',
      columns: ['期间', '请求ID', 'revision', '前请求ID', '期初原值', '前一期最新期末', '新期初', '原期末', '新期末', '期末delta', '实际超额', '已退款', '其他超额处置', '未决超额', '处置守恒', '桥接守恒', '逐期确认'],
      rows: periodCascade.periods.map((period) => [
        period.period.id, period.requestId, String(period.revision), period.previousRequestId,
        period.creditBridge.openingBefore, period.creditBridge.openingFromPreviousEnding ?? '', period.creditBridge.openingAfter,
        period.creditBridge.endingBefore, period.creditBridge.endingAfter, period.delta.endingCredit,
        period.dispositionSummary.overpaymentAmount, period.dispositionSummary.recordedRefundAmount,
        period.dispositionSummary.recordedOtherDispositionAmount, period.dispositionSummary.unresolvedOverpaymentAmount,
        String(period.dispositionSummary.conserved), String(period.creditBridge.conserved), String(period.confirmed),
      ]),
      stringAmountColumns: [4, 5, 6, 7, 8, 9, 10, 11, 12, 13],
    },
    {
      name: '级联回执去重',
      columns: ['期间', '类型', 'reference', '关联有效付款回执', '金额', '请求ID', 'revision', '来源单元格'],
      rows: periodCascade.periods.some((period) => period.receipts.length > 0) ? periodCascade.periods.flatMap((period) => period.receipts.map((receipt) => [
        receipt.periodId, receipt.kind, receipt.reference, receipt.paymentReceiptReference ?? '', receipt.amount,
        receipt.requestId, String(receipt.revision), sources(receipt.sourceRefs),
      ])) : [
        ['-', '-', '-', '-', '-', '-', '-', '无付款/退款/其他处置回执记录（不表示已付款、已申报或已退款）；无来源单元格'],
      ],
      stringAmountColumns: [4],
    },
    {
      name: '陈旧成果不覆盖',
      columns: ['类型', 'generationId', '原请求ID', '原revision', '替代请求ID', '替代revision', '原因'],
      rows: staleArtifacts.map((item) => [
        item.kind, item.generationId, item.requestId ?? '', String(item.revision),
        item.supersededByRequestId ?? '', item.supersededByRevision === null ? '' : String(item.supersededByRevision), item.reason,
      ]),
      stringAmountColumns: [],
    },
  ] : [];
  return {
    markdown,
    workbook: {
      name: '税务计算底稿.xlsx',
      sheets: [summarySheet, vatSheet, expenseSheet, issueSheet, traceSheet, ruleSheet, roundingSheet, filingSheet, dispositionSheet, ...cascadeSheets],
    },
    mode,
    visibleMark,
  };
}
