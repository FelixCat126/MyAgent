import { cloneFinanceJson } from '../checkpoint';
import type { FinanceWorkbookCell, FinanceWorkbookSheet, FinanceWorkbookSpec } from '../engine-types';
import { JOURNAL_CATEGORY_LABELS, JOURNAL_RULES, JOURNAL_SEVERITY_LABELS } from './rules';
import type {
  FinanceJournalAuditCheckpoint, FinanceJournalAuditDeliveryPlan, FinanceJournalAuditResult,
  JournalBalanceRow, JournalFinding,
} from './types';

const GENERATION_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
const SHA256 = /^[a-f0-9]{64}$/;
/** DOCX/PDF 只列出前若干条，完整清单以 XLSX 与 run.json 为准。 */
const DOCUMENT_FINDING_LIMIT = 300;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown): string {
  return value === null || value === undefined || value === '' ? '—' : String(value);
}

function sheet(name: string, columns: string[], rows: FinanceWorkbookCell[][]): FinanceWorkbookSheet {
  return {
    name, columns,
    rows: rows.length ? rows : [['无记录', ...Array.from({ length: columns.length - 1 }, () => '—')]],
    // 金额、凭证号和科目编码全部保持文本，宿主不得转为可能丢精度的数值单元格。
    stringAmountColumns: columns.map((_column, index) => index),
  };
}

function ruleBasis() {
  return { kind: 'rule-free-deterministic' as const, reason: '分录差错检查底稿仅依据所提供来源的确定性规则结果，不表示审计意见或鉴证结论。' };
}

export interface JournalAuditPublication {
  published: true;
  generationId: string;
  requestId: string;
  revision: number;
  mode: 'draft';
  testDraft: false;
  scope: 'sensitive-detail';
  resultFingerprint: string;
  artifacts: Array<{ kind: string; name: string; path: string; size: number; type: string; sha256: string }>;
}

const SIDE_LABEL: Record<string, string> = { debit: '借方', credit: '贷方' };

export function journalAuditWorkbook(result: FinanceJournalAuditResult): FinanceWorkbookSpec {
  const findings = result.findings;
  return {
    name: '会计分录差错检查底稿.xlsx',
    sheets: [
      sheet('检查摘要', ['指标', '值'], [
        ['检查请求', result.requestId],
        ['检查期间', result.period ? `${result.period.start} 至 ${result.period.end}（${result.periodSource === 'provided' ? '显式提供' : '取自凭证日期'}）` : '无法确定'],
        ['凭证张数', result.summary.voucherCount], ['分录行数', result.summary.lineCount],
        ['无法读取的行数', result.summary.invalidRowCount], ['科目数', result.summary.accountCount],
        ['提供科目表', result.summary.chartProvided ? '是' : '否'], ['提供期初余额', result.summary.openingProvided ? '是' : '否'],
        ['借方发生额合计', result.summary.totalDebit], ['贷方发生额合计', result.summary.totalCredit],
        ['借贷合计差额', result.summary.totalDifference], ['不平凭证数', result.summary.unbalancedVoucherCount],
        ['差错（确定）', result.summary.errorCount], ['疑似（需核实）', result.summary.warningCount], ['提示（需职业判断）', result.summary.infoCount],
        ['无差错级发现', result.summary.pass ? '是' : '否'], ['结果指纹', result.resultFingerprint],
        ['边界', result.boundaries[0]!],
      ]),
      sheet('差错汇总', ['规则', '级别', '差错类型', '标题', '数量'], result.summary.findingCounts.map((entry) => {
        const rule = JOURNAL_RULES.find((candidate) => candidate.id === entry.ruleId);
        return [entry.ruleId, JOURNAL_SEVERITY_LABELS[entry.severity], rule ? JOURNAL_CATEGORY_LABELS[rule.category] : '', rule?.title ?? '', entry.count];
      })),
      sheet('差错清单', ['编号', '级别', '差错类型', '规则', '标题', '凭证号', '行号', '日期', '科目', '金额', '说明', '诊断线索', '建议', '来源单元格', '依据'], findings.map((finding) => [
        finding.id, finding.severityLabel, finding.categoryLabel, finding.ruleId, finding.title,
        finding.voucherIds.join('、'), finding.lineIds.join('、'), finding.date ?? '', finding.accountCodes.join('、'), finding.amount,
        finding.message, finding.diagnostics.map((item) => item.message).join('；'), finding.suggestion,
        finding.sourceRefs.map((ref) => ref.address).join('、'), finding.basis,
      ])),
      sheet('建议更正分录', ['对应发现', '类型', '说明', '科目编码', '科目名称', '借方', '贷方'], result.corrections.flatMap((correction) => [
        [correction.findingId, correction.kind, correction.note, '', '', '', ''],
        ...correction.lines.map((line) => [correction.findingId, correction.kind, '', line.accountCode, line.accountName, line.debit, line.credit]),
      ])),
      sheet('科目余额', ['科目编码', '科目名称', '类别', '正常方向', '期初借方', '期初贷方', '本期借方', '本期贷方', '期末借方', '期末贷方', '方向异常', '期间内首次异常日期', '分录行数'],
        result.balances.map((row: JournalBalanceRow) => [
          row.accountCode, row.accountName, row.category ?? '', row.normalDirection ? SIDE_LABEL[row.normalDirection] : '未知',
          row.openingProvided ? row.openingDebit : '未提供', row.openingProvided ? row.openingCredit : '未提供',
          row.periodDebit, row.periodCredit, row.closingDebit, row.closingCredit, row.abnormal ? '是' : '否', row.runningAbnormalDate ?? '', row.lineCount,
        ])),
      sheet('科目角色解析', ['科目编码', '科目名称', '语义角色', '解析依据'], result.roleResolution.map((entry) => [
        entry.accountCode, entry.accountName, entry.roleLabel, entry.roleBasis,
      ])),
      sheet('规则执行状态', ['规则', '状态', '原因'], result.ruleStatuses.map((entry) => [entry.ruleId, entry.status, entry.reason])),
      sheet('规则说明', ['规则', '级别', '差错类型', '标题', '判断逻辑', '建议', '依据'], result.rules.map((rule) => [
        rule.id, JOURNAL_SEVERITY_LABELS[rule.severity], rule.category, rule.title, rule.description, rule.suggestion, rule.basis,
      ])),
      sheet('来源', ['来源ID', '类型', '文件', 'Sheet', '范围', '首行表头', '记录数', '原件SHA-256'],
        result.sources.map((source) => [source.id, source.kind, source.name, source.sheet, source.range, source.hasHeader ? '是' : '否', source.recordCount, source.sha256])),
    ],
  };
}

