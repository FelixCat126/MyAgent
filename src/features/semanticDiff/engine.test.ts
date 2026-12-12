import { describe, expect, it } from 'vitest';
import { compareDocuments } from './engine';
import type {
  DocumentSegment,
  SemanticDocument,
  SourceAnchor,
  StructuredTable,
} from './types';

type DocumentOptions = Partial<Omit<SemanticDocument, 'path' | 'segments'>>;

function makeDocument(
  path: string,
  content: readonly (string | DocumentSegment)[],
  options: DocumentOptions = {},
): SemanticDocument {
  return {
    path,
    segments: content.map((segment, index) =>
      typeof segment === 'string' ? { text: segment, line: index + 1 } : segment,
    ),
    ...options,
  };
}

function totalTable(total: string): StructuredTable {
  return {
    sheet: '结算表',
    line: 10,
    page: 3,
    rows: [
      ['项目', '金额（元）'],
      ['服务费', '100元'],
      ['税费', '20元'],
      ['合计', total],
    ],
  };
}

function expectAnchor(anchor: SourceAnchor, side: 'left' | 'right'): void {
  expect(anchor.side).toBe(side);
  expect(anchor.path.length).toBeGreaterThan(0);
  expect(anchor.line).toBeGreaterThan(0);
  expect(anchor.excerpt.length).toBeGreaterThan(0);
}

describe('semanticDiff engine clause alignment', () => {
  it('按标题跨重编号对齐，中间插入条款不会错配付款和交付条款', () => {
    const left = makeDocument('/合同/旧版.docx', [
      '第一条 合同主体',
      '甲方：北京甲有限公司',
      '第二条 付款方式',
      '甲方应在10日内支付100元。',
      '第三条 交付与验收',
      '乙方应在20日内交付货物。',
    ]);
    const right = makeDocument('/合同/新版.docx', [
      '第一条 合同主体',
      '甲方：北京甲有限公司',
      '第二条 保密条款',
      '双方应在30日内保密。',
      '第三条 付款方式',
      '甲方应在15日内支付120元。',
      '第四条 交付与验收',
      '乙方应在20日内交付货物。',
    ]);

    const result = compareDocuments(left, right);
    const payment = result.clauses.find((clause) => clause.title === '付款方式');
    const delivery = result.clauses.find((clause) => clause.title === '交付与验收');
    const confidentiality = result.clauses.find((clause) => clause.title === '保密条款');

    expect(payment).toMatchObject({
      changeType: 'modified',
      left: { number: '2' },
      right: { number: '3' },
    });
    expect(delivery).toMatchObject({ left: { number: '3' }, right: { number: '4' } });
    expect(confidentiality).toMatchObject({ changeType: 'added' });
    expect(confidentiality?.left).toBeUndefined();
    expect(confidentiality?.right?.anchor.side).toBe('right');
    expect(result.changes.filter((change) => change.category === 'amount')).toHaveLength(1);
    expect(result.changes.find((change) => change.category === 'amount')).toMatchObject({
      normalizedLeft: '100',
      normalizedRight: '120',
      currencyLeft: 'CNY',
      currencyRight: 'CNY',
    });
    expect(
      result.changes.find(
        (change) =>
          change.category === 'deadline' &&
          change.field === 'payment' &&
          change.changeType === 'modified',
      ),
    ).toMatchObject({
      normalizedLeft: '10|day',
      normalizedRight: '15|day',
    });
    expect(
      result.changes.some(
        (change) =>
          change.category === 'responsibility' &&
          change.field.includes('交付') &&
          change.changeType === 'modified',
      ),
    ).toBe(false);
  });

  it('报告删除条款并保留左侧锚点', () => {
    const left = makeDocument('old.txt', [
      { text: '保密条款', line: 8, page: 2 },
      { text: '甲方应在5日内通知乙方。', line: 9, page: 2 },
      { text: '付款方式', line: 12, page: 3 },
      { text: '甲方应在10日内付款。', line: 13, page: 3 },
    ]);
    const right = makeDocument('new.txt', [
      { text: '付款方式', line: 20, page: 1 },
      { text: '甲方应在10日内付款。', line: 21, page: 1 },
    ]);

    const result = compareDocuments(left, right);
    const deleted = result.clauses.find((clause) => clause.changeType === 'deleted');
    expect(deleted?.title).toBe('保密条款');
    expect(deleted?.left?.anchor).toMatchObject({ side: 'left', line: 8, page: 2 });
    expect(deleted?.right).toBeUndefined();
    expect(result.summary.clausesDeleted).toBe(1);
  });
});

