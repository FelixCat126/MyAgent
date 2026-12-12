import { addDaysToIsoDate, daysFromIsoDate, isoWeekday } from '../shared/date';
import {
  addDecimal,
  compareDecimal,
  decimalFromInteger,
  decimalToFixed,
  decimalToString,
  divideDecimal,
  isNegativeDecimal,
  multiplyDecimal,
  parseDecimal,
  ZERO_DECIMAL,
  type DecimalValue,
} from '../shared/decimal';
import type { DeadlineInput, DeadlineResult, LossInput, LossItem, LossResult, LossScenario } from './types';

const NEGATIVE_KINDS = new Set(['avoided-cost', 'recovery']);
const LOSS_ITEM_KINDS = new Set(['principal', 'interest', 'penalty', 'repair', 'price-reduction', 'legal-cost', 'lost-profit', 'avoided-cost', 'recovery']);

function amountOf(item: LossItem): DecimalValue {
  let value: DecimalValue;
  try { value = parseDecimal(item.amount); }
  catch { throw new Error(`损失项目 ${item.label} 的金额无效`); }
  if (isNegativeDecimal(value)) throw new Error(`损失项目 ${item.label} 的金额无效`);
  return value;
}

function factorOf(item: LossItem, scenario: LossScenario['id']): DecimalValue {
  const raw = scenario === 'best' ? '1' : scenario === 'expected' ? item.expectedFactor ?? '1' : item.conservativeFactor ?? '0.5';
  let factor: DecimalValue;
  try { factor = parseDecimal(raw); }
  catch { throw new Error(`损失项目 ${item.label} 的情景系数必须在 0–1 之间`); }
  if (isNegativeDecimal(factor) || compareDecimal(factor, decimalFromInteger(1)) > 0) throw new Error(`损失项目 ${item.label} 的情景系数必须在 0–1 之间`);
  return factor;
}

function daysBetween(start: string, end: string): number {
  let difference: number;
  try { difference = daysFromIsoDate(end) - daysFromIsoDate(start); }
  catch { throw new Error('利息起止日期无效'); }
  if (difference < 0) throw new Error('利息起止日期无效');
  return difference;
}

function interestDecimal(raw: string, path: 'interest.principal' | 'interest.annualRate'): DecimalValue {
  let value: DecimalValue;
  try { value = parseDecimal(raw); }
  catch { throw new Error(`${path} 必须是非负 Decimal`); }
  if (isNegativeDecimal(value)) throw new Error(`${path} 必须是非负 Decimal`);
  return value;
}

function scenario(input: LossInput, id: LossScenario['id'], name: string): LossScenario {
  const lines = input.items.map((item) => {
    const factor = factorOf(item, id);
    const signed = multiplyDecimal(amountOf(item), factor);
    if (NEGATIVE_KINDS.has(item.kind)) signed.numerator = -signed.numerator;
    return { label: item.label, formula: `${item.amount} × ${decimalToString(factor)}${NEGATIVE_KINDS.has(item.kind) ? '（扣减）' : ''}`, amount: decimalToFixed(signed, 2) };
  });
  if (input.interest) {
    const days = daysBetween(input.interest.start, input.interest.end);
    const principal = interestDecimal(input.interest.principal, 'interest.principal');
    const annualRate = interestDecimal(input.interest.annualRate, 'interest.annualRate');
    const interest = divideDecimal(
      multiplyDecimal(multiplyDecimal(principal, annualRate), decimalFromInteger(days)),
      decimalFromInteger(365),
    );
    lines.push({ label: '利息', formula: `${input.interest.principal} × ${input.interest.annualRate} × ${days}/365`, amount: decimalToFixed(interest, 2) });
  }
  const total = lines.reduce((sum, line) => addDecimal(sum, parseDecimal(line.amount)), ZERO_DECIMAL);
  return { id, name, total: decimalToFixed(total, 2), lines };
}

export function calculateLoss(input: LossInput): LossResult {
  if (!input || !Array.isArray(input.items)) throw new Error('损失项目必须是数组');
  if (typeof input.currency !== 'string' || !input.currency.trim()) throw new Error('损失币种不能为空');
  const itemIds = new Set<string>();
  for (const item of input.items) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) throw new Error('损失项目 ID 不能为空');
    if (itemIds.has(item.id)) throw new Error(`损失项目 ID 不能重复：${item.id}`);
    itemIds.add(item.id);
    if (typeof item.label !== 'string' || !item.label.trim()) throw new Error(`损失项目 ${item.id} 的名称不能为空`);
    if (!LOSS_ITEM_KINDS.has(item.kind)) throw new Error(`损失项目 ${item.label} 的类型无效`);
    if (!Array.isArray(item.evidenceIds) || item.evidenceIds.some((id) => typeof id !== 'string' || !id.trim())) throw new Error(`损失项目 ${item.label} 的 evidenceIds 无效`);
  }
  if (!input.items.length && !input.interest) throw new Error('请至少提供一个损失项目或利息计算项');
  const scenarios = [scenario(input, 'best', '最佳情景（不折减可得利益）'), scenario(input, 'expected', '预期情景（按现有证据口径）'), scenario(input, 'conservative', '保守情景（折减不确定收益）')];
  const warnings = input.items.filter((item) => !item.evidenceIds.length).map((item) => `${item.label}：缺少证据，金额只能作为待核查估算，不能直接计入确定损失。`);
  const expected = scenarios[1];
  return {
    currency: input.currency,
    total: expected.total,
    formula: '直接损失 + 利息/违约金 + 合理维权费用 − 避免的费用 − 减损及其他回收（各项另列证据）',
    scenarios,
    warnings,
  };
}

