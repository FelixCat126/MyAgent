import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelMetricsPanel } from './ModelMetricsPanel';
import type { ModelExecutionRecord } from '../../types';

const sampleRecords: ModelExecutionRecord[] = [
  {
    id: 'exec-1',
    requestId: 'req-11111111',
    kind: 'chat',
    modelId: 'model-a',
    modelName: 'GPT-5',
    status: 'success',
    startedAt: 1_700_000_000_000,
    firstContentAt: 1_700_000_000_400,
    endedAt: 1_700_000_001_200,
    usage: { inputTokens: 1200, outputTokens: 800, totalTokens: 2000 },
    estimatedCost: 0.012,
    currency: 'USD',
  },
  {
    id: 'exec-2',
    requestId: 'req-22222222',
    kind: 'agent',
    modelId: 'model-b',
    modelName: 'Claude 4',
    status: 'success',
    startedAt: 1_700_000_010_000,
    firstContentAt: 1_700_000_010_500,
    endedAt: 1_700_000_012_000,
    usage: { inputTokens: 3000, outputTokens: 1500, totalTokens: 4500 },
    estimatedCost: 0.025,
    currency: 'USD',
  },
];

afterEach(() => {
  vi.restoreAllMocks();
});

describe('ModelMetricsPanel cumulative Token summary', () => {
  it('aggregates global total, input, and output tokens and updates when filtering by model', async () => {
    vi.spyOn(window.electron, 'getModelExecutions').mockResolvedValue(sampleRecords);
    render(<ModelMetricsPanel />);

    const card = await screen.findByTestId('metrics-total-tokens');
    await waitFor(() => expect(card).toHaveTextContent('6,500'));
    expect(card).toHaveTextContent('输入 4,200 · 输出 2,300');

    fireEvent.change(screen.getByLabelText('筛选模型'), { target: { value: 'model-a' } });
    expect(card).toHaveTextContent('2,000');
    expect(card).toHaveTextContent('输入 1,200 · 输出 800');
  });
});