describe('semanticDiff semantic values', () => {
  it('金额用精确十进制字符串比较，格式差异不误报，币种差异会报告', () => {
    const left = makeDocument('money-left.txt', [
      '第二条 合同金额',
      '合同金额：人民币1,234.50元。',
    ]);
    const equivalent = makeDocument('money-equivalent.txt', [
      '第二条 合同金额',
      '合同金额：人民币1234.500元。',
    ]);
    const changedCurrency = makeDocument('money-usd.txt', [
      '第二条 合同金额',
      '合同金额：美元1,234.50。',
    ]);

    const equivalentResult = compareDocuments(left, equivalent);
    expect(equivalentResult.changes.filter((change) => change.category === 'amount')).toHaveLength(0);

    const currencyResult = compareDocuments(left, changedCurrency);
    const amount = currencyResult.changes.find((change) => change.category === 'amount');
    expect(amount).toMatchObject({
      changeType: 'modified',
      normalizedLeft: '1234.5',
      normalizedRight: '1234.5',
      currencyLeft: 'CNY',
      currencyRight: 'USD',
    });
    expect(amount?.left?.value).toBe('人民币1,234.50元');
    expect(amount?.right?.value).toBe('美元1,234.50');
  });

  it('支持中文大写金额，并且不会把 1.2 小节编号识别为金额', () => {
    const left = makeDocument('uppercase-left.txt', [
      '1.2 合同金额',
      '合同金额：人民币壹佰万元整。',
    ]);
    const right = makeDocument('uppercase-right.txt', [
      '1.2 合同金额',
      '合同金额：1000000元。',
    ]);

    const result = compareDocuments(left, right);
    expect(result.clauses[0]).toMatchObject({ number: '1.2', title: '合同金额' });
    expect(result.changes.filter((change) => change.category === 'amount')).toHaveLength(0);
  });

  it('识别日期、责任动作与期限变化，且责任变化不因日期数字变化重复误报', () => {
    const left = makeDocument('duties-left.txt', [
      '第五条 交付期限',
      '乙方应在2026年1月2日前交付货物。',
      '第六条 发票义务',
      '甲方应在5日内提供发票。',
    ]);
    const right = makeDocument('duties-right.txt', [
      '第五条 交付期限',
      '乙方应在2026年1月3日前交付货物。',
      '第六条 发票义务',
      '甲方应在8日内开具发票。',
    ]);

    const result = compareDocuments(left, right);
    expect(result.changes.find((change) => change.category === 'date')).toMatchObject({
      field: 'delivery',
      normalizedLeft: '2026-01-02',
      normalizedRight: '2026-01-03',
    });
    expect(
      result.changes.find(
        (change) => change.category === 'responsibility' && change.field.includes('提供'),
      ),
    ).toBeUndefined();
    expect(
      result.changes.find(
        (change) => change.category === 'responsibility' && change.field.includes('开具'),
      ),
    ).toMatchObject({ changeType: 'modified' });
    expect(result.changes.find((change) => change.category === 'deadline')).toMatchObject({
      normalizedLeft: '5|day',
      normalizedRight: '8|day',
    });
    expect(result.changes.filter((change) => change.category === 'date')).toHaveLength(1);
  });

  it('来源锚点保留 path、line、page、segmentId 和 excerpt', () => {
    const left = makeDocument('/来源/left.docx', [
      { id: 'p-20', text: '第一条 合同金额', line: 20, page: 4 },
      { id: 'p-21', text: '合同金额：100元。', line: 21, page: 4 },
    ]);
    const right = makeDocument('/来源/right.docx', [
      { id: 'p-30', text: '第一条 合同金额', line: 30, page: 7 },
      { id: 'p-31', text: '合同金额：200元。', line: 31, page: 7 },
    ]);

    const result = compareDocuments(left, right);
    const amount = result.changes.find((change) => change.category === 'amount');
    expect(amount?.left?.anchor).toMatchObject({
      side: 'left',
      path: '/来源/left.docx',
      line: 21,
      page: 4,
      segmentId: 'p-21',
    });
    expect(amount?.right?.anchor).toMatchObject({
      side: 'right',
      path: '/来源/right.docx',
      line: 31,
      page: 7,
      segmentId: 'p-31',
    });
    expect(amount?.left?.anchor.excerpt).toContain('100元');
  });
});

