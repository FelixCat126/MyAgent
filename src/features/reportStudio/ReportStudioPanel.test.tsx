import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvidenceBundle } from '../evidenceGraph/types';
import { useEvidenceStore } from '../evidenceGraph/store';
import { createReportDraft } from './model';
import { ReportStudioPanel } from './ReportStudioPanel';
import { useReportStudioStore } from './store';

function bundle(): EvidenceBundle {
  const anchor = { path: '/tmp/ui-evidence.txt', line: 9, excerpt: 'UI 原文证据' };
  return {
    id: 'ui-bundle', kind: 'investigation', matterId: 'matter-ui', title: 'UI 证据', createdAt: 1,
    sources: [{ id: 'ui-source', dedupeKey: 'ui-source', bundleIds: ['ui-bundle'], matterId: 'matter-ui', origin: 'document', ref: 'U1', refs: ['U1'], title: 'UI 来源文件', anchor }],
    claims: [{ id: 'ui-claim', bundleId: 'ui-bundle', matterId: 'matter-ui', kind: 'fact', text: 'UI 可插入声明', citationStatus: 'valid' }],
    edges: [{ id: 'ui-edge', claimId: 'ui-claim', sourceId: 'ui-source', bundleId: 'ui-bundle', matterId: 'matter-ui', relation: 'support', anchor }],
    coverage: [], conflicts: [], invalidCitations: [], warnings: [],
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  useEvidenceStore.setState({ bundles: [bundle()], activeMatterId: 'matter-ui' });
  useReportStudioStore.setState({ draft: createReportDraft('case-review', { id: 'ui-draft', now: 1 }) });
});

