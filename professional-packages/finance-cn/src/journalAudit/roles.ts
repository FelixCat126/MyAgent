import type { Direction } from '../types';
import type { FinanceAccountCategory } from '../accounting-types';
import type { JournalAccountRole, JournalRoleBasis, JournalVatDetail } from './types';

interface RoleDefinition {
  role: JournalAccountRole;
  label: string;
  category: FinanceAccountCategory;
  normal: Direction;
  /** 《企业会计准则——应用指南》常用一级科目编码前四位。 */
  codes: readonly string[];
  names: readonly string[];
}

const ROLE_DEFINITIONS: readonly RoleDefinition[] = [
  { role: 'cash', label: '库存现金', category: 'asset', normal: 'debit', codes: ['1001'], names: ['库存现金'] },
  { role: 'bank', label: '银行存款及其他货币资金', category: 'asset', normal: 'debit', codes: ['1002', '1012'], names: ['银行存款', '其他货币资金'] },
  { role: 'receivable', label: '应收款项', category: 'asset', normal: 'debit', codes: ['1121', '1122', '1131', '1132', '1221'], names: ['应收票据', '应收账款', '应收股利', '应收利息', '其他应收款', '合同资产'] },
  { role: 'prepayment', label: '预付账款', category: 'asset', normal: 'debit', codes: ['1123'], names: ['预付账款'] },
  { role: 'provision', label: '资产减值/坏账准备（备抵）', category: 'asset', normal: 'credit', codes: ['1231', '1471'], names: ['坏账准备', '存货跌价准备'] },
  { role: 'inventory', label: '存货', category: 'asset', normal: 'debit', codes: ['1401', '1402', '1403', '1404', '1405', '1406', '1408', '1411'], names: ['材料采购', '在途物资', '原材料', '材料成本差异', '库存商品', '发出商品', '委托加工物资', '周转材料'] },
  { role: 'work-in-progress', label: '成本类（生产成本/制造费用/研发支出）', category: 'asset', normal: 'debit', codes: ['5001', '5101', '5201', '5301'], names: ['生产成本', '制造费用', '劳务成本', '研发支出'] },
  { role: 'fixed-asset', label: '固定资产', category: 'asset', normal: 'debit', codes: ['1601'], names: ['固定资产'] },
  { role: 'accumulated-depreciation', label: '累计折旧（备抵）', category: 'asset', normal: 'credit', codes: ['1602'], names: ['累计折旧'] },
  { role: 'construction-in-progress', label: '在建工程', category: 'asset', normal: 'debit', codes: ['1604'], names: ['在建工程'] },
  { role: 'fixed-asset-clearing', label: '固定资产清理', category: 'asset', normal: 'debit', codes: ['1606'], names: ['固定资产清理'] },
  { role: 'intangible', label: '无形资产', category: 'asset', normal: 'debit', codes: ['1701'], names: ['无形资产'] },
  { role: 'accumulated-amortization', label: '累计摊销（备抵）', category: 'asset', normal: 'credit', codes: ['1702'], names: ['累计摊销'] },
  { role: 'long-term-prepaid', label: '长期待摊费用', category: 'asset', normal: 'debit', codes: ['1801'], names: ['长期待摊费用'] },
  { role: 'borrowing', label: '借款', category: 'liability', normal: 'credit', codes: ['2001', '2501'], names: ['短期借款', '长期借款'] },
  { role: 'payable', label: '应付账款及应付票据', category: 'liability', normal: 'credit', codes: ['2201', '2202'], names: ['应付票据', '应付账款'] },
  { role: 'advance-receipt', label: '预收账款/合同负债', category: 'liability', normal: 'credit', codes: ['2203'], names: ['预收账款', '合同负债'] },
  { role: 'payroll-payable', label: '应付职工薪酬', category: 'liability', normal: 'credit', codes: ['2211'], names: ['应付职工薪酬'] },
  { role: 'tax', label: '应交税费', category: 'liability', normal: 'credit', codes: ['2221'], names: ['应交税费'] },
  { role: 'other-payable', label: '其他应付款项', category: 'liability', normal: 'credit', codes: ['2231', '2232', '2241', '2701'], names: ['应付利息', '应付股利', '其他应付款', '长期应付款'] },
  { role: 'paid-in-capital', label: '实收资本/股本', category: 'equity', normal: 'credit', codes: ['4001'], names: ['实收资本', '股本'] },
  { role: 'capital-reserve', label: '资本公积', category: 'equity', normal: 'credit', codes: ['4002'], names: ['资本公积'] },
  { role: 'surplus-reserve', label: '盈余公积', category: 'equity', normal: 'credit', codes: ['4101'], names: ['盈余公积'] },
  { role: 'current-year-profit', label: '本年利润', category: 'equity', normal: 'credit', codes: ['4103'], names: ['本年利润'] },
  { role: 'profit-distribution', label: '利润分配', category: 'equity', normal: 'credit', codes: ['4104'], names: ['利润分配'] },
  { role: 'revenue', label: '营业收入', category: 'income', normal: 'credit', codes: ['6001', '6051'], names: ['主营业务收入', '其他业务收入'] },
  { role: 'other-income', label: '其他收益/利得', category: 'income', normal: 'credit', codes: ['6111', '6301', '6703'], names: ['投资收益', '营业外收入', '资产处置损益', '公允价值变动损益', '其他收益'] },
  { role: 'cost', label: '营业成本', category: 'expense', normal: 'debit', codes: ['6401', '6402'], names: ['主营业务成本', '其他业务成本'] },
  { role: 'expense', label: '期间费用及税金及附加', category: 'expense', normal: 'debit', codes: ['6403', '6601', '6602', '6603'], names: ['税金及附加', '营业税金及附加', '销售费用', '管理费用', '财务费用', '研发费用'] },
  { role: 'impairment-loss', label: '减值损失', category: 'expense', normal: 'debit', codes: ['6701', '6702'], names: ['资产减值损失', '信用减值损失'] },
  { role: 'non-operating-expense', label: '营业外支出', category: 'expense', normal: 'debit', codes: ['6711'], names: ['营业外支出'] },
  { role: 'income-tax', label: '所得税及以前年度损益调整', category: 'expense', normal: 'debit', codes: ['6801', '6911'], names: ['所得税费用', '以前年度损益调整'] },
];

