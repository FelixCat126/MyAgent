import Decimal from 'decimal.js';
import type { DeadlineInput, DeadlineResult, LossInput, LossItem, LossResult, LossScenario } from './types';

const NEGATIVE_KINDS = new Set(['avoided-cost', 'recovery']);

function amountOf(item: LossItem): Decimal {
  const value = new Decimal(item.amount.replace(/[,，\s]/g, ''));
  if (!value.isFinite() || value.isNegative()) throw new Error(`损失项目 ${item.label} 的金额无效`);
  return value;
}

function factorOf(item: LossItem, scenario: LossScenario['id']): Decimal {
  const raw = scenario === 'best' ? '1' : scenario === 'expected' ? item.expectedFactor ?? '1' : item.conservativeFactor ?? '0.5';
  const factor = new Decimal(raw);
  if (!factor.isFinite() || factor.isNegative() || factor.gt(1)) throw new Error(`损失项目 ${item.label} 的情景系数必须在 0–1 之间`);
  return factor;
}

function daysBetween(start: string, end: string): number {
  const startAt = Date.parse(start);
  const endAt = Date.parse(end);
  if (!Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt < startAt) throw new Error('利息起止日期无效');
  return Math.floor((endAt - startAt) / 86_400_000);
}

function scenario(input: LossInput, id: LossScenario['id'], name: string): LossScenario {
  const lines = input.items.map((item) => {
    const signed = amountOf(item).times(factorOf(item, id)).times(NEGATIVE_KINDS.has(item.kind) ? -1 : 1);
    return { label: item.label, formula: `${item.amount} × ${factorOf(item, id).toString()}${NEGATIVE_KINDS.has(item.kind) ? '（扣减）' : ''}`, amount: signed.toFixed(2) };
  });
  if (input.interest) {
    const days = daysBetween(input.interest.start, input.interest.end);
    const interest = new Decimal(input.interest.principal).times(input.interest.annualRate).times(days).div(365);
    lines.push({ label: '利息', formula: `${input.interest.principal} × ${input.interest.annualRate} × ${days}/365`, amount: interest.toFixed(2) });
  }
  const total = lines.reduce((sum, line) => sum.plus(line.amount), new Decimal(0));
  return { id, name, total: total.toFixed(2), lines };
}

export function calculateLoss(input: LossInput): LossResult {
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

export function computeDeadline(input: DeadlineInput): DeadlineResult {
  if (!Number.isInteger(input.offsetDays) || input.offsetDays < 0) throw new Error('期限天数必须是非负整数');
  if (!Number.isInteger(input.extensionDays ?? 0) || (input.extensionDays ?? 0) < 0) throw new Error('延期天数必须是非负整数');
  const start = Date.parse(input.start);
  if (!Number.isFinite(start)) throw new Error('期限开始日期无效');
  const holidays = new Set(input.holidays ?? []);
  let remaining = input.offsetDays + (input.extensionDays ?? 0);
  let cursor = new Date(start);
  while (remaining > 0) {
    cursor = new Date(cursor.getTime() + 86_400_000);
    const iso = cursor.toISOString().slice(0, 10);
    const day = cursor.getUTCDay();
    if (input.mode === 'workday' && (day === 0 || day === 6 || holidays.has(iso))) continue;
    remaining -= 1;
  }
  return {
    id: input.id,
    label: input.label,
    dueDate: cursor.toISOString().slice(0, 10),
    explanation: `${input.start} 起，经过 ${input.offsetDays} 个${input.mode === 'workday' ? '工作日' : '自然日'}${input.extensionDays ? `，另计延期 ${input.extensionDays} 天` : ''}，排除${input.mode === 'workday' ? `周末及指定节假日${holidays.size ? `（${[...holidays].join('、')}）` : ''}` : '无日期'}。仅为计算辅助，最终期限须律师复核。`,
    confirmed: false,
  };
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
