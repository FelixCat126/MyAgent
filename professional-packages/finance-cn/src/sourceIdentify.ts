/**
 * Heuristic source identification for batch intake (stage 3). Given a file/sheet
 * name and header cells, propose a candidate source kind and column mapping with
 * an explicit confidence and reason. This is a PROPOSAL layer only: the user
 * must confirm kind and mapping before anything enters the authoritative
 * source.read/table.preview chain. Low-confidence or ambiguous sheets are marked
 * unidentified rather than guessed. Header aliases are structural hints, never a
 * claim about the business content of a file.
 */

export type IdentifiableKind =
  | 'invoice' | 'bank' | 'ledger' | 'accounts' | 'opening-balances' | 'vouchers' | 'fixed-assets'
  | 'prior-period-income' | 'prior-period-cash-flow';

export interface IdentifyInput {
  fileName: string;
  sheetName: string;
  /** Header cells in column order (A, B, C, ...). */
  headers: readonly string[];
}

export interface ColumnCandidate {
  /** Normalized field name expected by the engine mapping. */
  field: string;
  /** Excel column letter (A, B, ...). */
  column: string;
  /** The header text that matched. */
  header: string;
}

export interface IdentifyResult {
  /** Machine-readable outcome; reason remains the human explanation. */
  status: 'identified' | 'unrecognized' | 'ambiguous';
  kind: IdentifiableKind | null;
  /** 0..1 heuristic confidence. */
  confidence: number;
  columns: ColumnCandidate[];
  /** Missing required fields for the proposed kind. */
  missingFields: string[];
  /** Why the sheet was or was not identified. */
  reason: string;
}

/** Normalized-field → header aliases (lowercase, trimmed). */
const FIELD_ALIASES: Record<string, string[]> = {
  item: ['项目', '项目编码', '利润表项目', '报表项目', 'item'],
  code: ['项目代码', '现金流项目', '现金流编码', 'code', '项目编码'],
  invoiceNumber: ['发票号码', '发票号', 'invoice', 'invoicenumber', '发票代码'],
  amount: ['金额', '价税合计', '价税合计（元）', 'amount', '发生额', '合计金额', '总金额'],
  date: ['日期', '开票日期', '交易日期', 'date', '单据日期', '凭证日期'],
  counterparty: ['对方', '对方单位', '对手方', 'counterparty', '对方账户', '客户', '供应商', '购买方', '销售方'],
  direction: ['方向', '借贷方向', '收付方向', 'direction', '借贷'],
  accountCode: ['科目编码', '科目代码', 'accountcode', '科目编号', '账户编码'],
  accountName: ['科目名称', 'accountname', '账户名称'],
  accountCategory: ['科目类别', '类别', 'category', '科目分类'],
  normalDirection: ['余额方向', '正常方向', 'normaldirection', '方向'],
  auxiliary: ['辅助核算', '辅助', 'auxiliary'],
  voucherId: ['凭证号', '凭证编号', 'voucherid', '凭证字', '凭证id'],
  lineId: ['行号', '行id', 'lineid', '分录行号'],
  debit: ['借方', '借方金额', 'debit', '借方发生额'],
  credit: ['贷方', '贷方金额', 'credit', '贷方发生额'],
  postedEvidence: ['过账证据', '过账凭证', 'postedevidence', '过账标记', '已过账'],
  verified: ['已核验', '核验状态', '是否已核验', 'verified', '验真状态'],
  assetId: ['资产id', '资产编号', '固定资产id', '固定资产编号', 'assetid', '资产卡片id'],
  originalCost: ['期初原值', '原值', '资产原值', 'originalcost'],
  residualValue: ['残值', '预计残值', 'residualvalue'],
  inServiceMonth: ['启用月', '启用月份', 'inservicemonth'],
  usefulLifeYears: ['年限', '使用年限', '折旧年限', 'usefullifeyears'],
  openingAccumulatedDepreciation: ['期初累计折旧', 'openingaccumulateddepreciation'],
  openingNetBookValue: ['期初净值', 'openingnetbookvalue'],
  depreciationMethod: ['方法', '折旧方法', 'depreciationmethod'],
  depreciationRounding: ['舍入', '折旧舍入', 'depreciationrounding'],
  additionConvention: ['新增约定', '新增折旧约定', 'additionconvention'],
  disposalConvention: ['处置约定', '处置折旧约定', 'disposalconvention'],
  finalPeriodConvention: ['最终期', '最终期约定', 'finalperiodconvention'],
  fixedAssetAccountCode: ['固定资产科目', 'fixedassetaccountcode'],
  accumulatedDepreciationAccountCode: ['累计折旧科目', 'accumulateddepreciationaccountcode'],
  openingDebit: ['期初借方', '期初借方余额', 'openingdebit'],
  openingCredit: ['期初贷方', '期初贷方余额', 'openingcredit'],
};

