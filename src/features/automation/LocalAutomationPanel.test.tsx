import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LocalAutomationPanel } from './LocalAutomationPanel';
import { useSettingStore } from '../../store/settingStore';
import type { FileTransaction } from './types';

const plan: FileTransaction = {
  id: 'tx-1', root: '/fixture', createdAt: 1, status: 'preview', operations: [],
  journal: [],
};

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  vi.spyOn(window.electron, 'automationPlan').mockResolvedValue({ ok: true, plan });
  vi.spyOn(window.electron, 'automationExecute').mockResolvedValue({ ok: true, transaction: { ...plan, status: 'completed' } });
  vi.spyOn(window.electron, 'automationList').mockResolvedValue([{ id: 'tx-1', createdAt: 1, status: 'completed', operations: [] }]);
});

describe('LocalAutomationPanel', () => {
  it('previews, executes and lists reversible transactions', async () => {
    render(<LocalAutomationPanel />);
    fireEvent.change(screen.getByLabelText('授权目录'), { target: { value: '/fixture' } });
    fireEvent.change(screen.getByLabelText('源文件 1'), { target: { value: 'a.md' } });
    fireEvent.change(screen.getByLabelText('目标文件 1'), { target: { value: 'b.md' } });
    fireEvent.click(screen.getByRole('button', { name: '预览事务' }));
    expect(await screen.findByText('执行预览')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '执行事务' }));
    expect(await screen.findByText(/事务已完成/)).toBeInTheDocument();
    expect(await screen.findByText(/tx-1/)).toBeInTheDocument();
  });
});