describe('semanticDiff tables and files', () => {
  it('输出带 sheet/cell 锚点的单元格差异，并用精确十进制加法发现合计不一致', () => {
    const left = makeDocument('tables-left.xlsx', [], {
      tables: [totalTable('120元')],
    });
    const right = makeDocument('tables-right.xlsx', [], {
      tables: [totalTable('130元')],
    });

    const result = compareDocuments(left, right);
    const cell = result.tables[0]?.cells.find((change) => change.cell === 'B4');
    expect(cell).toMatchObject({ changeType: 'modified', sheet: '结算表' });
    expect(cell?.left?.anchor).toMatchObject({
      side: 'left',
      path: 'tables-left.xlsx',
      line: 13,
      page: 3,
      sheet: '结算表',
      cell: 'B4',
    });
    expect(cell?.right?.anchor).toMatchObject({ side: 'right', line: 13, cell: 'B4' });
    const mismatches = result.issues.filter((issue) => issue.code === 'AMOUNT_TOTAL_MISMATCH');
    expect(mismatches).toHaveLength(1);
    expect(mismatches[0]?.right?.cell).toBe('B4');
    expect(mismatches[0]?.message).toContain('130');
    expect(mismatches[0]?.message).toContain('120');
    expect(mismatches[0]?.relatedAnchors).toHaveLength(2);
  });

  it('0.10 + 0.20 与 0.30 精确相等，不产生浮点误报', () => {
    const table: StructuredTable = {
      sheet: '精度',
      rows: [
        ['项目', '金额（元）'],
        ['第一项', '0.10'],
        ['第二项', '0.20'],
        ['合计', '0.30'],
      ],
    };
    const result = compareDocuments(
      makeDocument('precision-left.xlsx', [], { tables: [table] }),
      makeDocument('precision-right.xlsx', [], { tables: [table] }),
    );
    expect(result.issues.filter((issue) => issue.code === 'AMOUNT_TOTAL_MISMATCH')).toHaveLength(0);
    expect(result.issues.filter((issue) => issue.code === 'AMOUNT_TOTAL_REVIEW')).toHaveLength(0);
  });

  it('区分附件清单与文本引用的新增删除，并发现引用文件缺失', () => {
    const left = makeDocument('files-left.docx', ['第九条 附件', '详见《旧规范.pdf》。'], {
      attachments: [{ name: '共有.pdf' }, { name: '旧附件.pdf' }, { name: '旧规范.pdf' }],
    });
    const right = makeDocument('files-right.docx', ['第九条 附件', '详见《新规范.pdf》。'], {
      attachments: [{ name: '共有.pdf' }, { name: '新附件.pdf' }],
    });

    const result = compareDocuments(left, right);
    expect(result.files).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'attachment', changeType: 'deleted', name: '旧附件.pdf' }),
        expect.objectContaining({ kind: 'attachment', changeType: 'added', name: '新附件.pdf' }),
        expect.objectContaining({ kind: 'reference', changeType: 'deleted', name: '旧规范.pdf' }),
        expect.objectContaining({ kind: 'reference', changeType: 'added', name: '新规范.pdf' }),
      ]),
    );
    const missing = result.issues.filter((issue) => issue.code === 'ATTACHMENT_MISSING');
    expect(missing).toHaveLength(1);
    expect(missing[0]).toMatchObject({ right: { side: 'right', line: 2 } });
    expect(missing[0]?.message).toContain('新规范.pdf');
  });

  it('附件清单未知时明确要求复核，而不是宣称附件无问题', () => {
    const document = makeDocument('unknown.docx', ['附件：验收说明.pdf']);
    const result = compareDocuments(document, document);
    expect(result.issues.some((issue) => issue.code === 'ATTACHMENT_INVENTORY_UNKNOWN')).toBe(true);
    expect(result.issues.some((issue) => issue.code === 'ATTACHMENT_MISSING')).toBe(false);
  });
});

