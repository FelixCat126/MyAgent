import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EvaluationLabPanel } from './EvaluationLabPanel';
import { useEvaluationDraftStore } from './draftStore';
import { useModelStore } from '../../store/modelStore';
import { useSettingStore } from '../../store/settingStore';
import type { ModelConfig } from '../../types';
import type { EvaluationRunResult } from './types';

const model: ModelConfig = { id: 'a', name: '模型 A', provider: 'openai', apiUrl: 'https://example.test', modelName: 'a', isLocal: false, maxTokens: 100 };
const result: EvaluationRunResult = {
  id: 'eval1', createdAt: 1,
  cases: [{ id: 'c1', kind: 'chat', prompt: 'test', expected: { exact: 'ok' } }],
  candidates: [{ modelId: 'a', modelName: '模型 A', passRate: 1, averageLatencyMs: 100, totalCost: 0.001, currency: 'USD', totalTokens: 10, cases: [{ caseId: 'c1', status: 'pass', content: 'ok', elapsedMs: 100 }] }],
};

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  useModelStore.setState({ models: [model], activeModelId: 'a', routingRules: [], evaluationMinPassRate: 0, routingPrivacyMode: 'allow-cloud' });
  useEvaluationDraftStore.setState({ cases: result.cases, candidateIds: ['a'] });
  vi.spyOn(window.electron, 'evaluationRun').mockResolvedValue({ ok: true, taskId: 'eval1' });
  vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [{ id: 'eval1', title: '评测', kind: 'evaluation', status: 'completed', steps: [], createdAt: 1, updatedAt: 2, result }], schedules: [], connections: [] });
});

describe('EvaluationLabPanel', () => {
  it('runs a suite and publishes a routing recommendation only on confirmation', async () => {
    render(<EvaluationLabPanel />);
    fireEvent.click(screen.getByRole('button', { name: '运行评测' }));
    expect(await screen.findByText('100.0%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '应用为路由建议' }));
    expect(useModelStore.getState().routingRules[0]).toMatchObject({ id: 'evaluation:chat', preferModelId: 'a', enabled: true });
  });

  it('blocks routing publication below the configured evaluation gate', async () => {
    useModelStore.setState({ evaluationMinPassRate: 0.8 });
    const belowGate: EvaluationRunResult = { ...result, candidates: [{ ...result.candidates[0], passRate: 0.5 }] };
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [{ id: 'eval1', title: '评测', kind: 'evaluation', status: 'completed', steps: [], createdAt: 1, updatedAt: 2, result: belowGate }], schedules: [], connections: [] });
    render(<EvaluationLabPanel />);
    fireEvent.click(screen.getByRole('button', { name: '运行评测' }));
    expect(await screen.findByText('50.0%')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '应用为路由建议' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('低于发布门禁');
    expect(useModelStore.getState().routingRules).toEqual([]);
  });
});