/** Single scenario selector used by pleading, reports, hearing and delivery. Legacy claims default to expected. */
export function selectLossScenario(loss: LossResult | undefined, scenarioId: LossScenario['id'] = 'expected'): LossScenario | undefined {
  return loss?.scenarios.find((scenario) => scenario.id === scenarioId);
}

export function computeDeadline(input: DeadlineInput): DeadlineResult {
  if (!Number.isInteger(input.offsetDays) || input.offsetDays < 0) throw new Error('期限天数必须是非负整数');
  if (!Number.isInteger(input.extensionDays ?? 0) || (input.extensionDays ?? 0) < 0) throw new Error('延期天数必须是非负整数');
  let cursor = input.start;
  try { daysFromIsoDate(cursor); } catch { throw new Error('期限开始日期无效'); }
  const holidays = new Set(input.holidays ?? []);
  let remaining = input.offsetDays + (input.extensionDays ?? 0);
  while (remaining > 0) {
    cursor = addDaysToIsoDate(cursor, 1);
    const day = isoWeekday(cursor);
    if (input.mode === 'workday' && (day === 0 || day === 6 || holidays.has(cursor))) continue;
    remaining -= 1;
  }
  return {
    id: input.id,
    label: input.label,
    dueDate: cursor,
    explanation: `${input.start} 起，经过 ${input.offsetDays} 个${input.mode === 'workday' ? '工作日' : '自然日'}${input.extensionDays ? `，另计延期 ${input.extensionDays} 天` : ''}，排除${input.mode === 'workday' ? `周末及指定节假日${holidays.size ? `（${[...holidays].join('、')}）` : ''}` : '无日期'}。仅为计算辅助，最终期限须律师复核。`,
    confirmed: false,
  };
}

/** Batch entry used by the post-decision ledger; every result still requires lawyer confirmation. */
export function computePostDecisionDeadlines(inputs: readonly DeadlineInput[]): DeadlineResult[] {
  return inputs.map((input) => computeDeadline(input));
}

export function lossToMarkdown(result: LossResult): string {
  const lines = ['# 损失计算明细', '', `> ${result.formula}`, ''];
  for (const scenario of result.scenarios) {
    lines.push(`## ${scenario.name}`, '', `**合计：${scenario.total} ${result.currency}**`, '');
    for (const line of scenario.lines) lines.push(`- ${line.label}：${line.formula} = ${line.amount} ${result.currency}`);
    lines.push('');
  }
  if (result.warnings.length) lines.push('## 待核查', ...result.warnings.map((warning) => `- ${warning}`));
  return lines.join('\n');
}

export const LEGAL_PRO_DEMO_LOSS: LossInput = {
  currency: 'CNY',
  items: [
    { id: 'repair', label: '设备维修费', kind: 'repair', amount: '20000', evidenceIds: ['evidence-repair-invoice'], explanation: '维修发票与维修记录载明实际修复费用。' },
    { id: 'lost-profit', label: '停产可得利益', kind: 'lost-profit', amount: '5000', evidenceIds: ['evidence-existing-orders'], explanation: '依据已有订单与历史毛利测算，仍需核查可预见性。', expectedFactor: '0.5', conservativeFactor: '0' },
    { id: 'legal-cost', label: '合理保全支出', kind: 'legal-cost', amount: '1000', evidenceIds: ['evidence-preservation-fee'], explanation: '证据保全合理支出。' },
    { id: 'saved-freight', label: '避免的原定运输费', kind: 'avoided-cost', amount: '2000', evidenceIds: ['evidence-freight-quote'], explanation: '因未继续履行节省的原定运输费，应予扣减。' },
    { id: 'insurance', label: '保险赔付', kind: 'recovery', amount: '3000', evidenceIds: ['evidence-insurance-payment'], explanation: '已收到保险赔付，避免重复受偿。' },
  ],
  interest: { principal: '100000', annualRate: '0.0345', start: '2026-04-01', end: '2026-04-11' },
};

export const LEGAL_PRO_DEMO_DEADLINE: DeadlineInput = {
  id: 'evidence-deadline', label: '举证期限计算示例', start: '2026-04-03', offsetDays: 10, mode: 'workday', holidays: ['2026-04-06'], extensionDays: 1,
};
