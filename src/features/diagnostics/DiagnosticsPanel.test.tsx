import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiagnosticsPanel } from './DiagnosticsPanel';
import { useModelStore } from '../../store/modelStore';
import { useSettingStore } from '../../store/settingStore';
import type { ModelConfig } from '../../types';

const model: ModelConfig = { id: 'a', name: '模型 A', provider: 'openai', apiUrl: 'https://example.test/v1', apiKey: 'never-export-this', modelName: 'a', isLocal: false, maxTokens: 128 };

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  useModelStore.setState({ models: [model], activeModelId: 'a' });
  vi.restoreAllMocks();
});

describe('DiagnosticsPanel', () => {
  it('只读检查自动执行，模型诊断只在点击后运行，支持包不含模型密钥', async () => {
    const diagnose = vi.spyOn(window.electron, 'diagnoseModel').mockResolvedValue({ checkedAt: 1, checks: [{ kind: 'chat', status: 'verified', elapsedMs: 12 }] });
    const exportSupport = vi.spyOn(window.electron, 'exportDiagnosticsSupport').mockResolvedValue({ ok: true, path: '/fixture/support.zip', entries: [], warnings: [], redactions: 3 });
    render(<DiagnosticsPanel />);
    expect(await screen.findByText(/v0\.0\.0-test/)).toBeInTheDocument();
    expect(diagnose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '运行诊断' }));
    await waitFor(() => expect(diagnose).toHaveBeenCalledOnce());
    expect(await screen.findByText(/chat: verified/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '导出脱敏支持包' }));
    await waitFor(() => expect(exportSupport).toHaveBeenCalledOnce());
    const report = exportSupport.mock.calls[0][0].report;
    expect(JSON.stringify(report)).not.toContain('never-export-this');
    expect(JSON.stringify(report)).not.toContain('apiKey');
    expect(await screen.findByText(/支持包已保存/)).toBeInTheDocument();
  });
});
