import type { JournalAuditRuleCategory, JournalAuditSeverity, JournalRuleDefinition } from './types';

const BOOKKEEPING = '借贷记账法记账规则：有借必有贷、借贷必相等；会计恒等式“资产 = 负债 + 所有者权益”。';
const VOUCHER_FORM = '《会计基础工作规范》关于记账凭证内容的要求：填制日期、凭证编号、经济业务摘要、会计科目和金额等基本内容。';
const ACCRUAL = '《企业会计准则——基本准则》第九条：企业应当以权责发生制为基础进行会计确认、计量和报告；交易或事项应记入其所属会计期间。';
const CHART = '凭证使用的会计科目应与企业会计科目表一致，并记至最末级明细科目。';
const PROFIT = '《企业会计准则——应用指南》“本年利润”科目：仅用于期末结转损益类科目以及将净利润结转至“利润分配”，不与资产、负债类科目直接对应。';
const CLOSING = '账结法下，期末将损益类科目结转至“本年利润”后，损益类科目应无余额；表结法下年内保留余额、年末一次结转。';
const VAT = '一般纳税人应在“应交税费——应交增值税”下分设“进项税额”“销项税额”“进项税额转出”等专栏；销售货物或服务确认收入时同步确认销项税额，取得扣税凭证的购进同步确认进项税额。免税、简易计税、不征税收入及取得普通发票等情形不适用本提示。';
const FIXED_ASSET = '《企业会计准则第4号——固定资产》及应用指南：计提折旧贷记“累计折旧”；固定资产出售、报废、毁损通过“固定资产清理”核算。';
const BAD_DEBT = '《企业会计准则第22号——金融工具确认和计量》预期信用损失法（备抵法）：计提坏账借记“信用减值损失”、贷记“坏账准备”；实际核销坏账时冲减“坏账准备”。';
const NO_OFFSET = '财务报表项目不得相互抵销（企业会计准则关于财务报表列报的一般原则）；收入与成本应分别全额核算。';
const CASH_RULE = '《现金管理暂行条例》：现金结算起点为 1000 元，超过起点的支出原则上应通过银行转账；工资、津贴、个人劳务报酬、差旅费等现金使用范围不以此为限。';
const DIRECTION = '资产类科目正常余额在借方，负债及所有者权益类在贷方，收入类在贷方，费用成本类在借方；累计折旧、坏账准备等备抵科目正常余额在贷方。余额方向相反通常意味着重分类、冲销过度或记账错误。';
const RECLASSIFY = '财务报表列报要求：应收账款明细科目期末为贷方余额的，应重分类至预收款项/合同负债；应付账款明细科目期末为借方余额的，应重分类至预付款项。';
const DUPLICATE = '同一经济业务不得重复入账；日期、科目、方向、金额及辅助信息完全一致的多条记录可能为重复录入，须对照原始凭证核实。';
const DIAGNOSIS = '错账查找的除2法与除9法：差额能被 2 整除时可能为某行借贷方向记反；差额能被 9 整除时可能为数字移位或相邻两位颠倒。诊断仅为线索，须对照原始凭证确认。';

