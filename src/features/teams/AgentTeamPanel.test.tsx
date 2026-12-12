import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentTeamPanel } from './AgentTeamPanel';
import { useModelStore } from '../../store/modelStore';
import { useSettingStore } from '../../store/settingStore';
import type { ModelConfig } from '../../types';
import type { RuntimeTask } from '../runtime/api';

const model: ModelConfig = { id: 'a', name: '模型 A', provider: 'openai', apiUrl: 'https://example.test', modelName: 'a', isLocal: false, maxTokens: 100 };
const task: RuntimeTask = { id: 'team1', title: '团队任务', kind: 'team', status: 'completed', steps: [], createdAt: 1, updatedAt: 2, result: { goal: '调查', roles: [{ role: 'editor', modelId: 'a', modelName: '模型 A', status: 'completed', content: '# 最终报告', startedAt: 1, completedAt: 2 }], finalContent: '# 最终报告', costByCurrency: {} } };

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  useModelStore.setState({ models: [model], activeModelId: 'a' });
  vi.spyOn(window.electron, 'teamRun').mockResolvedValue({ ok: true, taskId: 'team1' });
  vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [task], schedules: [], connections: [] });
});

describe('AgentTeamPanel', () => {
  it('starts a team and exports the final deliverable', async () => {
    const save = vi.spyOn(window.electron, 'saveAssistantExport').mockResolvedValue({ ok: true, path: '/fixture/team.docx' });
    render(<AgentTeamPanel />);
    fireEvent.change(screen.getByLabelText('团队任务目标'), { target: { value: '调查' } });
    fireEvent.click(screen.getByRole('button', { name: '启动团队' }));
    expect(await screen.findByText('最终交付')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Word' }));
    expect(save).toHaveBeenCalledOnce();
  });
});
