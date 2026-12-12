import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { InvestigationPanel } from './InvestigationPanel';
import { useKnowledgeStore } from '../../store/knowledgeStore';
import { useWorkspaceStore } from '../../store/workspaceStore';
import { useModelStore } from '../../store/modelStore';
import { useSettingStore } from '../../store/settingStore';
import type { InvestigationReport } from './report';

const report: InvestigationReport = {
  goal: '首次异议', createdAt: 1,
  questions: [{ id: 'q1', question: '首次异议时间', query: '质量', status: 'answered', facts: [{ text: '2026年4月5日', sourceRef: 'K1', support: 'support', excerpt: '原文' }] }],
  sources: [{ ref: 'K1', id: 'a', path: 'a.md', text: '原文' }],
  uncovered: [], conflicts: [{ text: '双方日期不同', sourceRef: 'K1', support: 'contradict', excerpt: '原文' }],
};

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  useWorkspaceStore.setState({ rootPath: '/fixture' });
  useKnowledgeStore.setState({ getEmbedConfigForIpc: () => ({ provider: 'ollama', baseUrl: 'http://localhost', model: 'embed' }) });
  useModelStore.setState({ models: [], activeModelId: null });
});

describe('InvestigationPanel', () => {
  it('runs an investigation and exports the report', async () => {
    vi.spyOn(window.electron, 'investigationRun').mockResolvedValue({ ok: true, report });
    const save = vi.spyOn(window.electron, 'saveAssistantExport').mockResolvedValue({ ok: true, path: '/fixture/report.docx' });
    render(<InvestigationPanel />);
    fireEvent.change(screen.getByLabelText('调查目标'), { target: { value: '首次异议' } });
    fireEvent.click(screen.getByRole('button', { name: '开始调查' }));
    expect(await screen.findByText('首次异议时间')).toBeInTheDocument();
    expect(screen.getByText((_, element) => element?.textContent === '双方日期不同 [K1]')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Word' }));
    expect(save).toHaveBeenCalledOnce();
  });
});
