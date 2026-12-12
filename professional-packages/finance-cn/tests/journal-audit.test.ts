import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';
import type { FinanceEngineInput, FinanceEngineSourceInput } from '../src/engine-types';
import { auditJournalEntries } from '../src/journalAudit/audit';
import { JOURNAL_AUDIT_BOUNDARY, JOURNAL_RULES } from '../src/journalAudit/rules';
import { journalAuditMarkdown, journalAuditWorkbook, prepareJournalAuditDelivery } from '../src/journalAudit/delivery';
import { normalizeAccountName, resolveJournalRole } from '../src/journalAudit/roles';
import { validateJournalAuditRequest } from '../src/journalAudit/normalize';
import type { FinanceJournalAuditCheckpoint, FinanceJournalAuditResult, JournalAuditOptions, JournalCorrection } from '../src/journalAudit/types';
import type { FinancePeriod } from '../src/types';
import { validateRolePackData } from '../../../src/features/rolePacks/evaluator';
import { financeRunInput } from './fixtures';
import { FINANCE_CN_ROLE_PACK } from '../role-pack-source';
import { auditSource, balancedOpenings, chart, line, openings, vouchers, JOURNAL_MAPPING, STANDARD_CHART } from './journal-audit-fixtures';

const NOVEMBER = { id: '2026-11', start: '2026-11-01', end: '2026-11-30' };
const schema = (id: string) => FINANCE_CN_ROLE_PACK.schemas[id]!;

function audit(sources: FinanceEngineSourceInput[], period: FinancePeriod | null = NOVEMBER, options?: Required<JournalAuditOptions>): FinanceJournalAuditResult {
  return auditJournalEntries({ requestId: 'journal-audit-1', sources, period, options: options ?? { informational: true } }).result;
}
const ruleIds = (result: FinanceJournalAuditResult): string[] => result.findings.map((finding) => finding.ruleId);
const finding = (result: FinanceJournalAuditResult, ruleId: string) => {
  const match = result.findings.find((item) => item.ruleId === ruleId);
  if (!match) throw new Error(`Missing finding ${ruleId} in ${ruleIds(result).join(', ')}`);
  return match;
};
const correction = (result: FinanceJournalAuditResult, kind: JournalCorrection['kind']) => {
  const match = result.corrections.find((item) => item.kind === kind);
  if (!match) throw new Error(`Missing correction ${kind}`);
  return match;
};
const status = (result: FinanceJournalAuditResult, ruleId: string) => result.ruleStatuses.find((item) => item.ruleId === ruleId)!;
const outputOf = (value: unknown) => (value as { output: Record<string, unknown>; checkpoint?: unknown; warnings?: string[] }).output;
// The engine accepts a finance-journal-audit checkpoint at runtime; the shared
// FinanceEngineCheckpoint type only describes the month-end lineage.
type AuditEngineCheckpoint = Parameters<typeof runFinanceEngine>[1] & FinanceJournalAuditCheckpoint;
const checkpointOf = (value: unknown) => (value as { checkpoint: FinanceJournalAuditCheckpoint }).checkpoint as unknown as AuditEngineCheckpoint;

