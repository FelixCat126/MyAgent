import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useSettingStore } from '../../store/settingStore';
import { buildRedlineReport } from './engine';
import { redlineFixtureDocument } from './fixtures';
import { RedlinePanel } from './RedlinePanel';
import { getReviewDecision, useRedlineReviewStore } from './reviewStore';
import type { RedlineReport } from './types';

const paths = ['/tmp/v1.md', '/tmp/v2.md', '/tmp/v3.md'];
const report: RedlineReport = buildRedlineReport([
  redlineFixtureDocument(paths[0] as string, '第一条 价款100元。'),
  redlineFixtureDocument(paths[1] as string, '第一条 价款120元。'),
  redlineFixtureDocument(paths[2] as string, '第一条 价款100元。'),
]);

describe('RedlinePanel', () => {
  beforeEach(() => {
    useSettingStore.setState({ locale: 'zh' });
    useRedlineReviewStore.setState({ decisions: {} });
  });

  it('adds, reorders, removes and runs versions, then preserves manual decisions and exports', async () => {
    const choose = vi.fn()
      .mockResolvedValueOnce(paths)
      .mockResolvedValueOnce([paths[2]]);
    const run = vi.fn().mockResolvedValue({ ok: true, report });
    const exportDocx = vi.fn().mockResolvedValue({ ok: true, path: '/tmp/redline.docx' });
    Object.assign(window.electron, {
      redlineChoose: choose,
      redlineRun: run,
      redlineExportDocx: exportDocx,
    });
    const saveText = vi.spyOn(window.electron, 'saveTextFile').mockResolvedValue({ ok: true, path: '/tmp/redline.md' });
    render(<RedlinePanel />);

    expect(screen.getByTestId('visual-redline-disclaimer')).toHaveTextContent('视觉红线而非 Word 修订标记');
    fireEvent.click(screen.getByRole('button', { name: '添加版本' }));
    await screen.findByTestId('redline-version-path-2');
    expect(screen.getByTestId('redline-version-path-0')).toHaveTextContent(paths[0]);

    fireEvent.click(screen.getByRole('button', { name: '下移版本 1' }));
    expect(screen.getByTestId('redline-version-path-0')).toHaveTextContent(paths[1]);
    fireEvent.click(screen.getByRole('button', { name: '上移版本 2' }));
    expect(screen.getByTestId('redline-version-path-0')).toHaveTextContent(paths[0]);
    fireEvent.click(screen.getByRole('button', { name: '移除版本 3' }));
    expect(screen.queryByTestId('redline-version-path-2')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '添加版本' }));
    await screen.findByTestId('redline-version-path-2');

    fireEvent.click(screen.getByRole('button', { name: '运行多版本审查' }));
    expect(await screen.findByTestId('redline-report')).toBeInTheDocument();
    expect(run).toHaveBeenCalledWith(paths);
    expect(screen.getByTestId('redline-timeline-v1')).toHaveTextContent('基线版本');
    expect(screen.getByTestId('redline-timeline-v3')).toHaveTextContent('改回');
    expect(screen.getAllByText(/reverted · V1/).length).toBeGreaterThan(0);

    const selects = screen.getAllByLabelText(/^审查决定 /);
    expect(selects.length).toBe(report.changes.length);
    expect(selects.every((select) => (select as HTMLSelectElement).value === 'pending')).toBe(true);
    fireEvent.change(selects[0] as HTMLSelectElement, { target: { value: 'accepted' } });
    fireEvent.change(selects[1] as HTMLSelectElement, { target: { value: 'rejected' } });
    fireEvent.change(screen.getAllByLabelText(/^审查备注 /)[0] as HTMLInputElement, { target: { value: '人工复核依据' } });
    await waitFor(() => {
      const decisions = useRedlineReviewStore.getState().decisions[report.id];
      expect(getReviewDecision(decisions, report.changes[0]?.id || '')).toMatchObject({ status: 'accepted', note: '人工复核依据' });
      expect(getReviewDecision(decisions, report.changes[1]?.id || '').status).toBe('rejected');
    });
    expect((selects[0] as HTMLSelectElement).value).toBe('accepted');
    expect((selects[1] as HTMLSelectElement).value).toBe('rejected');
    expect(selects.slice(2).every((select) => (select as HTMLSelectElement).value === 'pending')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Word 视觉红线' }));
    await waitFor(() => expect(exportDocx).toHaveBeenCalledWith({ report, decisions: expect.objectContaining({ [report.changes[0]?.id || '']: expect.objectContaining({ status: 'accepted', note: '人工复核依据' }) }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Word 修订批注版' }));
    await waitFor(() => expect(exportDocx).toHaveBeenCalledWith(expect.objectContaining({ report, mode: 'track-changes' })));
    fireEvent.click(screen.getByRole('button', { name: '原文双栏审阅' }));
    expect(screen.getByTestId('side-by-side-review-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '切换逐项列表' }));
    expect(screen.queryByTestId('side-by-side-review-panel')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    await waitFor(() => expect(saveText).toHaveBeenCalledWith(expect.objectContaining({ defaultName: 'redline-report.md', content: expect.stringContaining('人工复核依据') })));
  });
});
