import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalWorkbench } from './LegalWorkbench';
import { useSettingStore } from '../../store/settingStore';
import type { Message } from '../../types';

const messages: Message[] = [{ id: 'u1', role: 'user', content: '2026年4月5日，原告通知被告设备异常。', model: '', timestamp: 1 }];

beforeEach(() => useSettingStore.setState({ locale: 'zh' }));

describe('LegalWorkbench', () => {
  it('提取时间线、编辑矩阵、比较文档并导出工作底稿', async () => {
    const save = vi.spyOn(window.electron, 'saveAssistantExport').mockResolvedValue({ ok: true, path: '/fixture/legal.docx' });
    render(<LegalWorkbench sessionId="s1" originMessages={messages} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: '从当前会话提取' }));
    expect(screen.getByText('2026年4月5日')).toBeInTheDocument();
    expect(screen.getByText('原告、被告')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '证据矩阵' }));
    fireEvent.click(screen.getByLabelText('u1-fact-1 verified'));
    expect(screen.getByLabelText('u1-fact-1 verified')).toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: '版本对比' }));
    fireEvent.change(screen.getByLabelText('旧版本'), { target: { value: '第一条\n第二条' } });
    fireEvent.change(screen.getByLabelText('新版本'), { target: { value: '第一条\n第二条之二' } });
    fireEvent.click(screen.getByRole('button', { name: '比较版本' }));
    expect(screen.getByText('+1 / -1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Word' }));
    expect(save).toHaveBeenCalledOnce();
    expect(save.mock.calls[0][0].content).toContain('不构成法律意见');
    expect(save.mock.calls[0][0].content).toContain('2026年4月5日');
  });
});