describe('semanticDiff consistency rules', () => {
  it('同一主体别名不报错，明确主体冲突与日期逆序会报告', () => {
    const left = makeDocument('consistent.txt', [
      '甲方：北京甲有限公司',
      '甲方（北京甲公司）应在5日内付款。',
      '乙方：上海乙公司',
      '服务期限自2026年1月1日起至2026年2月1日止。',
    ]);
    const right = makeDocument('conflicting.txt', [
      '甲方：北京甲有限公司',
      '甲方（北京甲公司）应在5日内付款。',
      '乙方：上海乙公司',
      '乙方（上海丙公司）应在7日内交付。',
      '服务期限自2026年3月1日起至2026年2月1日止。',
    ]);

    const cleanResult = compareDocuments(left, left);
    expect(cleanResult.issues.filter((issue) => issue.code === 'SUBJECT_CONFLICT')).toHaveLength(0);

    const result = compareDocuments(left, right);
    const subjectConflicts = result.issues.filter((issue) => issue.code === 'SUBJECT_CONFLICT');
    expect(subjectConflicts).toHaveLength(1);
    expect(subjectConflicts[0]?.message).toContain('乙方');
    expect(subjectConflicts[0]?.message).toContain('上海丙公司');
    const dateConflict = result.issues.find(
      (issue) => issue.code === 'DATE_ORDER_CONFLICT' && issue.right,
    );
    expect(dateConflict?.message).toContain('2026年3月1日');
    expect(dateConflict?.relatedAnchors[0]?.excerpt).toContain('2026年2月1日');
  });

  it('责任期限冲突、期限缺失及责任主体缺失均进入人工复核或冲突结果', () => {
    const document = makeDocument('duty-review.txt', [
      '第三条 交付义务',
      '甲方应在10日内交付。甲方应在20日内交付。',
      '乙方应提供发票。',
      '应在5日内通知甲方。',
    ]);
    const result = compareDocuments(document, document);
    expect(result.issues.some((issue) => issue.code === 'RESPONSIBILITY_DEADLINE_CONFLICT')).toBe(true);
    expect(result.issues.some((issue) => issue.code === 'RESPONSIBILITY_DEADLINE_MISSING')).toBe(true);
    expect(result.issues.some((issue) => issue.code === 'RESPONSIBILITY_SUBJECT_MISSING')).toBe(true);
  });

  it('同一动作同时被要求且禁止时报告明确责任冲突', () => {
    const document = makeDocument('duty-conflict.txt', [
      '第四条 付款义务',
      '甲方应在5日内付款。甲方不得在5日内付款。',
    ]);
    const result = compareDocuments(document, document);
    expect(result.issues.some((issue) => issue.code === 'RESPONSIBILITY_CONFLICT')).toBe(true);
  });

  it('截断/OCR/解析 warnings 使 incomplete=true，无效日期同时给出解析警告与复核锚点', () => {
    const left = makeDocument(
      'warning-left.pdf',
      [{ text: '第一条 付款方式\n甲方应在2026年2月30日前付款。', line: 5, page: 2 }],
      {
        warnings: [
          {
            kind: 'truncation',
            message: '仅解析前2页',
            line: 5,
            page: 2,
            excerpt: '第一条 付款方式',
          },
        ],
      },
    );
    const right = makeDocument(
      'warning-right.pdf',
      [{ text: '第一条 付款方式\n甲方应在2026年3月1日前付款。', line: 8, page: 1 }],
      { warnings: [{ kind: 'ocr', message: '第1页使用OCR' }] },
    );

    const result = compareDocuments(left, right);
    expect(result.incomplete).toBe(true);
    expect(result.warnings.map((warning) => warning.kind)).toEqual([
      'truncation',
      'parsing',
      'ocr',
    ]);
    expect(result.summary.warnings).toBe(3);
    const invalid = result.issues.find((issue) => issue.code === 'INVALID_DATE');
    expect(invalid?.left).toMatchObject({ path: 'warning-left.pdf', line: 6, page: 2 });
    expect(invalid?.left?.excerpt).toContain('2026年2月30日');
    const parsingWarning = result.warnings.find((warning) => warning.kind === 'parsing');
    expect(parsingWarning?.anchor?.line).toBe(6);
  });

  it('所有语义变化均携带存在一侧的有效来源，且比较确定且不修改输入', () => {
    const left = makeDocument('deterministic-left.txt', [
      '第一条 合同金额',
      '合同金额：100元。',
      '第二条 交付',
      '甲方应在5日内交付。',
    ]);
    const right = makeDocument('deterministic-right.txt', [
      '第一条 合同金额',
      '合同金额：200元。',
      '第二条 交付',
      '乙方应在8日内交付。',
    ]);
    const before = JSON.stringify({ left, right });

    const first = compareDocuments(left, right);
    const second = compareDocuments(left, right);
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
    expect(JSON.stringify({ left, right })).toBe(before);
    expect(first.changes.length).toBeGreaterThan(0);
    for (const change of first.changes) {
      if (change.left) expectAnchor(change.left.anchor, 'left');
      if (change.right) expectAnchor(change.right.anchor, 'right');
      expect(change.left ?? change.right).toBeDefined();
    }
    for (const issue of first.issues) {
      expect(issue.left ?? issue.right).toBeDefined();
      for (const anchor of issue.relatedAnchors) expectAnchor(anchor, anchor.side);
    }
  });
});
