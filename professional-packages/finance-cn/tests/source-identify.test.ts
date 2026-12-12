import { describe, expect, it } from 'vitest';
import { identifySource } from '../src/sourceIdentify';

describe('批量来源智能识别', () => {
  it('识别凭证明细（凭证号/科目编码/借方/贷方）并给出列映射', () => {
    const result = identifySource({
      fileName: '2026年1月凭证.xlsx', sheetName: '凭证',
      headers: ['凭证号', '行号', '日期', '科目编码', '借方金额', '贷方金额', '过账证据'],
    });
    expect(result.status).toBe('identified');
    expect(result.kind).toBe('vouchers');
    expect(result.confidence).toBeGreaterThan(0.85);
    const fields = result.columns.map((c) => c.field);
    expect(fields).toContain('voucherId');
    expect(fields).toContain('accountCode');
    expect(fields).toContain('debit');
    expect(fields).toContain('credit');
    // 列字母正确：凭证号在 A，借方金额在 E。
    expect(result.columns.find((c) => c.field === 'voucherId')?.column).toBe('A');
    expect(result.columns.find((c) => c.field === 'debit')?.column).toBe('E');
  });

  it('识别会计科目表与期初余额表', () => {
    expect(identifySource({ fileName: '科目表.xlsx', sheetName: '科目', headers: ['科目编码', '科目名称', '科目类别', '余额方向'] }).kind).toBe('accounts');
    expect(identifySource({ fileName: '期初余额.xlsx', sheetName: 'Sheet1', headers: ['科目编码', '期初借方', '期初贷方'] }).kind).toBe('opening-balances');
  });

  it('识别发票台账与银行流水', () => {
    expect(identifySource({ fileName: '发票台账.xlsx', sheetName: '台账', headers: ['发票号码', '金额', '开票日期', '购买方'] }).kind).toBe('invoice');
    expect(identifySource({ fileName: '银行流水.xlsx', sheetName: '流水', headers: ['交易日期', '金额', '对方账户'] }).kind).toBe('bank');
  });

  it('空表头与无法识别的表不臆断类型', () => {
    expect(identifySource({ fileName: 'x.xlsx', sheetName: 's', headers: [] })).toMatchObject({ status: 'unrecognized', kind: null });
    const unknown = identifySource({ fileName: 'x.xlsx', sheetName: 's', headers: ['备注', '说明', '附注'] });
    expect(unknown).toMatchObject({ status: 'unrecognized', kind: null });
    expect(unknown.reason).toContain('未匹配');
  });

  it('同分候选明确标为歧义而不是猜测类型', () => {
    const result = identifySource({
      fileName: 'x.xlsx', sheetName: 's',
      headers: ['凭证号', '科目编码', '科目名称', '借方金额', '贷方金额'],
    });
    expect(result).toMatchObject({ status: 'ambiguous', kind: null, confidence: 0 });
    expect(result.reason).toContain('得分相同');
  });

  it('缺必需字段时不强行给出类型（只给部分字段提示）', () => {
    // 只有金额、缺发票号码：不构成 invoice 必需字段，不强行识别为 invoice。
    const result = identifySource({ fileName: 'x.xlsx', sheetName: 's', headers: ['金额', '备注'] });
    expect(result.kind).not.toBe('invoice');
  });

  it('识别比较期损益与现金流来源，缺字段时不回退为普通银行或发票', () => {
    const income = identifySource({
      fileName: '2025年比较期损益.xlsx', sheetName: '比较期损益', headers: ['利润表项目', '发生额'],
    });
    expect(income).toMatchObject({ status: 'identified', kind: 'prior-period-income', missingFields: [] });
    expect(income.columns).toEqual([
      expect.objectContaining({ field: 'item', column: 'A' }), expect.objectContaining({ field: 'amount', column: 'B' }),
    ]);
    const cash = identifySource({
      fileName: '2025年比较期现金流.xlsx', sheetName: '比较期现金流', headers: ['现金流编码', '金额'],
    });
    expect(cash).toMatchObject({ status: 'identified', kind: 'prior-period-cash-flow', missingFields: [] });
    expect(cash.columns).toEqual([
      expect.objectContaining({ field: 'code', column: 'A' }), expect.objectContaining({ field: 'amount', column: 'B' }),
    ]);
    const missing = identifySource({ fileName: '2025年比较期现金流.xlsx', sheetName: '比较期现金流', headers: ['金额'] });
    expect(missing.status).not.toBe('identified');
    expect(missing.kind).not.toBe('bank');
    expect(missing.kind).not.toBe('invoice');
  });

  it('识别凭证ID与固定资产卡片，且不把普通科目表误提名为固定资产', () => {
    const voucher = identifySource({
      fileName: '凭证.xlsx', sheetName: '凭证',
      headers: ['凭证ID', '行ID', '日期', '科目代码', '借方', '贷方', '过账证据', '已核验'],
    });
    expect(voucher).toMatchObject({ status: 'identified', kind: 'vouchers' });

    const fixed = identifySource({
      fileName: '固定资产卡片.xlsx', sheetName: '固定资产卡片',
      headers: ['资产ID', '期初原值', '残值', '启用月', '年限', '期初累计折旧', '期初净值', '方法', '舍入', '新增约定', '处置约定', '最终期', '固定资产科目', '累计折旧科目'],
    });
    expect(fixed).toMatchObject({ status: 'identified', kind: 'fixed-assets' });
    expect(fixed.columns.find((column) => column.field === 'assetId')?.column).toBe('A');

    const accounts = identifySource({ fileName: '科目.xlsx', sheetName: '科目', headers: ['科目代码', '科目名称', '类别', '正常方向', '辅助核算'] });
    expect(accounts.kind).toBe('accounts');
    expect(accounts.kind).not.toBe('fixed-assets');
  });
});
