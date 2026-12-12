import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResearchPanel } from './ResearchPanel';
import type { WebResearchReport } from './types';

const report: WebResearchReport = {
  id: 'research-1', goal: 'Alpha 技术', createdAt: 1, summary: '研究摘要',
  findings: [{ text: '有依据的结论', sourceRefs: ['W1'] }],
  sources: [{ ref: 'W1', requestedUrl: 'https://example.test', url: 'https://example.test', title: 'Alpha 来源', text: '正文', excerpt: '来源摘录', contentHash: 'abc', capturedAt: 1, screenshotPath: '/tmp/W1.png', domPath: '/tmp/W1.html', textPath: '/tmp/W1.txt', links: [], depth: 0, origin: 'search', warnings: [] }],
  steps: [], warnings: [], incomplete: false, synthesis: 'evidence-only',
};

beforeEach(() => {
  vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [{ id: 'research-1', title: '网页研究', kind: 'research', status: 'completed', result: report, steps: [], createdAt: 1, updatedAt: 2 }], schedules: [], connections: [] });
});

describe('ResearchPanel', () => {
  it('starts a durable research task and exposes captured source evidence', async () => {
    const run = vi.spyOn(window.electron, 'researchRun').mockResolvedValue({ ok: true, taskId: 'research-1' });
    const open = vi.spyOn(window.electron, 'openLocalFile').mockResolvedValue({ ok: true });
    render(<ResearchPanel />);
    expect(await screen.findByText('研究摘要')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('网页研究目标'), { target: { value: 'Alpha 技术' } });
    fireEvent.change(screen.getByLabelText('起始网址'), { target: { value: 'https://example.test' } });
    fireEvent.click(screen.getByRole('button', { name: '开始研究' }));
    await waitFor(() => expect(run).toHaveBeenCalledWith(expect.objectContaining({ goal: 'Alpha 技术', seedUrls: ['https://example.test'], maxPages: 6 })));
    fireEvent.click(screen.getByRole('button', { name: 'DOM' }));
    expect(open).toHaveBeenCalledWith({ path: '/tmp/W1.html' });
    expect(screen.getByRole('img', { name: 'W1 Alpha 来源' })).toHaveAttribute('src', 'local-file:///tmp/W1.png');
    expect(screen.getByText('有依据的结论')).toBeInTheDocument();
  });
});
