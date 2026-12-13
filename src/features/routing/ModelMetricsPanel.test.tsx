import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelMetricsPanel } from './ModelMetricsPanel';
import { buildModelMetricsCsv, filterModelExecutions } from './modelMetricsHelpers';
import type { ModelExecutionRecord } from '../../types';

const now = Date.now();
const sampleRecords: ModelExecutionRecord[] = [
  {
    id: 'exec-1',
    requestId: 'req-11111111',
    kind: 'chat',
    modelId: 'model-a',
    modelName: 'GPT-5',
    status: 'success',
    startedAt: now - 60_000,
    firstContentAt: now - 59_600,
    endedAt: now - 58_800,
    usage: { inputTokens: 1200, outputTokens: 800, totalTokens: 2000 },
    estimatedCost: 0.012,
    currency: 'USD',
  },
  {
    id: 'exec-2',
    requestId: 'req-22222222',
    kind: 'agent',
    rolePackId: 'ip-cn',
    modelId: 'model-b',
    modelName: 'Claude 4',
    status: 'success',
    startedAt: now - 10 * 24 * 60 * 60 * 1000,
    firstContentAt: now - 10 * 24 * 60 * 60 * 1000 + 500,
    endedAt: now - 10 * 24 * 60 * 60 * 1000 + 2000,
    usage: { inputTokens: 3000, outputTokens: 1500, totalTokens: 4500 },
    estimatedCost: 0.025,
    currency: 'USD',
  },
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ModelMetricsPanel cumulative Token summary, filters & CSV export', () => {
  it('aggregates global total, input, and output tokens and updates when filtering by model, time range, or rolePack', async () => {
    vi.spyOn(window.electron, 'getModelExecutions').mockResolvedValue(sampleRecords);
    render(<ModelMetricsPanel />);

    const card = await screen.findByTestId('metrics-total-tokens');
    await waitFor(() => expect(card).toHaveTextContent('6,500'));
    expect(card).toHaveTextContent('输入 4,200 · 输出 2,300');

    // Filter by model
    fireEvent.change(screen.getByLabelText('筛选模型'), { target: { value: 'model-a' } });
    expect(card).toHaveTextContent('2,000');
    expect(card).toHaveTextContent('输入 1,200 · 输出 800');

    // Reset model, filter by time range (last 7 days excludes the 10-day-old record)
    fireEvent.change(screen.getByLabelText('筛选模型'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('筛选时间'), { target: { value: '7d' } });
    expect(card).toHaveTextContent('2,000');

    // Reset time range, filter by rolePackId = ip-cn
    fireEvent.change(screen.getByLabelText('筛选时间'), { target: { value: 'all' } });
    fireEvent.change(screen.getByLabelText('筛选场景'), { target: { value: 'ip-cn' } });
    expect(card).toHaveTextContent('4,500');
    expect(card).toHaveTextContent('输入 3,000 · 输出 1,500');
  });

  it('builds a UTF-8 BOM RFC-4180 CSV with scene labels and token breakdowns', () => {
    const csv = buildModelMetricsCsv(sampleRecords, true);
    expect(csv.startsWith('\uFEFF请求ID,模型,状态,类型,场景/职业包')).toBe(true);
    expect(csv).toContain('GPT-5,success,chat,通用对话');
    expect(csv).toContain('Claude 4,success,agent,知识产权包');
    expect(csv).toContain(',3000,1500,4500,0.025000,USD,');
    expect(filterModelExecutions(sampleRecords, { rolePackId: '__general__' })).toHaveLength(1);
  });
});
