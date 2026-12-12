import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { KnowledgeCitations } from './KnowledgeCitations';
import { useSettingStore } from '../../store/settingStore';
import type { MessageKnowledge } from '../../types';

const knowledge = (): MessageKnowledge => ({
  root: '/fixture/root',
  sources: [
    { ref: 'K1', id: 'a', path: '证据/合同.md', text: '合同原文快照', score: 0.9 },
    { ref: 'K2', id: 'b', path: '证据/补充.md', text: '补充材料快照', score: 0.8 },
  ],
  retrievedCount: 3,
  citedRefs: ['K1'],
  invalidRefs: ['K9'],
  uncovered: [{ start: 0, end: 8, text: '待核实段落' }],
});

beforeEach(() => useSettingStore.setState({ locale: 'zh' }));

describe('KnowledgeCitations', () => {
  it('展示来源快照并通过受约束 IPC 打开原文件', async () => {
    const open = vi.spyOn(window.electron, 'knowledgeOpenSource').mockResolvedValue({ ok: true });
    render(<KnowledgeCitations knowledge={knowledge()} />);
    fireEvent.click(screen.getByRole('button', { name: /\[K1\].*合同\.md/ }));
    expect(screen.getByText('合同原文快照')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '打开' }));
    expect(open).toHaveBeenCalledWith({ root: '/fixture/root', path: '证据/合同.md', action: 'open' });
    fireEvent.click(screen.getByRole('button', { name: '显示在文件夹' }));
    expect(open).toHaveBeenCalledWith({ root: '/fixture/root', path: '证据/合同.md', action: 'reveal' });
  });

  it('覆盖报告区分未采用片段、无来源段落和伪造编号', () => {
    render(<KnowledgeCitations knowledge={knowledge()} />);
    expect(screen.getByText('已引用 1/2 个片段')).toBeInTheDocument();
    expect(screen.getByText('1 个段落未标注来源，待核实')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '覆盖报告' }));
    expect(screen.getByText('待核实段落')).toBeInTheDocument();
    expect(screen.getByText(/1 个注入片段未被引用/)).toBeInTheDocument();
    expect(screen.getByText(/无效来源编号：K9/)).toBeInTheDocument();
  });
});
