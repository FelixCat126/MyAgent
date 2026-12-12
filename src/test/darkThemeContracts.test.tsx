import React from 'react';
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { WorkflowStepsEditor } from '../features/workflows/WorkflowStepsEditor';
import { WorkflowStudio } from '../features/workflows/WorkflowStudio';
import { LegalWorkbench } from '../features/legal/LegalWorkbench';
import RuntimePanel from '../features/runtime/RuntimePanel';
import { useModelStore } from '../store/modelStore';
import { usePromptTemplateStore } from '../features/templates/store';
import { useSettingStore } from '../store/settingStore';
import type { ModelConfig } from '../types';
import fs from 'node:fs';

const model: ModelConfig = { id: 'a', name: '模型 A', provider: 'openai', apiUrl: 'https://example.test', modelName: 'a', isLocal: false, maxTokens: 100 };

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh', theme: 'dark' });
  useModelStore.setState({ models: [model], activeModelId: 'a' });
  usePromptTemplateStore.setState({
    builtinSeeded: true,
    templates: [{ id: 'w', name: '工作流', body: '测试', tags: [], favorite: false, variables: [], binding: { knowledgeMode: 'off', outputFormat: 'markdown' }, steps: [{ id: 's', title: '模型步骤', kind: 'model', modelId: 'a', prompt: '测试' }], createdAt: 1, updatedAt: 1 }],
  });
});

describe('dark theme contracts', () => {
  it('工作流辅助文字具有明确的深色对比色', () => {
    render(<WorkflowStudio />);
    expect(screen.getByText(/模型调用:/)).toHaveClass('dark:text-slate-400');
    render(<WorkflowStepsEditor steps={[{ id: 's', title: '步骤', kind: 'model', modelId: 'a' }]} models={[model]} onChange={() => {}} />);
    expect(screen.getByText(/支持 model \/ compare/)).toHaveClass('dark:text-slate-500');
  });

  it('律师工作台副标题具有明确的深色对比色', () => {
    render(<LegalWorkbench sessionId="s" originMessages={[]} onClose={() => {}} />);
    expect(screen.getByText('本地整理事实、来源与版本差异，不作法律判断。')).toHaveClass('dark:text-slate-400');
  });

  it('全局深色选择器覆盖 Electron 根节点，对比输入与候选卡片显式声明文字色', () => {
    const css = fs.readFileSync('/Users/Felix/workstudio/myagent/src/index.css', 'utf8');
    expect(css).toContain('body:has(.dark)');
    expect(css).not.toContain('.dark body');
    const comparison = fs.readFileSync('/Users/Felix/workstudio/myagent/src/features/compare/ComparisonPanel.tsx', 'utf8');
    expect(comparison).toContain('dark:bg-slate-900 dark:text-slate-100');
    expect(comparison).toContain('dark:bg-slate-900/50 dark:text-slate-100');
  });

  it('深色按钮采用低亮度普通态与克制选中态', () => {
    render(<RuntimePanel />);
    expect(screen.getByRole('button', { name: '任务与计划' })).toHaveClass('dark:bg-slate-800/60', 'dark:text-slate-300', 'dark:bg-cyan-950/40', 'dark:text-cyan-100');
    render(<LegalWorkbench sessionId="s" originMessages={[]} onClose={() => {}} />);
    expect(screen.getByRole('button', { name: '事实时间线' })).toHaveClass('dark:bg-cyan-950/40', 'dark:text-cyan-100');
    expect(screen.getByRole('button', { name: 'Word' })).toHaveClass('dark:bg-slate-800/60', 'dark:text-slate-300');
  });

  it('primary-950 色阶存在，候选卡片不会回退为白底', () => {
    const config = fs.readFileSync('/Users/Felix/workstudio/myagent/tailwind.config.js', 'utf8');
    expect(config).toContain("950: '#042f2e'");
    const comparison = fs.readFileSync('/Users/Felix/workstudio/myagent/src/features/compare/ComparisonPanel.tsx', 'utf8');
    expect(comparison).toContain('dark:bg-primary-950/40');
  });
});