interface KindRule {
  kind: IdentifiableKind;
  /** Fields that MUST be present (by alias) for this kind. */
  required: string[];
  /** Optional fields that raise confidence when present. */
  optional: string[];
  /** File/sheet name hints. */
  nameHints: string[];
}

const KIND_RULES: KindRule[] = [
  { kind: 'prior-period-income', required: ['item', 'amount'], optional: [], nameHints: ['上期利润', '比较期利润', '同期利润', '上期损益', '比较期损益'] },
  { kind: 'prior-period-cash-flow', required: ['code', 'amount'], optional: [], nameHints: ['上期现金流', '比较期现金流', '同期现金流'] },
  { kind: 'vouchers', required: ['voucherId', 'accountCode', 'debit', 'credit'], optional: ['lineId', 'date', 'postedEvidence', 'verified'], nameHints: ['凭证', 'voucher', '分录'] },
  { kind: 'accounts', required: ['accountCode', 'accountName'], optional: ['accountCategory', 'normalDirection', 'auxiliary'], nameHints: ['科目', 'account', '科目表'] },
  { kind: 'opening-balances', required: ['accountCode', 'openingDebit', 'openingCredit'], optional: [], nameHints: ['期初', 'opening', '余额表', '科目余额'] },
  { kind: 'invoice', required: ['invoiceNumber', 'amount'], optional: ['date', 'counterparty', 'direction'], nameHints: ['发票', 'invoice'] },
  { kind: 'bank', required: ['amount'], optional: ['date', 'counterparty', 'invoiceNumber', 'direction'], nameHints: ['银行', '流水', 'bank'] },
  { kind: 'ledger', required: ['amount', 'direction'], optional: ['date', 'counterparty'], nameHints: ['账簿', '明细账', 'ledger'] },
  { kind: 'fixed-assets', required: ['assetId', 'originalCost'], optional: ['residualValue', 'inServiceMonth', 'usefulLifeYears', 'openingAccumulatedDepreciation', 'openingNetBookValue', 'depreciationMethod', 'depreciationRounding', 'additionConvention', 'disposalConvention', 'finalPeriodConvention', 'fixedAssetAccountCode', 'accumulatedDepreciationAccountCode'], nameHints: ['固定资产', 'fixed', '资产卡片'] },
];

function normalizeHeader(value: string): string {
  return value.trim().toLowerCase().replace(/[\s（）()【】\[\]_\-—:：]/g, '');
}

function matchField(header: string): string | null {
  const normalized = normalizeHeader(header);
  if (!normalized) return null;
  for (const [field, aliases] of Object.entries(FIELD_ALIASES)) {
    for (const alias of aliases) {
      if (normalizeHeader(alias) === normalized) return field;
    }
  }
  return null;
}

function columnLetter(index: number): string {
  let n = index + 1;
  let letter = '';
  while (n > 0) {
    const remainder = (n - 1) % 26;
    letter = String.fromCharCode(65 + remainder) + letter;
    n = Math.floor((n - 1) / 26);
  }
  return letter;
}

