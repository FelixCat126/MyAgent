import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MeetingPanel } from './MeetingPanel';
import { useModelStore } from '../../store/modelStore';
import { useSettingStore } from '../../store/settingStore';
import type { ModelConfig } from '../../types';

const model: ModelConfig = { id: 'whisper', name: 'Whisper', provider: 'openai', apiUrl: 'https://example.test/v1', apiKey: 'secret', modelName: 'whisper-1', isLocal: false, maxTokens: 100 };

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  useModelStore.setState({ models: [model], activeModelId: 'whisper' });
  vi.spyOn(window.electron, 'meetingChooseAudio').mockResolvedValue('/fixture/a.m4a');
  vi.spyOn(window.electron, 'meetingTranscribe').mockResolvedValue({ ok: true, path: '/fixture/a.m4a', text: '请核对设备问题', segments: [{ start: 1, end: 2, text: '请核对设备问题' }] });
});

describe('MeetingPanel', () => {
  it('transcribes, creates action tasks and exports notes', async () => {
    const create = vi.spyOn(window.electron, 'runtimeCreateTask').mockResolvedValue({ id: 't', title: 'task', kind: 'reminder', status: 'queued', steps: [], createdAt: 1, updatedAt: 1 });
    const save = vi.spyOn(window.electron, 'saveAssistantExport').mockResolvedValue({ ok: true, path: '/fixture/notes.docx' });
    render(<MeetingPanel />);
    fireEvent.click(screen.getByRole('button', { name: '选择音频' }));
    expect(await screen.findByText('/fixture/a.m4a')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '开始转写' }));
    expect(await screen.findByDisplayValue('请核对设备问题')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /待办入任务/ }));
    expect(create).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Word' }));
    expect(save).toHaveBeenCalledOnce();
  });
});
