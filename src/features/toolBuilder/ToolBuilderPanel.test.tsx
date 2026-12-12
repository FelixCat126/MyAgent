import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolBuilderPanel } from './ToolBuilderPanel';
import { useSettingStore } from '../../store/settingStore';
import type { CustomToolSpec } from '../../../electron/utils/customTools';

const tool: CustomToolSpec = { id: 't1', name: 'sum', description: 'sum', inputSchema: { type: 'object', properties: {} }, code: 'return 5', tests: [], enabled: true, createdAt: 1 };

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  vi.spyOn(window.electron, 'customToolsValidate').mockResolvedValue({ passed: true, checks: [{ name: 'sum', ok: true, detail: '通过' }] });
  vi.spyOn(window.electron, 'customToolsInstall').mockResolvedValue({ ok: true, tool });
  vi.spyOn(window.electron, 'customToolsList').mockResolvedValue([tool]);
  vi.spyOn(window.electron, 'customToolsExecute').mockResolvedValue({ ok: true, result: 5 });
});

describe('ToolBuilderPanel', () => {
  it('validates, installs and executes a custom tool', async () => {
    render(<ToolBuilderPanel />);
    fireEvent.click(screen.getByRole('button', { name: '运行检查与测试' }));
    expect(await screen.findByText('✓ sum: 通过')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '安装工具' }));
    expect(await screen.findByText('工具已安装并启用')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '执行工具' }));
    expect(await screen.findByText('5')).toBeInTheDocument();
  });
});