export function identifySource(input: IdentifyInput): IdentifyResult {
  const { fileName, sheetName, headers } = input;
  if (!headers.length || headers.every((h) => !h.trim())) {
    return { status: 'unrecognized', kind: null, confidence: 0, columns: [], missingFields: [], reason: '表头为空，无法识别' };
  }
  // Map each header to a normalized field (first match wins per column).
  const columnFields: Array<{ field: string; column: string; header: string }> = [];
  const usedFields = new Set<string>();
  const nameText = normalizeHeader(`${fileName}${sheetName}`);
  const openingNamed = /期初|opening|余额表|科目余额/.test(nameText);
  headers.forEach((header, index) => {
    let field = matchField(header);
    // Generic 借方/贷方 are opening-balance aliases only in an explicitly opening-named sheet;
    // vouchers and other ledgers must keep their original debit/credit semantics.
    if (openingNamed) {
      const normalized = normalizeHeader(header);
      if (normalized === '借方') field = 'openingDebit';
      else if (normalized === '贷方') field = 'openingCredit';
    }
    if (field && !usedFields.has(field)) {
      usedFields.add(field);
      columnFields.push({ field, column: columnLetter(index), header });
    }
  });
  const presentFields = new Set(columnFields.map((c) => c.field));

  let best: { rule: KindRule; score: number; missing: string[] } | null = null;
  let namedPriorPeriodIncomplete: { rule: KindRule; missing: string[] } | null = null;
  let ambiguous = false;
  for (const rule of KIND_RULES) {
    const missing = rule.required.filter((field) => !presentFields.has(field));
    const requiredHit = rule.required.length - missing.length;
    const optionalHit = rule.optional.filter((field) => presentFields.has(field)).length;
    const nameHit = rule.nameHints.some((hint) => nameText.includes(normalizeHeader(hint))) ? 0.15 : 0;
    // Score: required coverage dominates; name hint and optional fields add a little.
    const coverage = rule.required.length ? requiredHit / rule.required.length : 0;
    if (nameHit > 0 && coverage < 1 && rule.kind.startsWith('prior-period-')) {
      namedPriorPeriodIncomplete = { rule, missing };
    }
    const score = coverage * 0.7 + (rule.optional.length ? (optionalHit / rule.optional.length) * 0.15 : 0) + nameHit;
    if (coverage < 1) continue; // required fields must all be present to propose the kind
    if (!best || score > best.score + 1e-9) {
      best = { rule, score, missing };
      ambiguous = false;
    } else if (best.rule.kind !== rule.kind && Math.abs(score - best.score) <= 1e-9) {
      ambiguous = true;
    }
  }

  // A clearly named comparison-period sheet must not fall back to a generic bank/invoice
  // candidate when its authoritative item/code is missing. Discovery will isolate it as missing-fields.
  if (namedPriorPeriodIncomplete) {
    const { rule, missing } = namedPriorPeriodIncomplete;
    return {
      status: 'unrecognized', kind: rule.kind, confidence: 0,
      columns: columnFields.filter((column) => rule.required.includes(column.field) || rule.optional.includes(column.field)),
      missingFields: missing,
      reason: `${rule.kind} 缺少必需字段（${missing.join('、')}），不得回退为普通业务来源`,
    };
  }

  if (!best || ambiguous) {
    return {
      status: ambiguous ? 'ambiguous' : 'unrecognized',
      kind: null, confidence: 0, columns: columnFields, missingFields: [],
      reason: ambiguous
        ? `多个来源类型的结构得分相同，需人工选择（已识别字段：${[...presentFields].join('、') || '无'}）`
        : `未匹配任何来源类型的必需字段（已识别字段：${[...presentFields].join('、') || '无'}）`,
    };
  }
  const { rule, score } = best;
  // Confidence is capped; required coverage already 1 by construction here.
  const confidence = Math.min(1, score);
  const columns = columnFields.filter((c) => rule.required.includes(c.field) || rule.optional.includes(c.field));
  return {
    status: 'identified', kind: rule.kind, confidence, columns, missingFields: [],
    reason: `命中 ${rule.kind} 必需字段（${rule.required.join('、')}）${confidence < 0.85 ? '，但置信度偏低，请人工核对' : ''}`,
  };
}