function markdownCell(value: unknown): string {
  return text(value).replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

export function journalAuditMarkdown(result: FinanceJournalAuditResult): string {
  const lines: string[] = [
    '# 会计分录差错检查底稿', '',
    `> ${result.boundaries[0]}`, '',
    `- 检查请求：${result.requestId}`,
    `- 检查期间：${result.period ? `${result.period.start} 至 ${result.period.end}（${result.periodSource === 'provided' ? '显式提供' : '取自凭证日期范围'}）` : '无法确定'}`,
    `- 凭证 / 分录行 / 无法读取的行：${result.summary.voucherCount} / ${result.summary.lineCount} / ${result.summary.invalidRowCount}`,
    `- 借方发生额合计 ${result.summary.totalDebit}，贷方发生额合计 ${result.summary.totalCredit}，差额 ${result.summary.totalDifference}；不平凭证 ${result.summary.unbalancedVoucherCount} 张`,
    `- 差错（确定）${result.summary.errorCount} 项，疑似 ${result.summary.warningCount} 项，提示 ${result.summary.infoCount} 项`,
    `- 提供科目表：${result.summary.chartProvided ? '是' : '否'}；提供期初余额：${result.summary.openingProvided ? '是' : '否'}`,
    `- 结果指纹：${result.resultFingerprint}`, '',
    '## 差错汇总', '', '| 规则 | 级别 | 标题 | 数量 |', '| --- | --- | --- | --- |',
    ...result.summary.findingCounts.map((entry) => `| ${entry.ruleId} | ${JOURNAL_SEVERITY_LABELS[entry.severity]} | ${markdownCell(result.rules.find((rule) => rule.id === entry.ruleId)?.title)} | ${entry.count} |`),
    '',
    '## 差错清单', '',
    '| 编号 | 级别 | 规则 | 凭证号 | 科目 | 金额 | 说明 | 建议 |', '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...result.findings.slice(0, DOCUMENT_FINDING_LIMIT).map((finding: JournalFinding) => `| ${finding.id} | ${JOURNAL_SEVERITY_LABELS[finding.severity]} | ${finding.ruleId} | ${markdownCell(finding.voucherIds.join('、'))} | ${markdownCell(finding.accountCodes.join('、'))} | ${finding.amount} | ${markdownCell(finding.message)} | ${markdownCell(finding.suggestion)} |`),
    ...(result.findings.length > DOCUMENT_FINDING_LIMIT ? ['', `> 文档只列出前 ${DOCUMENT_FINDING_LIMIT} 条，完整 ${result.findings.length} 条见 XLSX“差错清单”与 run.json。`] : []),
  ];
  if (result.corrections.length) {
    lines.push('', '## 建议更正分录（需人工确认，不自动过账）', '', '| 发现 | 科目 | 借方 | 贷方 | 说明 |', '| --- | --- | --- | --- | --- |');
    for (const correction of result.corrections) {
      lines.push(`| ${correction.findingId} | — | — | — | ${markdownCell(correction.note)} |`);
      for (const line of correction.lines) {
        lines.push(`| ${correction.findingId} | ${markdownCell(`${line.accountCode} ${line.accountName}`)} | ${line.debit} | ${line.credit} | — |`);
      }
    }
  }
  const skipped = result.ruleStatuses.filter((entry) => entry.status === 'skipped');
  if (skipped.length) {
    lines.push('', '## 未执行的规则', '', ...skipped.map((entry) => `- ${entry.ruleId}：${entry.reason}`));
  }
  lines.push('', '## 规则说明', '', '| 规则 | 级别 | 标题 | 判断逻辑 |', '| --- | --- | --- | --- |',
    ...result.rules.map((rule) => `| ${rule.id} | ${JOURNAL_SEVERITY_LABELS[rule.severity]} | ${markdownCell(rule.title)} | ${markdownCell(rule.description)} |`), '');
  return lines.join('\n');
}

function requireAuditCheckpoint(value: unknown): FinanceJournalAuditCheckpoint {
  if (!isRecord(value) || value.kind !== 'finance-journal-audit' || value.schemaVersion !== 1
    || !isRecord(value.result) || value.result.resultFingerprint !== value.resultFingerprint
    || !Array.isArray(value.deliveryPreparations) || !Array.isArray(value.publications)) {
    throw new Error('分录差错底稿交付需要当前分录差错检查的检查点');
  }
  return cloneFinanceJson(value) as unknown as FinanceJournalAuditCheckpoint;
}

const BASE_NAME = '会计分录差错检查底稿';

/** Sensitive-detail only: full voucher numbers, accounts, amounts and source cells never enter an ordinary generation. */
export function prepareJournalAuditDelivery(rawCheckpoint: unknown, input: Record<string, unknown>): FinanceJournalAuditDeliveryPlan {
  const checkpoint = requireAuditCheckpoint(rawCheckpoint);
  const delivery = input.delivery;
  if (!isRecord(delivery) || typeof delivery.generationId !== 'string' || !GENERATION_ID.test(delivery.generationId)) {
    throw new Error('分录差错底稿交付必须显式提供文件安全的 generationId');
  }
  if (delivery.mode !== undefined && delivery.mode !== 'draft') throw new Error('分录差错底稿只能是草稿，不提供 final');
  if (delivery.scope !== 'sensitive-detail') throw new Error('分录差错底稿包含完整凭证明细，必须选择 sensitive-detail');
  const authorization = delivery.sensitiveAuthorization;
  if (!isRecord(authorization) || authorization.detailGranted !== true || authorization.scopeGranted !== true) {
    throw new Error('分录差错底稿需要两个不同的显式授权');
  }
  if (checkpoint.deliveryPreparations.some((plan) => (plan as { generationId?: string }).generationId === delivery.generationId)
    || checkpoint.publications.some((item) => (item as { generationId?: string }).generationId === delivery.generationId)) {
    throw new Error(`generationId 已使用：${delivery.generationId}`);
  }
  // Only delivery.expectedFingerprint is honoured: the workspace rebuilds `delivery` from the active view's
  // controls, so an unrelated fingerprint inherited from another view can never act as a stale confirmation.
  const expectedFingerprint = delivery.expectedFingerprint;
  if (expectedFingerprint !== undefined && expectedFingerprint !== checkpoint.resultFingerprint) {
    throw new Error('expectedFingerprint 必须匹配最新权威结果');
  }
  const result = checkpoint.result;
  const workbook = journalAuditWorkbook(result);
  const markdown = `> 敏感底稿：含完整凭证号、科目、金额和来源单元格，仅限授权范围内使用；不构成审计意见，不自动更正、过账或写回账簿。\n\n${journalAuditMarkdown(result)}`;
  const classification = {
    mode: 'draft' as const, testDraft: false as const, scope: 'sensitive-detail' as const,
    resultFingerprint: checkpoint.resultFingerprint, readyForFinalDelivery: false, ruleBasis: ruleBasis(),
  };
  return {
    generationId: delivery.generationId, sourceRequestId: checkpoint.requestId, revision: 1,
    mode: 'draft', testDraft: false, scope: 'sensitive-detail', resultFingerprint: checkpoint.resultFingerprint,
    document: { name: `${BASE_NAME}.docx`, format: 'docx', content: { format: 'markdown', text: markdown } },
    pdf: { name: `${BASE_NAME}.pdf`, format: 'pdf', content: { format: 'markdown', text: markdown } },
    workbook,
    archive: {
      name: `${BASE_NAME}-${delivery.generationId}.zip`,
      entries: [
        { kind: 'artifact-step', stepId: 'render-document', path: 'artifact', name: `${BASE_NAME}.docx` },
        { kind: 'artifact-step', stepId: 'render-pdf', path: 'artifact', name: `${BASE_NAME}.pdf` },
        { kind: 'artifact-step', stepId: 'render-workbook', path: 'artifact', name: workbook.name },
        { kind: 'inline-json', name: 'run.json', content: { schemaVersion: 1, scope: 'sensitive-detail', result } },
      ],
      manifest: {
        name: 'manifest.json',
        content: {
          schemaVersion: 1, generationId: delivery.generationId, sourceRequestId: checkpoint.requestId, revision: 1,
          mode: 'draft', testDraft: false, scope: 'sensitive-detail', resultFingerprint: checkpoint.resultFingerprint,
          readyForFinalDelivery: false, ruleBasis: classification.ruleBasis, classification,
          generatorVersion: result.generatorVersion, sources: result.sources,
          warnings: ['敏感底稿含完整凭证号、科目、金额及来源单元格，仅限授权范围内使用。'],
        },
      },
    },
  };
}

/** Only a trusted host publish receipt can add a publication; the plan itself is never evidence. */
export function recordJournalAuditPublication(rawCheckpoint: unknown, receipt: unknown): FinanceJournalAuditCheckpoint {
  const checkpoint = requireAuditCheckpoint(rawCheckpoint);
  const plan = checkpoint.deliveryPreparations.at(-1) as unknown as FinanceJournalAuditDeliveryPlan | undefined;
  if (!isRecord(receipt) || receipt.published !== true || receipt.externalSubmission !== false
    || typeof receipt.generationId !== 'string' || !receipt.generationId || !Array.isArray(receipt.artifacts)) {
    throw new Error('分录差错底稿需要真实、未外发的宿主发布回执');
  }
  if (!plan || plan.generationId !== receipt.generationId || plan.sourceRequestId !== checkpoint.requestId) {
    throw new Error('发布回执必须与当前交付计划、generation 和请求一致');
  }
  if (receipt.mode !== plan.mode || receipt.testDraft !== plan.testDraft
    || (receipt.scope !== undefined && receipt.scope !== plan.scope)
    || (receipt.resultFingerprint !== undefined && receipt.resultFingerprint !== plan.resultFingerprint)) {
    throw new Error('发布回执 mode/scope/fingerprint 必须与最新交付计划一致');
  }
  if (checkpoint.publications.some((item) => (item as { generationId?: string }).generationId === receipt.generationId)) {
    throw new Error(`generationId 已存在历史成果：${receipt.generationId}`);
  }
  if (!receipt.artifacts.length) throw new Error('发布回执没有实际成果文件');
  const artifacts = receipt.artifacts.map((value) => {
    if (!isRecord(value) || typeof value.name !== 'string' || !value.name || typeof value.path !== 'string' || !value.path
      || typeof value.sha256 !== 'string' || !SHA256.test(value.sha256)
      || !Number.isSafeInteger(value.size) || Number(value.size) < 0 || typeof value.type !== 'string' || !value.type) {
      throw new Error('发布回执包含无效文件名称、路径、大小、类型或 SHA-256');
    }
    return { kind: String(value.kind ?? 'other'), name: value.name, path: value.path, size: Number(value.size), type: value.type, sha256: value.sha256 };
  });
  const expected = [...plan.archive.entries.map((entry) => entry.name), plan.archive.manifest.name, plan.archive.name];
  const actual = artifacts.map((artifact) => artifact.name);
  if (new Set(expected).size !== expected.length || actual.length !== expected.length
    || expected.some((name) => !actual.includes(name)) || actual.some((name) => !expected.includes(name))) {
    throw new Error('发布回执必须精确覆盖计划内 DOCX、PDF、XLSX、run.json、manifest 和 ZIP，不得缺失、计划外或重复');
  }
  const publication: JournalAuditPublication = {
    published: true, generationId: receipt.generationId, requestId: checkpoint.requestId, revision: 1,
    mode: plan.mode, testDraft: false, scope: plan.scope, resultFingerprint: plan.resultFingerprint, artifacts,
  };
  const next = cloneFinanceJson(checkpoint);
  next.publications = [...next.publications, publication];
  return next;
}
