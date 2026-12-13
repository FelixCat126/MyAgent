import type { ModelExecutionRecord } from '../../types';
import { packDisplayName } from '../entitlement/packPolicy';

export type MetricsTimeRange = 'all' | 'today' | '7d' | '30d';

export interface MetricsFilterCriteria {
  modelId?: string;
  rolePackId?: string;
  timeRange?: MetricsTimeRange;
  now?: number;
}

export interface TokenUsageTotals {
  total: number;
  input: number;
  output: number;
  hasTotal: boolean;
  hasBreakdown: boolean;
}

export function formatTokenCount(value: number): string {
  return Math.round(value).toLocaleString();
}

export function recordTotalTokens(record: ModelExecutionRecord): number | undefined {
  const usage = record.usage;
  if (!usage) return undefined;
  if (typeof usage.totalTokens === 'number' && Number.isFinite(usage.totalTokens)) return usage.totalTokens;
  const hasInput = typeof usage.inputTokens === 'number' && Number.isFinite(usage.inputTokens);
  const hasOutput = typeof usage.outputTokens === 'number' && Number.isFinite(usage.outputTokens);
  if (hasInput || hasOutput) return (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
  return undefined;
}

export function recordTokenCell(record: ModelExecutionRecord, zh: boolean): string {
  const total = recordTotalTokens(record);
  if (total === undefined) return '—';
  const input = typeof record.usage?.inputTokens === 'number' ? record.usage.inputTokens : undefined;
  const output = typeof record.usage?.outputTokens === 'number' ? record.usage.outputTokens : undefined;
  if (input !== undefined && output !== undefined) {
    return zh
      ? `${formatTokenCount(total)}（入 ${formatTokenCount(input)} / 出 ${formatTokenCount(output)}）`
      : `${formatTokenCount(total)} (in ${formatTokenCount(input)} / out ${formatTokenCount(output)})`;
  }
  return formatTokenCount(total);
}

export function timeRangeCutoff(range: MetricsTimeRange, now = Date.now()): number | undefined {
  if (range === 'all') return undefined;
  if (range === 'today') {
    const d = new Date(now);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  }
  const days = range === '7d' ? 7 : 30;
  return now - days * 24 * 60 * 60 * 1000;
}

export function filterModelExecutions(
  records: readonly ModelExecutionRecord[],
  criteria: MetricsFilterCriteria,
): ModelExecutionRecord[] {
  const cutoff = criteria.timeRange ? timeRangeCutoff(criteria.timeRange, criteria.now) : undefined;
  return records.filter((record) => {
    if (criteria.modelId && record.modelId !== criteria.modelId) return false;
    if (criteria.rolePackId === '__general__' && record.rolePackId) return false;
    if (criteria.rolePackId && criteria.rolePackId !== '__general__' && record.rolePackId !== criteria.rolePackId) return false;
    if (cutoff !== undefined && record.startedAt < cutoff) return false;
    return true;
  });
}

export function summarizeTokenUsage(records: readonly ModelExecutionRecord[]): TokenUsageTotals {
  let total = 0;
  let input = 0;
  let output = 0;
  let hasTotal = false;
  let hasBreakdown = false;
  for (const record of records) {
    const recTotal = recordTotalTokens(record);
    if (recTotal !== undefined) {
      total += recTotal;
      hasTotal = true;
    }
    if (typeof record.usage?.inputTokens === 'number' && Number.isFinite(record.usage.inputTokens)) {
      input += record.usage.inputTokens;
      hasBreakdown = true;
    }
    if (typeof record.usage?.outputTokens === 'number' && Number.isFinite(record.usage.outputTokens)) {
      output += record.usage.outputTokens;
      hasBreakdown = true;
    }
  }
  return { total, input, output, hasTotal, hasBreakdown };
}

function csvCell(value: unknown): string {
  const text = value === undefined || value === null ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function rolePackSceneLabel(rolePackId: string | undefined, zh: boolean): string {
  if (!rolePackId) return zh ? '通用对话' : 'General chat';
  return packDisplayName(rolePackId);
}

/** Formats model execution metrics as a UTF-8 BOM RFC-4180 CSV string for spreadsheet billing review. */
export function buildModelMetricsCsv(records: readonly ModelExecutionRecord[], zh: boolean): string {
  const headers = zh
    ? ['请求ID', '模型', '状态', '类型', '场景/职业包', 'TTFT(ms)', '总耗时(ms)', '输入Token', '输出Token', '总Token', '估算费用', '币种', '时间']
    : ['Request ID', 'Model', 'Status', 'Kind', 'Scene/Pack', 'TTFT (ms)', 'Duration (ms)', 'Input Tokens', 'Output Tokens', 'Total Tokens', 'Estimated Cost', 'Currency', 'Time'];
  const lines = [headers.map(csvCell).join(',')];
  for (const record of records) {
    const ttft = record.firstContentAt ? Math.max(0, record.firstContentAt - record.startedAt) : '';
    const dur = record.endedAt ? Math.max(0, record.endedAt - record.startedAt) : '';
    const total = recordTotalTokens(record) ?? '';
    lines.push([
      record.requestId,
      record.modelName,
      record.errorKind ? `${record.status} (${record.errorKind})` : record.status,
      record.kind,
      rolePackSceneLabel(record.rolePackId, zh),
      ttft,
      dur,
      record.usage?.inputTokens ?? '',
      record.usage?.outputTokens ?? '',
      total,
      typeof record.estimatedCost === 'number' ? record.estimatedCost.toFixed(6) : '',
      record.currency ?? '',
      new Date(record.startedAt).toISOString(),
    ].map(csvCell).join(','));
  }
  return `\uFEFF${lines.join('\n')}\n`;
}