/** 规则目录随结果公开：使用者可以看到每条发现到底依据什么、检查了什么。 */
export const JOURNAL_RULES: readonly JournalRuleDefinition[] = [
  { id: 'JRN-ROW-INVALID', category: 'completeness', severity: 'error', title: '凭证行要素缺失或无法解析', description: '凭证号、科目、日期缺失，或金额、方向单元格无法解析为确定的十进制金额。', basis: VOUCHER_FORM, suggestion: '对照原始凭证补齐要素后重新检查；无法解析的行不参与借贷平衡计算。' },
  { id: 'JRN-LINE-DUPLICATE', category: 'completeness', severity: 'error', title: '同一凭证行号重复', description: '同一凭证号下出现两行及以上相同行号。', basis: VOUCHER_FORM, suggestion: '核对是否重复导入或行号错乱，修正行号后重新检查。' },
  { id: 'JRN-LINE-BOTH-SIDES', category: 'arithmetic', severity: 'error', title: '同一行借贷双方同时有金额', description: '同一分录行的借方、贷方单元格同时为非零金额。', basis: BOOKKEEPING, suggestion: '一行只能记借方或贷方一侧；若为两笔业务应拆行，并确认净额是否正确。' },
  { id: 'JRN-LINE-ZERO', category: 'completeness', severity: 'warning', title: '零金额分录行', description: '分录行借贷金额均为零。', basis: VOUCHER_FORM, suggestion: '删除无意义的占位行，或确认是否漏填金额。' },
  { id: 'JRN-NEGATIVE-AMOUNT', category: 'arithmetic', severity: 'info', title: '红字（负数）金额', description: '借方或贷方单元格为负数，按红字冲销处理并保留符号参与计算。', basis: BOOKKEEPING, suggestion: '确认红字冲销所对应的原分录及冲销凭证号，红字金额应与原分录一致。' },
  { id: 'JRN-AMOUNT-PRECISION', category: 'arithmetic', severity: 'warning', title: '数值型金额含浮点尾差', description: '数值型金额单元格的小数位超过两位且差异在百万分之一以内，按分披露折算后参与检查。', basis: '金额应以十进制文本精确到分；公式浮点结果可能带尾差。', suggestion: '将金额列改为 ROUND 到两位的文本或数值，避免浮点尾差进入账簿。' },
  { id: 'JRN-FORMULA-CELL', category: 'completeness', severity: 'info', title: '金额单元格为公式缓存值', description: '金额或日期单元格含公式，按当前缓存结果检查。', basis: VOUCHER_FORM, suggestion: '重新计算工作簿并确认公式结果与原始凭证一致。' },
  { id: 'VOUCHER-UNBALANCED', category: 'arithmetic', severity: 'error', title: '借贷不平', description: '同一凭证的借方合计与贷方合计不相等，并附除2法、除9法等差错诊断线索。', basis: `${BOOKKEEPING}${DIAGNOSIS}`, suggestion: '按诊断线索对照原始凭证定位差错行；更正分录仅为建议，不自动过账。' },
  { id: 'VOUCHER-ONE-SIDED', category: 'arithmetic', severity: 'error', title: '整侧漏记', description: '凭证只有借方行或只有贷方行，另一侧合计为零。', basis: BOOKKEEPING, suggestion: '补记漏记的一侧；对方科目须依据原始凭证确认。' },
  { id: 'TRIAL-BALANCE-BROKEN', category: 'arithmetic', severity: 'error', title: '全部凭证借贷发生额合计不等', description: '全部有效分录行的借方发生额合计与贷方发生额合计不相等。', basis: BOOKKEEPING, suggestion: '先更正各张不平凭证，合计自然平衡。' },
  { id: 'VOUCHER-DATE-CONFLICT', category: 'completeness', severity: 'error', title: '同一凭证日期不一致', description: '同一凭证号下各分录行出现两个及以上不同日期。', basis: VOUCHER_FORM, suggestion: '同一凭证各行应使用同一记账日期。' },
  { id: 'VOUCHER-DATE-OUT-OF-PERIOD', category: 'period', severity: 'error', title: '日期不在检查期间', description: '凭证日期早于期间开始或晚于期间结束。', basis: ACCRUAL, suggestion: '确认是否跨期入账；属本期业务的更正日期，属其他期间的移出本期。' },
  { id: 'VOUCHER-SEQUENCE-DATE', category: 'period', severity: 'info', title: '凭证编号与日期顺序倒置', description: '同一凭证字下编号较大的凭证日期早于编号较小的凭证。', basis: VOUCHER_FORM, suggestion: '核对凭证编号与记账日期，确认是否补录或插号。' },
  { id: 'CHART-ROW-INVALID', category: 'account', severity: 'warning', title: '科目表行无法使用', description: '科目表行缺少科目编码或名称，或类别、方向无法识别。', basis: CHART, suggestion: '修正科目表后重新检查；无法使用的科目行不参与科目类规则。' },
  { id: 'CHART-DUPLICATE-CODE', category: 'account', severity: 'warning', title: '科目表编码重复', description: '科目表中同一科目编码出现多次。', basis: CHART, suggestion: '保留唯一编码；重复编码会导致科目解析不确定。' },
  { id: 'ACCOUNT-UNKNOWN', category: 'account', severity: 'error', title: '科目不在科目表', description: '凭证使用了科目表中不存在的科目编码。', basis: CHART, suggestion: '在科目表中补充该科目，或将凭证改记为正确的现有科目。' },
  { id: 'ACCOUNT-NON-LEAF', category: 'account', severity: 'warning', title: '非末级科目入账', description: '凭证记入了存在下级科目的上级科目。', basis: CHART, suggestion: '改记至最末级明细科目。' },
  { id: 'ACCOUNT-NAME-MISMATCH', category: 'account', severity: 'warning', title: '凭证科目名称与科目表不一致', description: '凭证行填写的科目名称与科目表中同编码的名称不一致。', basis: CHART, suggestion: '以科目表为准更正名称，或确认凭证是否选错了科目。' },
  { id: 'CURRENT-YEAR-PROFIT-MISUSE', category: 'account', severity: 'error', title: '本年利润与损益类以外科目直接对应', description: '含“本年利润”的凭证中出现了资产、负债等非损益类且非“利润分配”的科目。', basis: PROFIT, suggestion: '本年利润只与损益类科目或“利润分配”对应；请更正对方科目。' },
  { id: 'PL-CLOSING-INCOMPLETE', category: 'closing', severity: 'warning', title: '损益结转后仍有余额', description: '期间内已有损益结转分录，但某些损益类科目在结转后余额不为零。', basis: CLOSING, suggestion: '按建议补结转差额，或确认该科目不参与期末结转的原因。' },
  { id: 'VAT-SUBACCOUNT-DIRECTION', category: 'tax', severity: 'warning', title: '增值税明细科目方向异常', description: '“进项税额”出现在贷方，或无收入冲减对应的“销项税额”出现在借方。', basis: VAT, suggestion: '进项税额转出应通过“进项税额转出”专栏；销售退回冲减销项税额应有对应的收入冲减。' },
  { id: 'OUTPUT-VAT-MISSING', category: 'tax', severity: 'info', title: '疑似未计销项税额', description: '凭证贷记收入类科目，但没有任何应交税费科目。', basis: VAT, suggestion: '如适用一般计税，应补记“应交税费——应交增值税（销项税额）”；免税等情形可忽略。' },
  { id: 'INPUT-VAT-MISSING', category: 'tax', severity: 'info', title: '疑似未计进项税额', description: '凭证借记存货、固定资产、无形资产或成本类科目，对方为应付款项或货币资金，但没有任何应交税费科目。', basis: VAT, suggestion: '如取得增值税专用发票等扣税凭证，应确认并借记“应交税费——应交增值税（进项税额）”。' },
  { id: 'DEPRECIATION-CREDIT-ASSET', category: 'pattern', severity: 'warning', title: '费用/成本直接对应固定资产贷方', description: '凭证借记费用或成本类科目并直接贷记固定资产，且无固定资产清理科目。', basis: FIXED_ASSET, suggestion: '计提折旧应贷记“累计折旧”；处置固定资产应通过“固定资产清理”。' },
  { id: 'DISPOSAL-SKIPS-CLEARING', category: 'pattern', severity: 'warning', title: '固定资产处置未通过固定资产清理', description: '凭证贷记固定资产，对方不是固定资产清理或累计折旧。', basis: FIXED_ASSET, suggestion: '出售、报废、毁损固定资产应先转入“固定资产清理”，再结转清理净损益。' },
  { id: 'BAD-DEBT-DIRECT-WRITEOFF', category: 'pattern', severity: 'warning', title: '坏账核销未通过坏账准备', description: '凭证贷记应收款项并借记费用或减值损失，没有坏账准备科目。', basis: BAD_DEBT, suggestion: '备抵法下核销坏账应借记“坏账准备”；若尚未计提，应先计提再核销。' },
  { id: 'REVENUE-COST-OFFSET', category: 'pattern', severity: 'info', title: '收入与成本直接对冲', description: '凭证仅由收入类与成本类科目组成，借记收入、贷记成本。', basis: NO_OFFSET, suggestion: '收入与成本应分别全额核算，不应以净额相互冲抵。' },
  { id: 'CASH-ABOVE-SETTLEMENT-THRESHOLD', category: 'control', severity: 'info', title: '库存现金付出超过结算起点', description: '库存现金贷方发生额超过 1000 元的现金结算起点。', basis: CASH_RULE, suggestion: '确认属于工资、津贴、个人劳务报酬、差旅费等现金使用范围，否则应通过银行转账。' },
  { id: 'OPENING-UNBALANCED', category: 'balance', severity: 'error', title: '期初借贷合计不平', description: '期初余额表的借方合计与贷方合计不相等。', basis: BOOKKEEPING, suggestion: '先更正期初余额表，再进行余额方向检查。' },
  { id: 'BALANCE-NEGATIVE-CASH', category: 'balance', severity: 'error', title: '库存现金出现贷方余额', description: '库存现金期末余额在贷方（赤字）。', basis: `${DIRECTION}库存现金不得透支。`, suggestion: '检查是否漏记现金收入、多记现金支出或记账日期错误。' },
  { id: 'BALANCE-NEGATIVE-BANK', category: 'balance', severity: 'warning', title: '银行存款出现贷方余额', description: '银行存款类科目期末余额在贷方。', basis: DIRECTION, suggestion: '核对是否存在未达账项、漏记收款或银行透支安排。' },
  { id: 'BALANCE-RUNNING-NEGATIVE', category: 'balance', severity: 'warning', title: '期间内货币资金余额方向异常', description: '按日期顺序滚动计算，货币资金科目在期间内某一日出现与正常方向相反的余额，即使期末余额正常。', basis: DIRECTION, suggestion: '核对漏记的收入、错误的记账日期或先付后收的挂账。' },
  { id: 'BALANCE-DIRECTION-ABNORMAL', category: 'balance', severity: 'info', title: '科目期末余额方向与正常方向相反', description: '科目期末余额方向与科目表（或角色）确定的正常余额方向相反。', basis: DIRECTION, suggestion: '确认是否需要重分类列报，或存在冲销过度、科目使用错误。' },
  { id: 'COUNTERPARTY-RECLASSIFICATION', category: 'balance', severity: 'info', title: '往来单位余额需重分类', description: '应收类科目按往来单位计算的余额在贷方，或应付类科目按往来单位计算的余额在借方。', basis: RECLASSIFY, suggestion: '编制报表时分别按明细重分类列示，不调整总账。' },
  { id: 'DUPLICATE-VOUCHER', category: 'duplicate', severity: 'warning', title: '整笔凭证重复', description: '两张及以上凭证的日期和全部分录行（科目、方向、金额、辅助信息）完全相同。', basis: DUPLICATE, suggestion: '核实后对重复凭证做红字冲销；建议更正分录仅供参考。' },
  { id: 'DUPLICATE-ENTRY', category: 'duplicate', severity: 'warning', title: '疑似重复入账', description: '不同凭证中出现日期、科目、方向、金额及辅助信息完全相同的分录行。', basis: DUPLICATE, suggestion: '对照原始凭证核实是否重复录入。' },
  { id: 'REPEATED-LINE-IN-VOUCHER', category: 'duplicate', severity: 'info', title: '同一凭证内同科目同方向多行', description: '同一凭证内出现科目、方向、金额及辅助信息完全相同的多行。', basis: DUPLICATE, suggestion: '确认是否重复录入；不同明细应在辅助核算中区分。' },
];

