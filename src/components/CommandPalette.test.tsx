import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { CommandPalette } from './CommandPalette';
import { usePromptTemplateStore } from '../features/templates/store';
import type { PromptTemplate } from '../features/templates';
import { useChatStore } from '../store/chatStore';
import { useConnectionStore } from '../store/connectionStore';
import { useModelStore } from '../store/modelStore';
import { useSettingStore } from '../store/settingStore';

const template: PromptTemplate = {
  id: 'retired-template-command',
  name: '不应出现的模板命令',
  body: '模板正文 {name}',
  tags: [],
  favorite: false,
  variables: [{ name: 'name', required: true }],
  binding: { knowledgeMode: 'off', outputFormat: 'markdown' },
  createdAt: 1,
  updatedAt: 1,
};

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  useChatStore.setState({ sessions: [], currentSessionId: null });
  useModelStore.setState({ models: [], activeModelId: null });
  useConnectionStore.setState({ connections: [] });
  usePromptTemplateStore.setState({ builtinSeeded: true, templates: [template] });
});

describe('CommandPalette', () => {
  it('does not expose prompt templates as commands while retaining ordinary actions', () => {
    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    expect(screen.getByRole('dialog', { name: '命令面板' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /新对话/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /打开设置/ })).toBeInTheDocument();
    expect(screen.queryByText(template.name)).not.toBeInTheDocument();

    fireEvent.change(screen.getByPlaceholderText('搜索会话、模型或动作…'), {
      target: { value: template.name },
    });
    expect(screen.queryByText(template.name)).not.toBeInTheDocument();
    expect(screen.getByText('没有匹配项')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /模板变量|填写变量/ })).not.toBeInTheDocument();
  });

  it('exposes the 4 professional packs 2.0 and desktop agent quick actions with fuzzy keyword search', () => {
    render(<CommandPalette />);
    fireEvent.keyDown(window, { key: 'k', metaKey: true });

    expect(screen.getByRole('button', { name: /打开职业包工作区/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /导出当前对话为 Markdown/ })).toBeInTheDocument();

    const search = screen.getByPlaceholderText('搜索会话、模型或动作…');
    fireEvent.change(search, { target: { value: '权利要求' } });
    expect(screen.getByRole('button', { name: /知识产权全生命周期专家 2\.0/ })).toBeInTheDocument();

    fireEvent.change(search, { target: { value: '年终奖' } });
    expect(screen.getByRole('button', { name: /财税与业财一体化专家 2\.0/ })).toBeInTheDocument();

    fireEvent.change(search, { target: { value: '生存分析' } });
    expect(screen.getByRole('button', { name: /医学循证与全栈生统专家 2\.0/ })).toBeInTheDocument();

    fireEvent.change(search, { target: { value: '仲裁' } });
    expect(screen.getByRole('button', { name: /中国律师全流程专家 2\.0/ })).toBeInTheDocument();
  });
});
