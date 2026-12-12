import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ComparisonPanel } from './ComparisonPanel';
import { useChatStore } from '../../store/chatStore';
import { useModelStore } from '../../store/modelStore';
import { useSettingStore } from '../../store/settingStore';
import type { ChatSession, ModelConfig } from '../../types';

const model = (id: string): ModelConfig => ({ id, name: `模型 ${id}`, provider: 'openai', apiUrl: 'https://example.test/v1', modelName: id, isLocal: false, maxTokens: 128, pricing: { currency: 'USD', inputPerMillion: 1, outputPerMillion: 1 } });
const session = (): ChatSession => ({ id: 's1', title: '对比测试', messages: [{ id: 'u1', role: 'user', content: '原问题', model: '', timestamp: 1 }], activeLeafId: 'u1', createdAt: 1, updatedAt: 1 });

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  useModelStore.setState({ models: [model('a'), model('b')], activeModelId: 'a' });
  useChatStore.setState({ sessions: [session()], currentSessionId: 's1', activeLeafId: 'u1', loadingSessionIds: new Set(), compressingSessionIds: new Set() });
});

describe('ComparisonPanel', () => {
  it('并行展示结果、选择人工最佳并保存为分支', async () => {
    vi.spyOn(window.electron, 'callModel').mockImplementation(async (_messages, config) => ({
      content: `回答 ${config.id}`,
      usage: { inputTokens: 2, outputTokens: 3, totalTokens: 5 },
      modelId: config.id,
      modelName: config.name,
    }));
    render(<ComparisonPanel sessionId="s1" originMessages={session().messages} originDraft="同题问题" activeModelId="a" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '开始对比' }));
    expect(await screen.findByText('回答 a')).toBeInTheDocument();
    expect(await screen.findByText('回答 b')).toBeInTheDocument();
    expect(window.electron.callModel).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getAllByRole('button', { name: '设为人工最佳' })[1]);
    fireEvent.click(screen.getByRole('button', { name: '保存为对话分支' }));
    await waitFor(() => {
      const current = useChatStore.getState().sessions[0];
      expect(current.messages.filter((message) => message.role === 'assistant')).toHaveLength(2);
      expect(current.activeLeafId).toContain('assistant:b');
      expect(current.comparisons?.[0].savedAt).toEqual(expect.any(Number));
    });
  });
});
