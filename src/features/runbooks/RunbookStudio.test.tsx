import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useModelStore } from '../../store/modelStore';
import type { ModelConfig } from '../../types';
import type { RuntimeTask, TaskKind } from '../runtime/api';
import type { RunbookCheckpoint } from './types';
import { RunbookStudio, type RunbookStudioAPI } from './RunbookStudio';

const model: ModelConfig = { id: 'm', name: '测试模型', provider: 'openai', apiUrl: 'https://example.test', apiKey: 'key', modelName: 'm', isLocal: false, maxTokens: 1000 };

function apiWith(tasks: RuntimeTask[]): RunbookStudioAPI {
  return {
    runbookRun: vi.fn(async () => ({ ok: true as const, taskId: 'run-new' })),
    runtimeGetState: vi.fn(async () => ({ tasks, schedules: [], connections: [] })),
    onRuntimeChanged: vi.fn(() => () => {}),
    runtimeCancelTask: vi.fn(async (id: string) => ({ ...tasks.find((task) => task.id === id)!, status: 'cancelled' as const })),
    runtimeRetryTask: vi.fn(async (id: string) => ({ ...tasks.find((task) => task.id === id)!, status: 'running' as const })),
    openLocalFile: vi.fn(async () => ({ ok: true })),
  };
}

beforeEach(() => {
  useModelStore.setState({ models: [model] });
});

describe('RunbookStudio', () => {
  it('edits variables and starts the selected preset with a bound real model config', async () => {
    const api = apiWith([]);
    render(<RunbookStudio api={api} />);
    fireEvent.change(screen.getByLabelText('变量 audioPath'), { target: { value: '/tmp/meeting.m4a' } });
    fireEvent.click(screen.getByRole('button', { name: '启动 Runbook' }));
    await waitFor(() => expect(api.runbookRun).toHaveBeenCalledOnce());
    const request = vi.mocked(api.runbookRun).mock.calls[0][0];
    expect(request.templateId).toBe('meeting-facts-to-report');
    expect(request.variables.audioPath).toBe('/tmp/meeting.m4a');
    expect(request.steps[0]).toMatchObject({ kind: 'meeting', modelId: 'm' });
    expect(request.models[0]).toMatchObject({ id: 'm', apiKey: 'key' });
  });

  it('shows node output and artifacts, and wires review resume and cancellation', async () => {
    const checkpoint: RunbookCheckpoint = {
      version: 1, templateId: 'test', title: '审核运行', steps: [
        { id: 'analyze', title: '分析', kind: 'model', modelId: 'm', prompt: '测试' },
        { id: 'review', title: '审核', kind: 'review', dependsOn: ['analyze'], review: { instructions: '请人工确认' } },
      ], variables: {}, models: [model], outputs: {
        analyze: { stepId: 'analyze', kind: 'model', text: '真实模型输出', data: { content: '真实模型输出' }, artifacts: [{ path: '/tmp/report.md', name: 'report.md', format: 'md', kind: 'document', sourceStepId: 'analyze', bytes: 12 }], childTaskIds: [], startedAt: 1, completedAt: 2 },
      }, completedStepIds: ['analyze'], skippedStepIds: [], failedStepIds: [], activeStepIds: [], artifacts: [], childTaskIds: {}, costs: {}, maxParallel: 2, awaitingReviewStepId: 'review',
    };
    const task: RuntimeTask = { id: 'run-1', title: 'Runbook：审核运行', kind: 'runbook' as TaskKind, status: 'awaiting_action', checkpoint: { ...checkpoint }, steps: [], createdAt: 1, updatedAt: 2 };
    const api = apiWith([task]);
    render(<RunbookStudio api={api} />);
    expect(await screen.findByTestId('runbook-output-analyze')).toHaveTextContent('真实模型输出');
    fireEvent.click(screen.getByRole('button', { name: /report\.md/ }));
    expect(api.openLocalFile).toHaveBeenCalledWith({ path: '/tmp/report.md' });
    fireEvent.click(screen.getByRole('button', { name: '批准并继续' }));
    await waitFor(() => expect(api.runtimeRetryTask).toHaveBeenCalledWith('run-1'));
    fireEvent.click(screen.getByRole('button', { name: '取消' }));
    await waitFor(() => expect(api.runtimeCancelTask).toHaveBeenCalledWith('run-1'));
  });
});