describe('finance-cn 会计分录差错检查规则', () => {
  it('published rule catalog is unique and every rule is reachable from the result', () => {
    expect(JOURNAL_RULES).toHaveLength(37);
    expect(new Set(JOURNAL_RULES.map((rule) => rule.id)).size).toBe(JOURNAL_RULES.length);
    for (const rule of JOURNAL_RULES) {
      expect(rule.title.length).toBeGreaterThan(2);
      expect(rule.basis.length).toBeGreaterThan(10);
      expect(rule.suggestion.length).toBeGreaterThan(4);
    }
    const result = audit([vouchers([line('记-1', '1', '2026-11-02', '6601', '管理费用', '10.00', '', ''), line('记-1', '2', '2026-11-02', '1001', '库存现金', '', '10.00', '')])]);
    expect(result.rules.map((rule) => rule.id)).toEqual(JOURNAL_RULES.map((rule) => rule.id));
    expect(result.ruleStatuses.map((item) => item.ruleId)).toEqual(JOURNAL_RULES.map((rule) => rule.id));
    expect(result.generatorVersion).toBe('finance-cn-1.12.0');
    expect(result).toMatchObject({ externalPosting: false, ledgerWriteback: false, externalSubmission: false });
    expect(result.boundaries[0]).toBe(JOURNAL_AUDIT_BOUNDARY);
    expect(validateRolePackData(schema('finance-journal-audit-result'), result)).toEqual([]);
  });

  it('balanced vouchers with a chart and opening balances raise no error and disclose what was not run', () => {
    const result = audit([
      vouchers([
        line('记-1', '1', '2026-11-02', '1002', '银行存款', '5000.00', '', '收到投资款'),
        line('记-1', '2', '2026-11-02', '4001', '实收资本', '', '5000.00', '收到投资款'),
        line('记-2', '1', '2026-11-05', '1403', '原材料', '1000.00', '', '采购'),
        line('记-2', '2', '2026-11-05', '2202', '应付账款', '', '1000.00', '采购'),
      ]),
      chart(), balancedOpenings(),
    ]);
    expect(result.summary).toMatchObject({
      voucherCount: 2, lineCount: 4, invalidRowCount: 0, chartProvided: true, openingProvided: true, periodProvided: true,
      totalDebit: '6000.00', totalCredit: '6000.00', totalDifference: '0.00', balanced: true, unbalancedVoucherCount: 0,
      errorCount: 0, warningCount: 0, infoCount: 1, pass: true,
    });
    expect(ruleIds(result)).toEqual(['INPUT-VAT-MISSING']);
    expect(result.period).toEqual(NOVEMBER);
    expect(result.periodSource).toBe('provided');
    expect(status(result, 'COUNTERPARTY-RECLASSIFICATION')).toMatchObject({ status: 'skipped' });
    expect(status(result, 'BALANCE-NEGATIVE-CASH')).toMatchObject({ status: 'run', reason: '' });
    expect(result.sources.map((source) => [source.id, source.kind, source.recordCount])).toEqual([
      ['vouchers', 'vouchers', 4], ['chart', 'accounts', 20], ['opening', 'opening-balances', 3],
    ]);
    expect(result.balances.find((row) => row.accountCode === '1002')).toMatchObject({
      openingDebit: '3500.00', openingCredit: '0.00', periodDebit: '5000.00', periodCredit: '0.00', closingDebit: '8500.00', abnormal: false,
    });
    expect(validateRolePackData(schema('finance-journal-audit-result'), result)).toEqual([]);
  });

  it('diagnoses an unbalanced voucher with exact-line, 除2法 and 除9法 clues', () => {
    const exact = audit([vouchers([
      line('记-1', '1', '2026-11-02', '1001', '库存现金', '500.00', '', ''),
      line('记-1', '2', '2026-11-02', '1122', '应收账款', '', '300.00', ''),
      line('记-1', '3', '2026-11-02', '6001', '主营业务收入', '', '100.00', ''),
    ])]);
    expect(exact.summary).toMatchObject({ totalDebit: '500.00', totalCredit: '400.00', totalDifference: '100.00', unbalancedVoucherCount: 1, errorCount: 2, pass: false });
    expect(ruleIds(exact)).toEqual(['TRIAL-BALANCE-BROKEN', 'VOUCHER-UNBALANCED', 'OUTPUT-VAT-MISSING']);
    expect(finding(exact, 'VOUCHER-UNBALANCED')).toMatchObject({
      severity: 'error', severityLabel: '差错', subject: '凭证 记-1 · 第 1、2、3 行', amount: '100.00', date: '2026-11-02',
      diagnostics: [{ method: 'exact-line', lineIds: ['3'] }],
    });
    expect(finding(exact, 'VOUCHER-UNBALANCED').diagnostics[0]!.message).toContain('差额 100.00 恰等于第 3 行的金额');
    const refs = finding(exact, 'VOUCHER-UNBALANCED').sourceRefs.map((ref) => ref.address);
    expect(refs).toHaveLength(15);
    expect(refs.filter((address) => address.endsWith('2'))).toEqual(['凭证!A2', '凭证!C2', '凭证!D2', '凭证!G2', '凭证!H2']);
    expect(exact.corrections).toEqual([]);

    // 银行存款 60.00 应记贷方却记在借方：差额 = 2 × 60.00。
    const flipped = audit([vouchers([
      line('记-1', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
      line('记-1', '2', '2026-11-02', '1001', '库存现金', '', '40.00', ''),
      line('记-1', '3', '2026-11-02', '1002', '银行存款', '60.00', '', ''),
    ])]);
    expect(finding(flipped, 'VOUCHER-UNBALANCED').diagnostics).toEqual([
      { method: 'divide-2', lineIds: ['3'], message: expect.stringContaining('等于第 3 行金额的 2 倍（除2法）') },
    ]);
    expect(correction(flipped, 'side-flip')).toMatchObject({
      findingId: finding(flipped, 'VOUCHER-UNBALANCED').id,
      note: expect.stringContaining('将 60.00 由借方调整到贷方（净额调整 120.00）'),
      lines: [{ accountCode: '1002', accountName: '银行存款', debit: '0.00', credit: '120.00' }],
      text: '贷 1002 银行存款 120.00',
    });

    // 1000.00 误录为 100.00：差额 900.00 可被 9 整除。
    const shifted = audit([vouchers([
      line('记-1', '1', '2026-11-02', '1403', '原材料', '100.00', '', ''),
      line('记-1', '2', '2026-11-02', '222101', '应交增值税（进项税额）', '130.00', '', ''),
      line('记-1', '3', '2026-11-02', '1002', '银行存款', '', '1130.00', ''),
    ])]);
    expect(finding(shifted, 'VOUCHER-UNBALANCED')).toMatchObject({ amount: '900.00' });
    expect(finding(shifted, 'VOUCHER-UNBALANCED').diagnostics.map((item) => item.method)).toEqual(['divide-9-shift']);
    expect(finding(shifted, 'VOUCHER-UNBALANCED').diagnostics[0]!.message).toContain('商 100.00');
    expect(finding(shifted, 'VOUCHER-UNBALANCED').diagnostics[0]!.lineIds).toEqual(['1']);

    // 540.00 误录为 450.00：相邻两位颠倒。
    const transposed = audit([vouchers([
      line('记-1', '1', '2026-11-02', '1403', '原材料', '450.00', '', ''),
      line('记-1', '2', '2026-11-02', '1002', '银行存款', '', '540.00', ''),
    ])]);
    expect(finding(transposed, 'VOUCHER-UNBALANCED').diagnostics.map((item) => item.method)).toEqual(['divide-9-transpose']);
    expect(finding(transposed, 'VOUCHER-UNBALANCED').diagnostics[0]!.lineIds).toEqual(['1', '2']);

    // 未命中典型差错时不编造线索。
    const manual = audit([vouchers([
      line('记-1', '1', '2026-11-02', '6601', '管理费用', '77.77', '', ''),
      line('记-1', '2', '2026-11-02', '1001', '库存现金', '', '70.00', ''),
    ])]);
    expect(finding(manual, 'VOUCHER-UNBALANCED').diagnostics).toEqual([{ method: 'manual', lineIds: [], message: '未命中除2法/除9法典型差错，请对照原始凭证逐行核对' }]);
    expect(manual.corrections).toEqual([]);
  });

  it('flags a voucher with a whole side missing and never invents the counterpart', () => {
    const result = audit([vouchers([
      line('记-1', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
      line('记-1', '2', '2026-11-02', '6602', '销售费用', '50.00', '', ''),
    ])]);
    expect(finding(result, 'VOUCHER-ONE-SIDED')).toMatchObject({
      severity: 'error', amount: '150.00', subject: '凭证 记-1 · 第 1、2 行', message: '凭证 记-1 只有借方（合计 150.00），贷方整侧漏记',
    });
    expect(result.corrections).toEqual([]);
    expect(result.summary.pass).toBe(false);
  });

  it('detects duplicate vouchers, duplicate entries and repeated lines and suggests full reversals', () => {
    const result = audit([vouchers([
      line('记-1', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
      line('记-1', '2', '2026-11-02', '1001', '库存现金', '', '100.00', ''),
      line('记-2', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
      line('记-2', '2', '2026-11-02', '1001', '库存现金', '', '100.00', ''),
      line('记-3', '1', '2026-11-03', '6602', '销售费用', '30.00', '', ''),
      line('记-3', '2', '2026-11-03', '6602', '销售费用', '30.00', '', ''),
      line('记-3', '3', '2026-11-03', '1001', '库存现金', '', '60.00', ''),
      line('记-4', '1', '2026-11-03', '6602', '销售费用', '30.00', '', ''),
      line('记-4', '2', '2026-11-03', '1001', '库存现金', '', '30.00', ''),
      line('记-4', '3', '2026-11-03', '6601', '管理费用', '5.00', '', ''),
      line('记-4', '4', '2026-11-03', '1001', '库存现金', '', '5.00', ''),
    ])]);
    expect(result.summary).toMatchObject({ balanced: true, errorCount: 0, warningCount: 2, infoCount: 1 });
    expect(ruleIds(result)).toEqual(['DUPLICATE-ENTRY', 'DUPLICATE-VOUCHER', 'REPEATED-LINE-IN-VOUCHER']);
    expect(finding(result, 'DUPLICATE-VOUCHER')).toMatchObject({ severity: 'warning', severityLabel: '疑似', voucherIds: ['记-1', '记-2'], amount: '100.00', date: '2026-11-02' });
    expect(finding(result, 'DUPLICATE-ENTRY')).toMatchObject({ voucherIds: ['记-3', '记-4'], lineIds: ['1', '2'], accountCodes: ['6602'], amount: '30.00' });
    expect(finding(result, 'DUPLICATE-ENTRY').message).toContain('凭证 记-3 第 1 行、凭证 记-3 第 2 行、凭证 记-4 第 1 行');
    expect(finding(result, 'REPEATED-LINE-IN-VOUCHER')).toMatchObject({ voucherIds: ['记-3'], lineIds: ['1', '2'], amount: '60.00' });

    const reversal = correction(result, 'reversal');
    expect(reversal.findingId).toBe(finding(result, 'DUPLICATE-VOUCHER').id);
    expect(reversal.note).toContain('全额冲销重复凭证 记-2');
    expect(reversal.text).toBe('借 1001 库存现金 100.00；贷 6601 管理费用 100.00');
    const reversedDebit = reversal.lines.reduce((sum, item) => sum + Number(item.debit), 0);
    const reversedCredit = reversal.lines.reduce((sum, item) => sum + Number(item.credit), 0);
    expect(reversedDebit).toBe(reversedCredit);
    // 只有整笔重复的凭证给出冲销建议；重复行和同凭证重复行需人工核实。
    expect(result.corrections).toHaveLength(1);
  });

  it('checks accounts against the chart and skips account rules when no chart is supplied', () => {
    const lines = [
      line('记-1', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
      line('记-1', '2', '2026-11-02', '9999', '其他科目', '', '60.00', ''),
      line('记-1', '3', '2026-11-02', '222101', '应交增值税', '', '40.00', ''),
      line('记-2', '1', '2026-11-03', '6001', '主营业务成本', '10.00', '', ''),
      line('记-2', '2', '2026-11-03', '1001', '库存现金', '', '10.00', ''),
    ];
    const result = audit([vouchers(lines), chart([...STANDARD_CHART, ['1002', '银行存款（基本户）', 'asset', 'debit']])]);
    expect(ruleIds(result)).toEqual(['ACCOUNT-UNKNOWN', 'ACCOUNT-NAME-MISMATCH', 'ACCOUNT-NON-LEAF', 'CHART-DUPLICATE-CODE']);
    expect(finding(result, 'ACCOUNT-UNKNOWN')).toMatchObject({ severity: 'error', accountCodes: ['9999'], amount: '60.00', subject: '凭证 记-1 · 第 2 行 · 科目 9999' });
    expect(finding(result, 'ACCOUNT-NON-LEAF')).toMatchObject({ severity: 'warning', accountCodes: ['222101'], subject: '凭证 记-1 · 第 3 行 · 科目 222101' });
    expect(finding(result, 'ACCOUNT-NAME-MISMATCH')).toMatchObject({ severity: 'warning', accountCodes: ['6001'], amount: '10.00' });
    expect(finding(result, 'ACCOUNT-NAME-MISMATCH').message).toContain('“主营业务成本”与科目表 6001 “主营业务收入”不一致');
    expect(finding(result, 'CHART-DUPLICATE-CODE').subject).toContain('科目表');
    expect(result.summary.errorCount).toBe(1);

    const withoutChart = audit([vouchers(lines)]);
    expect(ruleIds(withoutChart)).toEqual([]);
    for (const ruleId of ['ACCOUNT-UNKNOWN', 'ACCOUNT-NON-LEAF', 'ACCOUNT-NAME-MISMATCH']) {
      expect(status(withoutChart, ruleId)).toEqual({ ruleId, status: 'skipped', reason: '未提供科目表，科目类规则未执行' });
    }
    expect(withoutChart.summary.chartProvided).toBe(false);
  });

  it('runs balance-direction rules only when opening balances are supplied', () => {
    const lines = [
      line('记-1', '1', '2026-11-02', '6601', '管理费用', '600.00', '', ''),
      line('记-1', '2', '2026-11-02', '1001', '库存现金', '', '600.00', ''),
      line('记-2', '1', '2026-11-20', '1001', '库存现金', '800.00', '', ''),
      line('记-2', '2', '2026-11-20', '6001', '主营业务收入', '', '800.00', ''),
      line('记-3', '1', '2026-11-21', '2202', '应付账款', '200.00', '', ''),
      line('记-3', '2', '2026-11-21', '1002', '银行存款', '', '200.00', ''),
    ];
    const withoutOpenings = audit([vouchers(lines), chart()]);
    for (const ruleId of ['OPENING-UNBALANCED', 'BALANCE-NEGATIVE-CASH', 'BALANCE-NEGATIVE-BANK', 'BALANCE-RUNNING-NEGATIVE', 'BALANCE-DIRECTION-ABNORMAL', 'COUNTERPARTY-RECLASSIFICATION']) {
      expect(status(withoutOpenings, ruleId)).toEqual({ ruleId, status: 'skipped', reason: '未提供期初余额，余额方向类规则未执行' });
    }
    expect(withoutOpenings.balances.find((row) => row.accountCode === '1001')).toMatchObject({ openingProvided: false, periodDebit: '800.00', periodCredit: '600.00', closingDebit: '200.00', runningAbnormalDate: null });

    const result = audit([vouchers(lines), chart(), balancedOpenings()]);
    expect(finding(result, 'BALANCE-RUNNING-NEGATIVE')).toMatchObject({
      severity: 'warning', accountCodes: ['1001'], amount: '100.00', date: '2026-11-02',
      message: '1001 库存现金 在 2026-11-02 出现贷方余额 100.00（期末借方 700.00）',
    });
    expect(finding(result, 'BALANCE-DIRECTION-ABNORMAL')).toMatchObject({ severity: 'info', accountCodes: ['2202'], amount: '200.00' });
    expect(result.balances.find((row) => row.accountCode === '2202')).toMatchObject({ openingDebit: '0.00', openingCredit: '0.00', closingDebit: '200.00', abnormal: true });

    const overdrawn = audit([
      vouchers([...lines, line('记-4', '1', '2026-11-22', '6601', '管理费用', '2000.00', '', ''), line('记-4', '2', '2026-11-22', '1001', '库存现金', '', '2000.00', '')]),
      chart(), balancedOpenings({ '1002': ['100.00', '0.00'], '1403': ['3400.00', '0.00'] }),
    ]);
    expect(finding(overdrawn, 'BALANCE-NEGATIVE-CASH')).toMatchObject({ severity: 'error', amount: '1300.00', message: '1001 库存现金 期末出现贷方余额 1300.00：库存现金不得透支' });
    expect(finding(overdrawn, 'BALANCE-NEGATIVE-BANK')).toMatchObject({ severity: 'warning', accountCodes: ['1002'], amount: '100.00' });

    const brokenOpening = audit([vouchers(lines), chart(), openings([['1001', '500.00', '0.00', ''], ['4001', '0.00', '4000.00', '']])]);
    expect(finding(brokenOpening, 'OPENING-UNBALANCED')).toMatchObject({ severity: 'error', subject: '期初余额表', amount: '3500.00' });
  });

  it('finds incomplete profit closing and misuse of 本年利润, and proposes the closing entry', () => {
    const result = audit([
      vouchers([
        line('记-1', '1', '2026-11-02', '1122', '应收账款', '1130.00', '', '销售'),
        line('记-1', '2', '2026-11-02', '6001', '主营业务收入', '', '1000.00', '销售'),
        line('记-1', '3', '2026-11-02', '22210105', '销项税额', '', '130.00', '销售'),
        line('记-2', '1', '2026-11-02', '6601', '管理费用', '200.00', '', '费用'),
        line('记-2', '2', '2026-11-02', '1001', '库存现金', '', '200.00', '费用'),
        line('记-3', '1', '2026-11-30', '6001', '主营业务收入', '1000.00', '', '结转'),
        line('记-3', '2', '2026-11-30', '4103', '本年利润', '', '1000.00', '结转'),
        line('记-4', '1', '2026-11-30', '4103', '本年利润', '50.00', '', '误用'),
        line('记-4', '2', '2026-11-30', '1001', '库存现金', '', '50.00', '误用'),
      ]),
      chart(), balancedOpenings(),
    ]);
    expect(ruleIds(result)).toEqual(['CURRENT-YEAR-PROFIT-MISUSE', 'PL-CLOSING-INCOMPLETE']);
    expect(finding(result, 'CURRENT-YEAR-PROFIT-MISUSE')).toMatchObject({ severity: 'error', voucherIds: ['记-4'], lineIds: ['2'], accountCodes: ['1001'], amount: '50.00' });
    const closing = correction(result, 'pl-close');
    expect(closing).toMatchObject({
      findingId: finding(result, 'PL-CLOSING-INCOMPLETE').id,
      lines: [
        { accountCode: '4103', accountName: '本年利润', debit: '200.00', credit: '0.00' },
        { accountCode: '6601', accountName: '管理费用', debit: '0.00', credit: '200.00' },
      ],
      text: '借 4103 本年利润 200.00；贷 6601 管理费用 200.00',
    });

    const noClosing = audit([vouchers([line('记-1', '1', '2026-11-02', '6001', '主营业务收入', '', '100.00', ''), line('记-1', '2', '2026-11-02', '1122', '应收账款', '100.00', '', '')])]);
    expect(status(noClosing, 'PL-CLOSING-INCOMPLETE')).toEqual({ ruleId: 'PL-CLOSING-INCOMPLETE', status: 'skipped', reason: '未发现损益结转分录（可能采用表结法或尚未结转）' });
  });

  it('raises pattern and VAT hints at the level of professional judgement they deserve', () => {
    const result = audit([
      vouchers([
        line('记-1', '1', '2026-11-02', '1122', '应收账款', '1130.00', '', '销售'),
        line('记-1', '2', '2026-11-02', '6001', '主营业务收入', '', '1130.00', '销售'),
        line('记-2', '1', '2026-11-03', '1601', '固定资产', '5000.00', '', '购置'),
        line('记-2', '2', '2026-11-03', '1002', '银行存款', '', '5000.00', '购置'),
        line('记-3', '1', '2026-11-04', '6601', '管理费用', '500.00', '', '折旧'),
        line('记-3', '2', '2026-11-04', '1601', '固定资产', '', '500.00', '折旧'),
        line('记-4', '1', '2026-11-05', '1602', '累计折旧', '900.00', '', '处置'),
        line('记-4', '2', '2026-11-05', '1001', '库存现金', '1100.00', '', '处置'),
        line('记-4', '3', '2026-11-05', '1601', '固定资产', '', '2000.00', '处置'),
        line('记-5', '1', '2026-11-06', '6701', '信用减值损失', '300.00', '', '核销'),
        line('记-5', '2', '2026-11-06', '1122', '应收账款', '', '300.00', '核销'),
        line('记-6', '1', '2026-11-07', '6001', '主营业务收入', '80.00', '', '对冲'),
        line('记-6', '2', '2026-11-07', '6401', '主营业务成本', '', '80.00', '对冲'),
        line('记-7', '1', '2026-11-08', '22210105', '销项税额', '26.00', '', '税费'),
        line('记-7', '2', '2026-11-08', '1001', '库存现金', '', '26.00', '税费'),
        line('记-8', '1', '2026-11-09', '1001', '库存现金', '', '2000.00', '现金'),
        line('记-8', '2', '2026-11-09', '1002', '银行存款', '2000.00', '', '现金'),
      ]),
      chart(),
    ]);
    expect(result.findings.map((item) => [item.ruleId, item.severity])).toEqual([
      ['VAT-SUBACCOUNT-DIRECTION', 'warning'],
      ['BAD-DEBT-DIRECT-WRITEOFF', 'warning'],
      ['DEPRECIATION-CREDIT-ASSET', 'warning'],
      ['DISPOSAL-SKIPS-CLEARING', 'warning'],
      ['INPUT-VAT-MISSING', 'info'],
      ['OUTPUT-VAT-MISSING', 'info'],
      ['REVENUE-COST-OFFSET', 'info'],
      ['CASH-ABOVE-SETTLEMENT-THRESHOLD', 'info'],
    ]);
    expect(result.findings.map((item) => item.voucherIds)).toEqual([['记-7'], ['记-5'], ['记-3'], ['记-4'], ['记-2'], ['记-1'], ['记-6'], ['记-8']]);
    expect(result.summary).toMatchObject({ errorCount: 0, warningCount: 4, infoCount: 4, pass: true });

    // 进项税额转出贷记应交增值税是正确用法；按“应交税费”名称加编码解析为 tax 且明细为进项税额转出。
    const correct = audit([vouchers([
      line('记-1', '1', '2026-11-08', '1403', '原材料', '20.00', '', ''),
      line('记-1', '2', '2026-11-08', '2221', '应交税费（应交增值税（进项税额转出））', '', '20.00', ''),
      line('记-2', '1', '2026-11-09', '2221', '应交税费（应交增值税（进项税额））', '13.00', '', ''),
      line('记-2', '2', '2026-11-09', '1002', '银行存款', '', '13.00', ''),
    ]), chart()]);
    // 2221 直接使用一级科目，所以科目类规则报非末级入账；但增值税方向没有报错。
    expect(ruleIds(correct)).toEqual(['ACCOUNT-NON-LEAF']);
    expect(correct.findings.find((item) => item.ruleId === 'ACCOUNT-NON-LEAF')!.voucherIds).toEqual(['记-1', '记-2']);
    expect(correct.roleResolution.find((item) => item.accountCode === '2221')).toMatchObject({ role: 'tax', roleBasis: 'name+code' });
    expect(resolveJournalRole('222101', '应交税费（应交增值税（进项税额转出））').vatDetail).toBe('input-transfer');
    expect(resolveJournalRole('22210105', '销项税额')).toMatchObject({ role: 'tax', roleBasis: 'code', vatDetail: 'output' });
    expect(resolveJournalRole('9999', '管理费用——办公费')).toMatchObject({ role: 'expense', roleBasis: 'name' });
    expect(resolveJournalRole('9999', '待处理科目')).toMatchObject({ role: 'unresolved', roleBasis: 'none', category: null });
    expect(['6001 主营业务收入', '1001-库存现金', '6001主营业务收入', '库存现金（人民币）'].map(normalizeAccountName))
      .toEqual(['主营业务收入', '库存现金', '主营业务收入', '库存现金']);
  });

  it('reads amount+direction layouts with numeric cells and discloses every relaxation', () => {
    const source = auditSource({
      id: 'vouchers', kind: 'vouchers', columns: ['A', 'B', 'C', 'D', 'E', 'F'],
      mapping: { voucherId: 'A', date: 'B', accountCode: 'C', accountName: 'D', amount: 'E', direction: 'F' },
      rows: [
        ['凭证号', '日期', '科目', '名称', '金额', '方向'],
        ['记-1', '2026-11-02', '1002', '银行存款', 1000, '借'],
        ['记-1', '2026-11-02', '6001', '主营业务收入', 1000, '贷'],
        ['记-1', '2026-11-02', '1001', '库存现金', '50.00', '贷'],
        ['记-1', '2026-11-02', '1001', '库存现金', '25.00', '借'],
        ['记-1', '2026-11-02', '6601', '管理费用', 100.30000000000001, '借'],
        ['记-1', '2026-11-02', '1001', '库存现金', '', ''],
        ['记-2', '2026-11-03', '1001', '库存现金', -50, '借'],
        ['记-2', '2026-11-03', '6601', '管理费用', -50, '贷'],
        ['记-3', '2026-11-04', '1001', '库存现金', 'abc', '借'],
        ['记-3', '2026-11-04', '6601', '管理费用', 10.005, '借'],
        ['记-3', '2026-11-04', '6601', '管理费用', 5, '贷'],
      ],
    });
    source.table!.rows[2]![4]!.formula = 'SUM(E2)';
    source.table!.rows[5]![1]!.formula = 'TODAY()';
    const result = audit([source]);
    expect(result.summary).toMatchObject({
      voucherCount: 3, lineCount: 11, invalidRowCount: 2, totalDebit: '1075.30', totalCredit: '1005.00', totalDifference: '70.30',
      unbalancedVoucherCount: 2, errorCount: 5, warningCount: 2, infoCount: 4,
    });
    expect(ruleIds(result)).toEqual([
      'TRIAL-BALANCE-BROKEN', 'VOUCHER-ONE-SIDED', 'VOUCHER-UNBALANCED', 'JRN-ROW-INVALID', 'JRN-ROW-INVALID',
      'JRN-AMOUNT-PRECISION', 'JRN-LINE-ZERO', 'JRN-NEGATIVE-AMOUNT', 'JRN-NEGATIVE-AMOUNT', 'JRN-FORMULA-CELL', 'OUTPUT-VAT-MISSING',
    ]);
    expect(finding(result, 'JRN-AMOUNT-PRECISION')).toMatchObject({ severity: 'warning', lineIds: ['5'], amount: '100.30', details: [{ label: '原值', value: '100.30000000000001' }, { label: '采用值', value: '100.30' }] });
    expect(finding(result, 'JRN-LINE-ZERO')).toMatchObject({ severity: 'warning', lineIds: ['6'] });
    expect(finding(result, 'JRN-NEGATIVE-AMOUNT')).toMatchObject({ severity: 'info', lineIds: ['1'], voucherIds: ['记-2'] });
    expect(result.findings.some((item) => item.ruleId === 'JRN-FORMULA-CELL' && item.subject === '全部来源表' && item.message.includes('2 个金额或日期单元格为公式'))).toBe(true);
    expect(finding(result, 'JRN-ROW-INVALID').message).toBe('vouchers 第 10 行：金额“abc”无法识别');
    expect(result.findings.filter((item) => item.ruleId === 'JRN-ROW-INVALID').map((item) => item.message)).toEqual([
      'vouchers 第 10 行：金额“abc”无法识别',
      'vouchers 第 11 行：数值金额 10.005 的小数位超过两位',
    ]);
    expect(result.balances.find((row) => row.accountCode === '1001')).toMatchObject({ periodDebit: '-25.00', periodCredit: '50.00', closingDebit: '0.00', closingCredit: '75.00', lineCount: 4 });
    expect(validateRolePackData(schema('finance-journal-audit-result'), result)).toEqual([]);

    // 借贷两列布局中一行两侧都有金额：按净额计入并明确报错，不静默丢弃任一侧。
    const bothSides = audit([vouchers([
      line('记-1', '1', '2026-11-02', '1001', '库存现金', '50.00', '25.00', ''),
      line('记-1', '2', '2026-11-02', '6601', '管理费用', '25.00', '', ''),
    ])]);
    expect(finding(bothSides, 'JRN-LINE-BOTH-SIDES')).toMatchObject({
      severity: 'error', lineIds: ['1'], accountCodes: ['1001'], amount: '25.00',
      message: '凭证 记-1 第 1 行借贷双方同时有金额（借方 50.00、贷方 25.00），净额 25.00 在借方',
    });
    expect(bothSides.summary).toMatchObject({ totalDebit: '75.00', totalCredit: '25.00', unbalancedVoucherCount: 1 });
  });

  it('applies period, voucher-form and sequence rules without calling unreadable rows out of period', () => {
    const result = audit([vouchers([
      line('记-1', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
      line('记-1', '2', '2026-11-03', '1001', '库存现金', '', '100.00', ''),
      line('记-2', '1', '2026-11-04', '6601', '管理费用', '100.00', '', ''),
      line('记-2', '2', '2026-11-04', '1001', '库存现金', '', '100.00', ''),
      line('记-2', '1', '2026-11-04', '6602', '销售费用', '20.00', '', ''),
      line('记-2', '3', '2026-11-04', '1001', '库存现金', '', '20.00', ''),
      line('记-10', '1', '2026-11-20', '6601', '管理费用', '10.00', '', ''),
      line('记-10', '2', '2026-11-20', '1001', '库存现金', '', '10.00', ''),
      line('记-11', '1', '2026-11-15', '6601', '管理费用', '10.00', '', ''),
      line('记-11', '2', '2026-11-15', '1001', '库存现金', '', '10.00', ''),
      line('记-12', '1', '2026-12-15', '6601', '管理费用', '10.00', '', ''),
      line('记-12', '2', '2026-12-15', '1001', '库存现金', '', '10.00', ''),
      line('记-13', '1', '2026-11-25', '6601', '管理费用', 'abc', '', ''),
      line('记-13', '2', '2026-11-25', '1001', '库存现金', '', '7.00', ''),
    ])]);
    expect(result.findings.map((item) => [item.ruleId, item.voucherIds, item.lineIds])).toEqual([
      ['TRIAL-BALANCE-BROKEN', ['记-13'], []],
      ['VOUCHER-ONE-SIDED', ['记-13'], ['2']],
      ['JRN-LINE-DUPLICATE', ['记-2'], ['1']],
      ['JRN-ROW-INVALID', [], []],
      ['VOUCHER-DATE-CONFLICT', ['记-1'], ['1', '2']],
      ['VOUCHER-DATE-OUT-OF-PERIOD', ['记-12'], ['1', '2']],
      ['VOUCHER-SEQUENCE-DATE', ['记-11', '记-10'], []],
      ['VOUCHER-SEQUENCE-DATE', ['记-13', '记-12'], []],
    ]);
    expect(finding(result, 'JRN-LINE-DUPLICATE').message).toBe('凭证 记-2 的行号 1 出现 2 次（来源第 4、6 行）');
    expect(result.findings.filter((item) => item.ruleId === 'JRN-ROW-INVALID').map((item) => item.message))
      .toEqual(['vouchers 第 14 行：借方金额“abc”无法识别']);
    // A row whose amount cannot be parsed is disclosed as unreadable, never as "out of period".
    expect(result.findings.filter((item) => item.ruleId === 'VOUCHER-DATE-OUT-OF-PERIOD').map((item) => item.voucherIds)).toEqual([['记-12']]);
    expect(finding(result, 'VOUCHER-SEQUENCE-DATE').message).toBe('凭证 记-11（2026-11-15）编号晚于 记-10（2026-11-20）但日期更早');

    const derived = auditJournalEntries({ requestId: 'journal-audit-1', sources: [vouchers([line('记-1', '1', '2026-11-02', '6601', '管理费用', '10.00', '', ''), line('记-1', '2', '2026-11-05', '1001', '库存现金', '', '10.00', '')])], period: null, options: { informational: true } }).result;
    expect(derived.period).toEqual({ id: 'auto', start: '2026-11-02', end: '2026-11-05' });
    expect(derived.periodSource).toBe('derived');
  });

  it('flags balances that only look normal at period end and counterparties needing reclassification', () => {
    const journal = auditSource({
      id: 'vouchers', kind: 'vouchers', columns: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'],
      mapping: { voucherId: 'A', lineId: 'B', date: 'C', accountCode: 'D', accountName: 'E', summary: 'F', debit: 'G', credit: 'H', counterparty: 'I' },
      rows: [
        ['凭证号', '行号', '日期', '科目编码', '科目名称', '摘要', '借方', '贷方', '往来单位'],
        ['记-1', '1', '2026-11-02', '1122', '应收账款', '', '200.00', '', '客户甲'],
        ['记-1', '2', '2026-11-02', '6001', '主营业务收入', '', '', '200.00', ''],
        ['记-2', '1', '2026-11-03', '2202', '应付账款', '', '80.00', '', '供应商乙'],
        ['记-2', '2', '2026-11-03', '1002', '银行存款', '', '', '80.00', ''],
      ],
    });
    const result = audit([
      journal, chart(), openings([['1122', '0.00', '150.00', '客户甲'], ['4001', '0.00', '3850.00', ''], ['1002', '4000.00', '0.00', '']]),
    ]);
    expect(finding(result, 'COUNTERPARTY-RECLASSIFICATION')).toMatchObject({ severity: 'info', accountCodes: ['2202'], amount: '80.00' });
    expect(finding(result, 'COUNTERPARTY-RECLASSIFICATION').message).toContain('2202 应付账款—供应商乙 期末余额在借方（80.00），实为预付款项');
    expect(result.findings.filter((item) => item.ruleId === 'COUNTERPARTY-RECLASSIFICATION')).toHaveLength(1);
    expect(result.balances.find((row) => row.accountCode === '1122')).toMatchObject({ closingDebit: '50.00', abnormal: false });

    const noCounterparty = audit([vouchers([
      line('记-1', '1', '2026-11-02', '1122', '应收账款', '200.00', '', ''),
      line('记-1', '2', '2026-11-02', '6001', '主营业务收入', '', '200.00', ''),
    ]), chart(), balancedOpenings({ '1122': ['0.00', '150.00', ''] })]);
    expect(status(noCounterparty, 'COUNTERPARTY-RECLASSIFICATION')).toMatchObject({ status: 'skipped', reason: '往来科目分录未填写往来单位，未执行重分类提示' });
  });

  it('can hide informational findings and always records why a rule produced nothing', () => {
    const sources = [vouchers([
      line('记-1', '1', '2026-11-02', '1122', '应收账款', '1130.00', '', ''),
      line('记-1', '2', '2026-11-02', '6001', '主营业务收入', '', '1130.00', ''),
    ]), chart()];
    const hidden = audit(sources, NOVEMBER, { informational: false });
    expect(hidden.findings).toEqual([]);
    expect(hidden.options).toEqual({ informational: false });
    expect(status(hidden, 'OUTPUT-VAT-MISSING')).toEqual({ ruleId: 'OUTPUT-VAT-MISSING', status: 'skipped', reason: 'informational=false，未输出提示级发现' });
    expect(status(hidden, 'VOUCHER-UNBALANCED')).toMatchObject({ status: 'run' });
    expect(audit(sources).options).toEqual({ informational: true });
  });

  it('is deterministic and binds the fingerprint to sources, options and the rule catalog', () => {
    const sources = () => [vouchers([
      line('记-1', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
      line('记-1', '2', '2026-11-02', '1001', '库存现金', '', '90.00', ''),
    ])];
    const first = audit(sources());
    const second = audit(sources());
    expect(second).toEqual(first);
    expect(first.resultFingerprint).toMatch(/^[a-f0-9]{64}$/);
    expect(audit(sources()).resultFingerprint).toBe(first.resultFingerprint);
    expect(audit(sources(), NOVEMBER, { informational: false }).resultFingerprint).not.toBe(first.resultFingerprint);
    expect(audit(sources(), null).resultFingerprint).not.toBe(first.resultFingerprint);
    expect(audit([vouchers([
      line('记-1', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
      line('记-1', '2', '2026-11-02', '1001', '库存现金', '', '90.00', ''),
    ], { sha256: 'c'.repeat(64) })]).resultFingerprint).not.toBe(first.resultFingerprint);
    // Finding ids depend only on rule order, so the same voucher keeps the same id across option changes.
    expect(finding(first, 'VOUCHER-UNBALANCED').id).toBe(finding(audit(sources(), NOVEMBER, { informational: false }), 'VOUCHER-UNBALANCED').id);
  });

  it('rejects malformed audit requests before any host source is read', () => {
    const valid = {
      operation: 'run', requestId: 'journal-audit-1', revision: 1,
      journalAudit: { sources: [{ id: 'vouchers', kind: 'vouchers', path: '/host-only/v.xlsx', sheet: '凭证', range: 'A1:H3', hasHeader: true, mapping: { columns: { voucherId: 'A', date: 'C', accountCode: 'D', debit: 'G', credit: 'H' } } }] },
    };
    expect(validateRolePackData(schema('finance-journal-audit-input'), valid)).toEqual([]);
    expect(validateJournalAuditRequest(valid)).toEqual({
      title: '会计分录差错检查',
      sources: [expect.objectContaining({ id: 'vouchers', kind: 'vouchers', path: '/host-only/v.xlsx', mapping: { columns: { voucherId: 'A', date: 'C', accountCode: 'D', debit: 'G', credit: 'H' } } })],
      period: null,
      options: { informational: true },
    });
    const descriptor = valid.journalAudit.sources[0]!;
    const cases: Array<[unknown, string]> = [
      [{ ...valid, journalAudit: undefined }, 'journalAudit.sources 提供 1–3 个来源'],
      [{ ...valid, journalAudit: { sources: [] } }, 'journalAudit.sources 提供 1–3 个来源'],
      [{ ...valid, journalAudit: { sources: [descriptor, { ...descriptor, id: 'accounts', kind: 'accounts' }, { ...descriptor, id: 'opening', kind: 'opening-balances' }, { ...descriptor, id: 'extra', kind: 'vouchers' }] } }, 'journalAudit.sources 提供 1–3 个来源'],
      [{ ...valid, journalAudit: { sources: [{ ...descriptor, kind: 'ledger' }] } }, '只接受 vouchers、accounts 或 opening-balances 来源'],
      [{ ...valid, journalAudit: { sources: [{ id: 'chart', kind: 'accounts', path: '/host-only/c.xlsx', sheet: '科目', range: 'A1:B3', hasHeader: true, mapping: { columns: { accountCode: 'A', accountName: 'B' } } }] } }, '必须提供一个 vouchers 凭证来源'],
      [{ ...valid, journalAudit: { sources: [{ ...descriptor, kind: 'accounts' }] } }, 'accounts 不支持列映射 voucherId'],
      [{ ...valid, journalAudit: { sources: [descriptor, { ...descriptor, id: 'vouchers2', sheet: '凭证二', range: 'A1:H3' }] } }, '每种来源类型只能提供一个'],
      [{ ...valid, journalAudit: { sources: [descriptor, descriptor] } }, '分录检查来源 id 不得重复'],
      [{ ...valid, journalAudit: { sources: [{ ...descriptor, mapping: { columns: { voucherId: 'A', date: 'C', accountCode: 'D', debit: 'G', credit: 'H', amount: 'E' } } }] } }, '凭证金额必须二选一'],
      [{ ...valid, journalAudit: { sources: [{ ...descriptor, mapping: { columns: { voucherId: 'A', accountCode: 'D', debit: 'G', credit: 'H' } } }] } }, '必须映射 date 列'],
      [{ ...valid, journalAudit: { sources: [{ ...descriptor, mapping: { columns: { voucherId: 'A', date: 'A', accountCode: 'D', debit: 'G', credit: 'H' } } }] } }, '不得把多个字段映射到同一列'],
      [{ ...valid, journalAudit: { sources: [{ ...descriptor, mapping: { columns: { voucherId: 'A', date: 'C', accountCode: 'D', debit: 'G', credit: 'H', total: 'F' } } }] } }, '不支持列映射 total'],
      [{ ...valid, journalAudit: { sources: [{ ...descriptor, id: 'bad id' }] } }, '来源 id 须为 1–80 位'],
      [{ ...valid, journalAudit: { sources: [{ ...descriptor, hasHeader: 'yes' }] } }, '必须明确 hasHeader'],
      [{ ...valid, journalAudit: { sources: [{ ...descriptor, range: '' }] } }, '必须明确 sheet 与 range'],
      [{ ...valid, journalAudit: { ...valid.journalAudit, period: { id: '2026-11', start: '2026-11-30', end: '2026-11-01' } } }, 'start <= end'],
      [{ ...valid, journalAudit: { ...valid.journalAudit, period: { id: '2026-11', start: '2026-02-30', end: '2026-11-01' } } }, '严格 ISO 的 start/end 日期'],
      [{ ...valid, journalAudit: { ...valid.journalAudit, options: { informational: 'no' } } }, '只接受布尔值'],
      [{ ...valid, journalAudit: { ...valid.journalAudit, title: '' } }, '分录差错检查名称须为 1–200 字'],
    ];
    for (const [input, message] of cases) expect(() => validateJournalAuditRequest(input as Record<string, unknown>), JSON.stringify(input)).toThrow(message);
    expect(validateJournalAuditRequest({ ...valid, journalAudit: { ...valid.journalAudit, options: { hideInformational: true } } }).options).toEqual({ informational: false });
    expect(() => audit([{ ...vouchers([line('记-1', '1', '2026-11-02', '1001', '库存现金', '10.00', '', '')]), table: undefined } as unknown as FinanceEngineSourceInput])).toThrow('缺少宿主已读取的 TablePreview');
    expect(() => audit([{ ...vouchers([line('记-1', '1', '2026-11-02', '1001', '库存现金', '10.00', '', '')]), kind: 'ledger' } as unknown as FinanceEngineSourceInput]))
      .toThrow('只接受 vouchers、accounts 或 opening-balances 来源');
    expect(validateRolePackData(schema('finance-journal-audit-input'), { ...valid, revision: 2 }).map((issue) => issue.code)).toEqual(['const']);
  });
});

describe('finance-cn 分录差错检查引擎接线与敏感底稿交付', () => {
  const hosted = () => ({
    ...vouchers([
      line('记-1', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
      line('记-1', '2', '2026-11-02', '1001', '库存现金', '', '60.00', ''),
    ]),
  });
  // The host executor injects action: step.id for engine steps; mirror that here.
  const prepare = (overrides: Record<string, unknown> = {}) => runFinanceEngine({
    action: 'prepare-audit-sources',
    operation: 'run', requestId: 'journal-audit-engine-1', revision: 1,
    title: '月结核对标题', sources: hosted(), period: { id: '2026-11', start: '2026-11-01', end: '2026-11-30' }, closePolicy: { untouched: true },
    journalAudit: {
      title: '11 月凭证检查',
      period: { id: '2026-11', start: '2026-11-01', end: '2026-11-30' },
      options: { hideInformational: false },
      sources: [{ id: 'vouchers', kind: 'vouchers', path: '/host-only/vouchers.xlsx', sheet: '凭证', range: 'A1:H3', hasHeader: true, mapping: { columns: JOURNAL_MAPPING } }],
    },
    ...overrides,
  } as unknown as FinanceEngineInput);

  function auditedCheckpoint() {
    const prepared = outputOf(prepare());
    const sources = (prepared.sources as FinanceEngineSourceInput[]).map((source) => ({ ...source, ...hosted() }));
    return runFinanceEngine({ ...(prepared as object), sources, action: 'audit-journal-entries' } as unknown as FinanceEngineInput);
  }

  it('projects only the journalAudit namespace before any host source read', () => {
    const prepared = prepare();
    expect(outputOf(prepared)).toEqual({
      operation: 'run', requestId: 'journal-audit-engine-1', title: '11 月凭证检查', revision: 1,
      sources: [{
        id: 'vouchers', kind: 'vouchers', path: '/host-only/vouchers.xlsx',
        sheet: '凭证', range: 'A1:H3', hasHeader: true, mapping: { columns: JOURNAL_MAPPING },
      }],
      period: { id: '2026-11', start: '2026-11-01', end: '2026-11-30' },
      options: { informational: true },
    });
    expect(prepared).not.toHaveProperty('checkpoint');
    expect(outputOf(prepare({ journalAudit: { sources: [{ id: 'v', kind: 'vouchers', sheet: '凭证', range: 'A1:H3', hasHeader: true, mapping: { columns: JOURNAL_MAPPING } }] } }))).not.toHaveProperty('period');
    expect(() => prepare({ operation: 'revise' })).toThrow('分录差错检查只接受无 checkpoint 的 revision=1 独立运行');
    expect(() => prepare({ revision: 2 })).toThrow('分录差错检查只接受无 checkpoint 的 revision=1 独立运行');
    expect(() => prepare({ journalAudit: undefined })).toThrow('journalAudit.sources 提供 1–3 个来源');
  });

  it('runs the audit as an independent checkpoint that can never parent month-end work', () => {
    const audited = auditedCheckpoint();
    const result = (outputOf(audited) as { audit: FinanceJournalAuditResult }).audit;
    expect(ruleIds(result)).toEqual(['TRIAL-BALANCE-BROKEN', 'VOUCHER-UNBALANCED']);
    expect(result.requestId).toBe('journal-audit-engine-1');
    expect(result.title).toBe('11 月凭证检查');
    expect(audited.warnings).toEqual([JOURNAL_AUDIT_BOUNDARY]);
    expect(audited).not.toHaveProperty('output.result');
    const checkpoint = checkpointOf(audited);
    expect(checkpoint).toMatchObject({ kind: 'finance-journal-audit', schemaVersion: 1, requestId: 'journal-audit-engine-1', resultFingerprint: result.resultFingerprint, deliveryPreparations: [], publications: [] });
    expect(checkpoint.result).toEqual(result);
    expect(validateRolePackData(schema('finance-journal-audit-result'), result)).toEqual([]);

    for (const [input, message] of [
      [{ operation: 'revise', action: 'revise-checkpoint', requestId: 'next', revision: 2 }, '不能作为对账复核、修订或结账交付的父任务'],
      [{ operation: 'review', action: 'record-review', requestId: 'journal-audit-engine-1', revision: 1, decisions: [] }, '不能作为对账复核、修订或结账交付的父任务'],
      [{ operation: 'deliver', action: 'prepare-delivery', requestId: 'journal-audit-engine-1', revision: 1, delivery: { generationId: 'g', mode: 'draft' } }, '不能作为对账复核、修订或结账交付的父任务'],
      [{ action: 'run-financial-workbench', operation: 'run', requestId: 'w', revision: 1, workbench: {} }, '不能作为对账复核、修订或结账交付的父任务'],
    ] as const) {
      expect(() => runFinanceEngine(input as unknown as FinanceEngineInput, checkpoint), JSON.stringify(input)).toThrow(message);
    }
    expect(() => runFinanceEngine({ ...(outputOf(prepare()) as object), sources: hosted(), action: 'audit-journal-entries' } as unknown as FinanceEngineInput, checkpoint)).toThrow('分录差错检查是独立任务');
    // The reverse direction is also closed: a month-end checkpoint never parents an audit run.
    expect(() => runFinanceEngine({ ...(outputOf(prepare()) as object), sources: hosted(), action: 'audit-journal-entries' } as unknown as FinanceEngineInput, runFinanceEngine(financeRunInput()).checkpoint))
      .toThrow('分录差错检查只接受无 checkpoint 的 revision=1 独立运行');
  });

  it('rejects a month-end checkpoint as the parent of an audit workpaper delivery', () => {
    const monthEnd = runFinanceEngine(financeRunInput());
    expect(monthEnd.output.result.reconciliation).toBeDefined();
    expect(() => runFinanceEngine({
      action: 'prepare-audit-delivery', operation: 'deliver',
      delivery: { generationId: 'audit-draft-1', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
    } as unknown as FinanceEngineInput, monthEnd.checkpoint)).toThrow('分录差错底稿交付需要当前分录差错检查的检查点');
  });

  it('prepares only a double-authorized sensitive-detail draft and never merges with month-end deliveries', () => {
    const audited = auditedCheckpoint();
    const checkpoint = checkpointOf(audited);
    const result = checkpoint.result;
    const delivery = {
      generationId: 'audit-draft-1', mode: 'draft', scope: 'sensitive-detail',
      sensitiveAuthorization: { detailGranted: true, scopeGranted: true },
    };
    const prepared = runFinanceEngine({ action: 'prepare-audit-delivery', operation: 'deliver', delivery } as unknown as FinanceEngineInput, checkpoint);
    const plan = outputOf(prepared).delivery as ReturnType<typeof prepareJournalAuditDelivery>;
    expect(plan).toEqual(prepareJournalAuditDelivery(checkpoint, { delivery }));
    expect(plan).toMatchObject({
      generationId: 'audit-draft-1', sourceRequestId: 'journal-audit-engine-1', revision: 1, mode: 'draft', testDraft: false,
      scope: 'sensitive-detail', resultFingerprint: result.resultFingerprint,
    });
    expect(plan.document.name).toBe('会计分录差错检查底稿.docx');
    expect(plan.pdf.name).toBe('会计分录差错检查底稿.pdf');
    expect(plan.workbook.name).toBe('会计分录差错检查底稿.xlsx');
    expect(plan.archive.name).toBe('会计分录差错检查底稿-audit-draft-1.zip');
    expect(plan.archive.entries.map((entry) => entry.name)).toEqual([plan.document.name, plan.pdf.name, plan.workbook.name, 'run.json']);
    expect(plan.archive.manifest.content).toMatchObject({
      schemaVersion: 1, mode: 'draft', testDraft: false, scope: 'sensitive-detail', readyForFinalDelivery: false,
      ruleBasis: { kind: 'rule-free-deterministic' }, generatorVersion: 'finance-cn-1.12.0',
      classification: { mode: 'draft', testDraft: false, scope: 'sensitive-detail', readyForFinalDelivery: false, resultFingerprint: result.resultFingerprint },
    });
    expect((plan.archive.entries[3] as { content: { result: FinanceJournalAuditResult } }).content.result).toEqual(result);
    expect(validateRolePackData(schema('finance-journal-audit-delivery-record'), plan)).toEqual([]);
    expect(outputOf(prepared)).not.toHaveProperty('result');
    expect(prepared.warnings).toEqual([]);
    // The plan is a preparation, not a publication, and it lives only in the delivery checkpoint.
    expect(checkpointOf(prepared)).toMatchObject({ deliveryPreparations: [plan], publications: [] });
    expect(checkpointOf(prepared).result).toEqual(result);
    expect(checkpoint.publications).toEqual([]);

    for (const [input, message] of [
      [{ operation: 'run' }, '分录差错底稿交付必须使用 deliver 操作'],
      [{ operation: 'deliver', delivery: { ...delivery, mode: 'final' } }, '分录差错底稿只能是草稿，不提供 final'],
      [{ operation: 'deliver', delivery: { ...delivery, scope: 'redacted-summary' } }, '必须选择 sensitive-detail'],
      [{ operation: 'deliver', delivery: { ...delivery, sensitiveAuthorization: { detailGranted: true } } }, '需要两个不同的显式授权'],
      [{ operation: 'deliver', delivery: { ...delivery, sensitiveAuthorization: { detailGranted: true, scopeGranted: 'yes' } } }, '需要两个不同的显式授权'],
      [{ operation: 'deliver', delivery: { ...delivery, generationId: '../escape' } }, '必须显式提供文件安全的 generationId'],
      [{ operation: 'deliver', delivery: { ...delivery, expectedFingerprint: 'f'.repeat(64) } }, 'expectedFingerprint 必须匹配最新权威结果'],
    ] as const) {
      expect(() => runFinanceEngine({ action: 'prepare-audit-delivery', ...input } as unknown as FinanceEngineInput, checkpoint), JSON.stringify(input)).toThrow(message);
    }
    // A stale fingerprint inherited from another workspace view is not an authorization and is not read.
    const accepted = runFinanceEngine({
      action: 'prepare-audit-delivery', operation: 'deliver', expectedFingerprint: 'e'.repeat(64),
      delivery: { ...delivery, generationId: 'audit-draft-2', expectedFingerprint: result.resultFingerprint },
    } as unknown as FinanceEngineInput, checkpoint);
    expect(outputOf(accepted).delivery).toMatchObject({ generationId: 'audit-draft-2' });
    expect(() => runFinanceEngine({ action: 'prepare-audit-delivery', operation: 'deliver', delivery } as unknown as FinanceEngineInput, checkpointOf(prepared))).toThrow('generationId 已使用：audit-draft-1');
  });

  it('records a publication only from a real host receipt that exactly covers the plan', () => {
    const audited = auditedCheckpoint();
    const checkpoint = checkpointOf(audited);
    const plan = prepareJournalAuditDelivery(checkpoint, {
      delivery: { generationId: 'audit-draft-1', mode: 'draft', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } },
    });
    const withPlan = { ...checkpoint, deliveryPreparations: [plan] } as unknown as typeof checkpoint;
    const names = [...plan.archive.entries.map((entry) => entry.name), plan.archive.manifest.name, plan.archive.name];
    const receipt = {
      published: true, externalSubmission: false, generationId: 'audit-draft-1', mode: 'draft', testDraft: false,
      readyForFinalDelivery: false, classification: plan.archive.manifest.content.classification,
      artifacts: names.map((name, index) => ({ name, path: `/published/audit-draft-1/${name}`, size: 120 + index, sha256: String(index).repeat(64), type: 'application/octet-stream' })),
    };
    expect(() => runFinanceEngine({ action: 'record-audit-publication', ...receipt } as unknown as FinanceEngineInput, checkpoint)).toThrow('发布回执必须与当前交付计划、generation 和请求一致');
    for (const broken of [
      { ...receipt, published: false },
      { ...receipt, externalSubmission: true },
      { ...receipt, generationId: 'audit-draft-9' },
      { ...receipt, mode: 'final' },
      { ...receipt, artifacts: receipt.artifacts.slice(1) },
      { ...receipt, artifacts: [...receipt.artifacts, { ...receipt.artifacts[0]!, name: 'extra.docx' }] },
      { ...receipt, artifacts: receipt.artifacts.map((artifact, index) => (index === 0 ? { ...artifact, sha256: 'not-a-hash' } : artifact)) },
    ]) {
      expect(() => runFinanceEngine({ action: 'record-audit-publication', ...broken } as unknown as FinanceEngineInput, withPlan), JSON.stringify(Object.keys(broken))).toThrow();
    }
    const recorded = runFinanceEngine({ action: 'record-audit-publication', ...receipt } as unknown as FinanceEngineInput, withPlan);
    const output = outputOf(recorded) as { audit: FinanceJournalAuditResult };
    expect(output.audit.publications).toEqual([{
      published: true, generationId: 'audit-draft-1', requestId: 'journal-audit-engine-1', revision: 1, mode: 'draft', testDraft: false,
      scope: 'sensitive-detail', resultFingerprint: checkpoint.resultFingerprint,
      artifacts: names.map((name, index) => ({ kind: 'other', name, path: `/published/audit-draft-1/${name}`, size: 120 + index, sha256: String(index).repeat(64), type: 'application/octet-stream' })),
    }]);
    expect(output.audit.summary).toEqual(checkpoint.result.summary);
    expect(output.audit.findings).toEqual(checkpoint.result.findings);
    expect(recorded.warnings).toEqual([JOURNAL_AUDIT_BOUNDARY]);
    expect(checkpointOf(recorded)).toMatchObject({ deliveryPreparations: [], publications: [output.audit.publications![0]] });
    expect(checkpointOf(recorded).result.resultFingerprint).toBe(checkpoint.resultFingerprint);
    expect(() => runFinanceEngine({ action: 'record-audit-publication', ...receipt } as unknown as FinanceEngineInput, checkpointOf(recorded))).toThrow('发布回执必须与当前交付计划、generation 和请求一致');
    expect(() => prepareJournalAuditDelivery(checkpointOf(recorded), { delivery: { generationId: 'audit-draft-1', scope: 'sensitive-detail', sensitiveAuthorization: { detailGranted: true, scopeGranted: true } } })).toThrow('generationId 已使用：audit-draft-1');
  });

  it('renders the workpaper with text amounts and bounded documents', () => {
    const { result } = auditJournalEntries({
      requestId: 'journal-audit-1',
      sources: [
        vouchers([
          line('记-1', '1', '2026-11-02', '6601', '管理费用', '100.00', '', ''),
          line('记-1', '2', '2026-11-02', '1001', '库存现金', '', '40.00', ''),
          line('记-1', '3', '2026-11-02', '1002', '银行存款', '60.00', '', ''),
        ]),
        chart(), balancedOpenings(),
      ],
      period: NOVEMBER, options: { informational: true },
    });
    const workbook = journalAuditWorkbook(result);
    expect(workbook.sheets.map((sheet) => sheet.name)).toEqual(['检查摘要', '差错汇总', '差错清单', '建议更正分录', '科目余额', '科目角色解析', '规则执行状态', '规则说明', '来源']);
    for (const sheet of workbook.sheets) {
      expect(sheet.stringAmountColumns).toEqual(sheet.columns.map((_column, index) => index));
      for (const row of sheet.rows) expect(row).toHaveLength(sheet.columns.length);
    }
    expect(workbook.sheets[0]!.rows).toContainEqual(['借方发生额合计', '160.00']);
    expect(workbook.sheets[0]!.rows).toContainEqual(['贷方发生额合计', '40.00']);
    expect(workbook.sheets[1]!.rows).toEqual([['TRIAL-BALANCE-BROKEN', '差错', '借贷平衡', '全部凭证借贷发生额合计不等', 1], ['VOUCHER-UNBALANCED', '差错', '借贷平衡', '借贷不平', 1]]);
    expect(workbook.sheets[2]!.rows).toHaveLength(2);
    const findingRow = workbook.sheets[2]!.rows[1]!;
    expect(findingRow.slice(0, 10)).toEqual(['JA-0002', '差错', '借贷平衡', 'VOUCHER-UNBALANCED', '借贷不平', '记-1', '1、2、3', '2026-11-02', '', '120.00']);
    expect(findingRow[10]).toContain('差额 120.00');
    expect(workbook.sheets[3]!.rows).toEqual([
      ['JA-0002', 'side-flip', expect.stringContaining('将 60.00 由借方调整到贷方（净额调整 120.00）'), '', '', '', ''],
      ['JA-0002', 'side-flip', '', '1002', '银行存款', '0.00', '120.00'],
    ]);
    expect(workbook.sheets[4]!.rows.find((row) => row[0] === '1001')).toEqual(['1001', '库存现金', 'asset', '借方', '500.00', '0.00', '0.00', '40.00', '460.00', '0.00', '否', '', 1]);
    expect(workbook.sheets[4]!.rows.find((row) => row[0] === '1002')).toEqual(['1002', '银行存款', 'asset', '借方', '3500.00', '0.00', '60.00', '0.00', '3560.00', '0.00', '否', '', 1]);
    expect(workbook.sheets[5]!.rows.find((row) => row[0] === '1001')).toEqual(['1001', '库存现金', '库存现金', 'name+code']);
    expect(workbook.sheets[7]!.rows).toHaveLength(37);
    const markdown = journalAuditMarkdown(result);
    expect(markdown).toContain('# 会计分录差错检查底稿');
    expect(markdown).toContain('VOUCHER-UNBALANCED');
    expect(markdown).toContain('## 建议更正分录');
    expect(journalAuditMarkdown({ ...result, findings: Array.from({ length: 400 }, () => result.findings[0]!) })).toContain('文档只列出前 300 条，完整 400 条');
    // An empty finding list still yields a readable “无记录” row for every sheet.
    const empty = journalAuditWorkbook({ ...result, summary: { ...result.summary, findingCounts: [] }, findings: [], corrections: [] });
    expect(empty.sheets[1]!.rows).toEqual([['无记录', '—', '—', '—', '—']]);
  });
});