export const JOURNAL_SEVERITY_LABELS: Readonly<Record<JournalAuditSeverity, string>> = { error: '差错', warning: '疑似', info: '提示' };
export const JOURNAL_CATEGORY_LABELS: Readonly<Record<JournalAuditRuleCategory, string>> = {
  arithmetic: '借贷平衡', completeness: '要素完整', account: '科目使用', balance: '余额方向', duplicate: '重复入账',
  period: '期间归属', closing: '损益结转', tax: '税费处理', pattern: '业务模式', control: '资金管理',
};

const RULE_INDEX = new Map(JOURNAL_RULES.map((rule) => [rule.id, rule] as const));

export function journalRule(ruleId: string): JournalRuleDefinition {
  const rule = RULE_INDEX.get(ruleId);
  if (!rule) throw new Error(`未知的分录检查规则：${ruleId}`);
  return rule;
}

export const JOURNAL_RULE_IDS: readonly string[] = JOURNAL_RULES.map((rule) => rule.id);
export const JOURNAL_AUDIT_BOUNDARY = '分录差错检查是依据所提供凭证、科目表和期初余额的确定性规则结果，供人工复核参考；不表示已审阅全部账簿，不构成审计意见、鉴证结论或税务判断，不自动更正、过账或写回账簿。';