describe('ReportStudioPanel', () => {
  it('reads EvidenceGraph, edits/reorders/deletes blocks, previews Markdown and exports the live draft', async () => {
    const exportDocx = vi.fn().mockResolvedValue({ ok: true, path: '/tmp/ui-report.docx' });
    const exportPdf = vi.fn().mockResolvedValue({ ok: true, path: '/tmp/ui-report.pdf' });
    Object.assign(window.electron, { reportStudioExportDocx: exportDocx, reportStudioExportPdf: exportPdf });
    const saveText = vi.spyOn(window.electron, 'saveTextFile').mockResolvedValue({ ok: true, path: '/tmp/ui-report.md' });
    render(<ReportStudioPanel />);

    fireEvent.change(screen.getByLabelText('报告标题'), { target: { value: 'UI 完整报告' } });
    fireEvent.change(screen.getByLabelText('区块正文 1'), { target: { value: '编辑后的 UI 摘要' } });
    fireEvent.change(screen.getByLabelText('新区块类型'), { target: { value: 'diff' } });
    fireEvent.click(screen.getByRole('button', { name: '添加区块' }));
    fireEvent.change(screen.getByLabelText('旧文本 5'), { target: { value: 'UI 旧文本' } });
    fireEvent.change(screen.getByLabelText('新文本 5'), { target: { value: 'UI 新文本' } });
    fireEvent.change(screen.getByLabelText('修订作者 5'), { target: { value: 'UI Reviewer' } });
    fireEvent.change(screen.getByLabelText('修订时间 5'), { target: { value: '2026-10-27T03:04:05.000Z' } });
    const diff = useReportStudioStore.getState().draft.blocks[4];
    fireEvent.click(screen.getByRole('button', { name: '上移区块 5' }));
    expect(useReportStudioStore.getState().draft.blocks[3].id).toBe(diff.id);

    const summaryId = useReportStudioStore.getState().draft.blocks[0].id;
    fireEvent.change(screen.getByLabelText('引用目标区块'), { target: { value: summaryId } });
    fireEvent.click(screen.getByRole('button', { name: '插入声明与来源' }));
    await waitFor(() => expect(useReportStudioStore.getState().draft.blocks[0].citations).toHaveLength(1));
    const citation = useReportStudioStore.getState().draft.blocks[0].citations[0];
    expect(citation).toMatchObject({ claimId: 'ui-claim', claimText: 'UI 可插入声明' });
    expect(citation.sources[0].anchor).toMatchObject({ path: '/tmp/ui-evidence.txt', line: 9 });

    fireEvent.click(screen.getByRole('tab', { name: '真实预览' }));
    const preview = screen.getByTestId('report-preview');
    expect(preview).toHaveTextContent('编辑后的 UI 摘要');
    expect(preview).toHaveTextContent('UI 旧文本');
    expect(preview).toHaveTextContent('UI 新文本');
    expect(preview).toHaveTextContent('UI 可插入声明');
    expect(preview).toHaveTextContent('/tmp/ui-evidence.txt#line 9');
    expect(preview).toHaveTextContent('原生修订');

    fireEvent.click(screen.getByRole('tab', { name: 'Markdown' }));
    const markdown = screen.getByTestId('report-markdown').textContent ?? '';
    expect(markdown).toContain('编辑后的 UI 摘要');
    expect(markdown).toContain('UI Reviewer');
    expect(markdown).toContain('UI 可插入声明');
    expect(markdown.indexOf('编辑后的 UI 摘要')).toBeLessThan(markdown.indexOf('UI 旧文本'));

    fireEvent.click(screen.getByRole('button', { name: '导出 DOCX' }));
    await waitFor(() => expect(exportDocx).toHaveBeenCalledOnce());
    const exported = exportDocx.mock.calls[0][0].draft;
    expect(exported.title).toBe('UI 完整报告');
    expect(exported.blocks.find((block: { id: string }) => block.id === diff.id)).toMatchObject({ before: 'UI 旧文本', after: 'UI 新文本', author: 'UI Reviewer' });
    expect(exported.blocks[0].citations[0].sources[0].ref).toBe('U1');
    fireEvent.click(screen.getByRole('button', { name: '导出 PDF' }));
    await waitFor(() => expect(exportPdf).toHaveBeenCalledWith({ draft: expect.objectContaining({ title: 'UI 完整报告' }) }));
    fireEvent.click(screen.getByRole('button', { name: 'Markdown' }));
    await waitFor(() => expect(saveText).toHaveBeenCalledWith(expect.objectContaining({ defaultName: 'UI 完整报告.md', content: expect.stringContaining('UI 新文本') })));

    fireEvent.click(screen.getByRole('tab', { name: '编辑区块' }));
    fireEvent.click(screen.getByRole('button', { name: '删除区块 4' }));
    expect(useReportStudioStore.getState().draft.blocks.some((block) => block.id === diff.id)).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: `删除引用 ${citation.id}` }));
    expect(useReportStudioStore.getState().draft.blocks[0].citations).toEqual([]);
  });

  it('applies templates and edits fonts, header/footer, facts, timeline and table cells', () => {
    render(<ReportStudioPanel matterId="matter-ui" />);
    fireEvent.change(screen.getByLabelText('报告模板'), { target: { value: 'contract-diff' } });
    expect(useReportStudioStore.getState().draft.blocks.map((block) => block.kind)).toEqual(['summary', 'diff', 'table', 'appendix']);
    fireEvent.change(screen.getByLabelText('正文字体'), { target: { value: 'UI Body Font' } });
    fireEvent.change(screen.getByLabelText('标题字体'), { target: { value: 'UI Heading Font' } });
    fireEvent.change(screen.getByLabelText('页眉'), { target: { value: 'UI 定制页眉' } });
    fireEvent.change(screen.getByLabelText('页脚'), { target: { value: 'UI 定制页脚' } });
    fireEvent.change(screen.getByLabelText('表头 3-1'), { target: { value: 'UI 条款' } });
    fireEvent.change(screen.getByLabelText('单元格 3-1-1'), { target: { value: 'UI 表格内容' } });
    fireEvent.click(screen.getByRole('button', { name: '添加行' }));
    fireEvent.change(screen.getByLabelText('单元格 3-2-1'), { target: { value: 'UI 第二行' } });

    fireEvent.change(screen.getByLabelText('新区块类型'), { target: { value: 'facts' } });
    fireEvent.click(screen.getByRole('button', { name: '添加区块' }));
    fireEvent.change(screen.getByLabelText('事实 5-1'), { target: { value: 'UI 新事实' } });
    fireEvent.change(screen.getByLabelText('新区块类型'), { target: { value: 'timeline' } });
    fireEvent.click(screen.getByRole('button', { name: '添加区块' }));
    fireEvent.change(screen.getByLabelText('时间 6-1'), { target: { value: '2026-10-27' } });
    fireEvent.change(screen.getByLabelText('事件 6-1'), { target: { value: 'UI 时间线事件' } });

    fireEvent.click(screen.getByRole('tab', { name: '真实预览' }));
    const preview = screen.getByTestId('report-preview');
    expect(preview.style.fontFamily).toBe('UI Body Font');
    expect(preview).toHaveTextContent('UI 定制页眉');
    expect(preview).toHaveTextContent('UI 定制页脚');
    expect(preview).toHaveTextContent('UI 表格内容');
    expect(preview).toHaveTextContent('UI 第二行');
    expect(preview).toHaveTextContent('UI 新事实');
    expect(preview).toHaveTextContent('UI 时间线事件');
    fireEvent.click(screen.getByRole('tab', { name: 'Markdown' }));
    expect(screen.getByTestId('report-markdown')).toHaveTextContent('UI 条款');
    expect(screen.getByTestId('report-markdown')).toHaveTextContent('UI 时间线事件');
  });
});