export const JOURNAL_ROLE_LABELS: Readonly<Record<JournalAccountRole, string>> = {
  ...Object.fromEntries(ROLE_DEFINITIONS.map((definition) => [definition.role, definition.label])) as Record<JournalAccountRole, string>,
  unresolved: '未识别',
};

const CATEGORY_DIRECTION: Record<FinanceAccountCategory, Direction> = {
  asset: 'debit', expense: 'debit', liability: 'credit', equity: 'credit', income: 'credit',
};

export function categoryNormalDirection(category: FinanceAccountCategory): Direction {
  return CATEGORY_DIRECTION[category];
}

export function isProfitAndLossCategory(category: FinanceAccountCategory | null): boolean {
  return category === 'income' || category === 'expense';
}

/** 备抵科目：正常余额在贷方的资产类科目，名称优先于科目表方向。 */
function contraRole(name: string): JournalAccountRole | undefined {
  if (name.includes('累计折旧')) return 'accumulated-depreciation';
  if (name.includes('累计摊销')) return 'accumulated-amortization';
  if (/准备$/.test(name)) return 'provision';
  return undefined;
}

/** “1001 库存现金”“1001-库存现金”“6001主营业务收入”和“库存现金（人民币）”都归一为纯科目名称。 */
export function normalizeAccountName(value: string): string {
  return value.normalize('NFKC')
    .replace(/^[\dA-Za-z]{1,12}\s*[-_/：:.．]\s*/, '')
    .replace(/\s+/g, '')
    .replace(/^[\dA-Za-z]{1,12}(?=[\u4e00-\u9fff])/, '')
    .replace(/[（(].*?[)）]/g, '')
    .replace(/[-_/：:.．\s]+$/, '').trim();
}

export interface ResolvedJournalRole {
  role: JournalAccountRole;
  roleLabel: string;
  roleBasis: JournalRoleBasis;
  category: FinanceAccountCategory | null;
  normalDirection: Direction | null;
  vatDetail: JournalVatDetail | null;
}

/** Uses the name before bracket removal: “应交税费（应交增值税（销项税额））” keeps its sub-account detail. */
function vatDetail(name: string): JournalVatDetail | null {
  if (name.includes('进项税额转出')) return 'input-transfer';
  if (name.includes('进项税额')) return 'input';
  if (name.includes('销项税额')) return 'output';
  return 'other';
}

/**
 * 名称优先、编码佐证的确定性角色解析。解析依据随结果公开；
 * 名称与编码都无法识别时返回 unresolved，相关业务模式规则不对该科目下结论。
 */
export function resolveJournalRole(rawCode: string, rawName: string): ResolvedJournalRole {
  const code = rawCode.replace(/\D/g, '');
  const compactName = rawName.normalize('NFKC').replace(/\s+/g, '');
  const name = normalizeAccountName(rawName);
  const byCode = code.length >= 4
    ? ROLE_DEFINITIONS.find((definition) => definition.codes.includes(code.slice(0, 4)))
    : undefined;
  const nameMatches = ROLE_DEFINITIONS
    .map((definition) => ({ definition, matched: definition.names.filter((candidate) => name && (name === candidate || name.includes(candidate))) }))
    .filter((entry) => entry.matched.length)
    .sort((left, right) => right.matched[0]!.length - left.matched[0]!.length);
  const contra = contraRole(name);
  const byName = contra
    ? ROLE_DEFINITIONS.find((definition) => definition.role === contra)
    : nameMatches[0]?.definition;
  const definition = byName ?? byCode;
  if (!definition) {
    return { role: 'unresolved', roleLabel: JOURNAL_ROLE_LABELS.unresolved, roleBasis: 'none', category: null, normalDirection: null, vatDetail: null };
  }
  return {
    role: definition.role,
    roleLabel: definition.label,
    roleBasis: byName ? (byCode?.role === definition.role ? 'name+code' : 'name') : 'code',
    category: definition.category,
    normalDirection: definition.normal,
    vatDetail: definition.role === 'tax' ? vatDetail(compactName) : null,
  };
}
