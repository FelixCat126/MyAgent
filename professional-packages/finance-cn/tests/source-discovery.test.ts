import { describe, expect, it } from 'vitest';
import { runFinanceEngine } from '../src/engine';

const SHA = 'a'.repeat(64);

function discoveryInput() {
  return {
    operation: 'run' as const,
    action: 'identify-sources',
    requestId: 'discovery-request',
    revision: 1,
    files: [{
      id: 'book', path: '/tmp/财务.xlsx', name: '财务.xlsx', size: 1234, sha256: SHA,
      sheets: [
        { name: '科目', range: 'A1:E2', headerRow: 1, headers: ['科目编码', '科目名称', '科目类别', '余额方向', '辅助核算'] },
        { name: '期初', range: 'A2:C3', headerRow: 2, headers: ['科目编码', '期初借方', '期初贷方'] },
        { name: '说明', range: 'A1:A1', headerRow: 0, headers: [] },
      ],
    }],
  };
}

describe('签名财务引擎工作簿发现', () => {
  it('生成未验真草稿建议、转换期初映射且不创建业务 checkpoint', () => {
    const result = runFinanceEngine(discoveryInput());
    expect(result).not.toHaveProperty('checkpoint');
    expect(result.output).toMatchObject({
      schemaVersion: 1, currentStep: 'source-discovery', discoveryOnly: true, requestId: 'discovery-request',
    });
    const candidates = (result.output as unknown as { candidates: Array<Record<string, unknown>> }).candidates;
    const rejectedSources = (result.output as unknown as { rejectedSources: Array<Record<string, unknown>> }).rejectedSources;
    expect(candidates).toHaveLength(2);
    expect(rejectedSources).toHaveLength(1);
    expect(candidates[0]).toMatchObject({
      candidateId: 'DISCOVERY-1-1', sourceId: 'SOURCE-1-1', kind: 'accounts', verification: 'unverified',
      requiresConfirmation: true, discoverySha256: SHA, discoverySize: 1234, missingFields: [],
    });
    expect(candidates[1]).toMatchObject({
      kind: 'opening-balances', headerRow: 2, hasHeader: true,
      mapping: { columns: { accountCode: 'A', debit: 'B', credit: 'C' } }, missingFields: [],
    });
    expect(rejectedSources[0]).toMatchObject({ code: 'unrecognized', sheet: '说明', kind: null, missingFields: [] });
    expect(JSON.stringify(result)).not.toContain('100.00');
  });

  it('拒绝伪造发现身份、业务 checkpoint 或非预检 revision', () => {
    const forged = discoveryInput();
    forged.files[0].sha256 = 'not-a-sha';
    expect(() => runFinanceEngine(forged)).toThrow(/文件身份/);
    expect(() => runFinanceEngine(discoveryInput(), {} as never)).toThrow(/无 checkpoint/);
    expect(() => runFinanceEngine({ ...discoveryInput(), revision: 2 })).toThrow(/revision=1/);
  });

  it('混合批次保留有效候选并分类排除缺字段、歧义和重复文件', () => {
    const mixed = discoveryInput();
    mixed.files[0].sheets.push(
      { name: '凭证缺列', range: 'A1:D2', headerRow: 1, headers: ['凭证号', '科目编码', '借方金额', '贷方金额'] },
      { name: '歧义', range: 'A1:E2', headerRow: 1, headers: ['凭证号', '科目编码', '科目名称', '借方金额', '贷方金额'] },
    );
    const duplicate = structuredClone(mixed.files[0]);
    duplicate.id = 'book-copy';
    duplicate.path = '/tmp/财务-copy.xlsx';
    mixed.files.push(duplicate);
    const result = runFinanceEngine(mixed);
    const output = result.output as unknown as {
      candidates: Array<Record<string, unknown>>;
      rejectedSources: Array<Record<string, unknown>>;
    };
    expect(output.candidates).toHaveLength(2);
    expect(output.rejectedSources).toHaveLength(4);
    expect(output.rejectedSources).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'unrecognized', sheet: '说明' }),
      expect.objectContaining({ code: 'missing-fields', sheet: '凭证缺列', kind: 'vouchers', missingFields: ['lineId', 'date'] }),
      expect.objectContaining({ code: 'ambiguous', sheet: '歧义', kind: null }),
      expect.objectContaining({ code: 'duplicate-file', duplicateOfFileId: 'book', kind: null }),
    ]));
    const duplicateRejection = output.rejectedSources.find((item) => item.code === 'duplicate-file')!;
    expect(duplicateRejection).not.toHaveProperty('sheet');
    expect(JSON.stringify(result)).not.toContain('100.00');
  });

  it('全部排除也返回空候选而不拖垮整批', () => {
    const input = discoveryInput();
    input.files[0].sheets = [{ name: '说明', range: 'A1:A1', headerRow: 0, headers: [] }];
    const result = runFinanceEngine(input);
    const output = result.output as unknown as { candidates: unknown[]; rejectedSources: Array<Record<string, unknown>> };
    expect(output.candidates).toEqual([]);
    expect(output.rejectedSources).toHaveLength(1);
    expect(output.rejectedSources[0]).toMatchObject({ code: 'unrecognized', sheet: '说明' });
  });

  it('识别比较期损益/现金流映射并把缺字段表隔离到 rejectedSources', () => {
    const input = discoveryInput();
    input.files[0].sheets = [
      { name: '比较期损益', range: 'A1:B3', headerRow: 1, headers: ['利润表项目', '发生额'] },
      { name: '比较期现金流', range: 'A1:B3', headerRow: 1, headers: ['现金流编码', '金额'] },
      { name: '比较期现金流缺列', range: 'A1:B3', headerRow: 1, headers: ['金额', '备注'] },
    ];
    const result = runFinanceEngine(input);
    const output = result.output as unknown as {
      candidates: Array<Record<string, unknown>>; rejectedSources: Array<Record<string, unknown>>;
    };
    expect(output.candidates).toHaveLength(2);
    expect(output.candidates[0]).toMatchObject({
      kind: 'prior-period-income', verification: 'unverified', requiresConfirmation: true,
      mapping: { columns: { item: 'A', amount: 'B' } }, missingFields: [],
    });
    expect(output.candidates[1]).toMatchObject({
      kind: 'prior-period-cash-flow', verification: 'unverified', requiresConfirmation: true,
      mapping: { columns: { code: 'A', amount: 'B' } }, missingFields: [],
    });
    expect(output.rejectedSources).toEqual([
      expect.objectContaining({ code: 'missing-fields', sheet: '比较期现金流缺列', kind: 'prior-period-cash-flow', missingFields: ['code'] }),
    ]);
    expect(result).not.toHaveProperty('checkpoint');
  });

  it('保留固定资产完整映射并识别期初借方/贷方表头', () => {
    const input = discoveryInput();
    input.files[0].sheets = [
      {
        name: '固定资产卡片', range: 'A1:N2', headerRow: 1,
        headers: ['资产ID', '期初原值', '残值', '启用月', '年限', '期初累计折旧', '期初净值', '方法', '舍入', '新增约定', '处置约定', '最终期', '固定资产科目', '累计折旧科目'],
      },
      { name: '期初', range: 'A1:C2', headerRow: 1, headers: ['科目代码', '借方', '贷方'] },
    ];
    const result = runFinanceEngine(input);
    const output = result.output as unknown as { candidates: Array<Record<string, unknown>>; rejectedSources: unknown[] };
    expect(output.rejectedSources).toEqual([]);
    expect(output.candidates).toHaveLength(2);
    expect(output.candidates[0]).toMatchObject({ kind: 'fixed-assets', missingFields: [] });
    expect(output.candidates[0].mapping).toMatchObject({ columns: { assetId: 'A', originalCost: 'B', accumulatedDepreciationAccountCode: 'N' } });
    expect(output.candidates[1]).toMatchObject({ kind: 'opening-balances', missingFields: [] });
  });
});
