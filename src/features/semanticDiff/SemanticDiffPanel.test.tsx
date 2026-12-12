import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SemanticDiffPanel } from './SemanticDiffPanel';
import type { SemanticDiffResult, SourceAnchor } from './types';

const leftAnchor: SourceAnchor = { side: 'left', path: '/tmp/old.md', line: 2, excerpt: '价款100元' };
const rightAnchor: SourceAnchor = { side: 'right', path: '/tmp/new.md', line: 3, excerpt: '价款120元' };
const result: SemanticDiffResult = {
  leftPath: '/tmp/old.md', rightPath: '/tmp/new.md',
  clauses: [{ id: 'c1', changeType: 'modified', number: '第一条', left: { text: '价款100元', anchor: leftAnchor }, right: { text: '价款120元', anchor: rightAnchor }, changes: [] }],
  changes: [{ id: 's1', category: 'amount', changeType: 'modified', field: '价款', left: { value: '100.00 元', anchor: leftAnchor }, right: { value: '120.00 元', anchor: rightAnchor }, normalizedLeft: '100.00', normalizedRight: '120.00', currencyLeft: 'CNY', currencyRight: 'CNY' }],
  tables: [], files: [], issues: [{ id: 'i1', code: 'AMOUNT_TOTAL_MISMATCH', severity: 'error', message: '金额合计不一致', left: leftAnchor, relatedAnchors: [] }],
  warnings: [], incomplete: false,
  summary: { clausesAdded: 0, clausesDeleted: 0, clausesModified: 1, semanticChanges: 1, tableCellChanges: 0, fileChanges: 0, errors: 1, reviews: 0, warnings: 0 },
  disclaimer: '本结果由确定性规则生成，仅供复核，不构成法律意见；未识别不等于不存在问题。',
};

describe('SemanticDiffPanel', () => {
  it('compares two selected files and exposes source locations and report export', async () => {
    const choose = vi.spyOn(window.electron, 'semanticDiffChoose').mockResolvedValueOnce('/tmp/old.md').mockResolvedValueOnce('/tmp/new.md');
    const compare = vi.spyOn(window.electron, 'semanticDiffCompare').mockResolvedValue({ ok: true, result });
    const open = vi.spyOn(window.electron, 'openLocalFile').mockResolvedValue({ ok: true });
    const save = vi.spyOn(window.electron, 'saveTextFile').mockResolvedValue({ ok: true, path: '/tmp/report.md' });
    render(<SemanticDiffPanel />);
    fireEvent.click(screen.getByRole('button', { name: '选择旧版文档' }));
    fireEvent.click(screen.getByRole('button', { name: '选择新版文档' }));
    await waitFor(() => expect(choose).toHaveBeenCalledTimes(2));
    fireEvent.click(screen.getByRole('button', { name: '开始语义比较' }));
    expect(await screen.findByText('金额合计不一致')).toBeInTheDocument();
    expect(compare).toHaveBeenCalledWith({ leftPath: '/tmp/old.md', rightPath: '/tmp/new.md', requestId: expect.any(String) });
    expect(screen.getByText('100.00 元')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: /old.md/ })[0]);
    expect(open).toHaveBeenCalledWith({ path: '/tmp/old.md' });
    fireEvent.click(screen.getByRole('button', { name: 'MD' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({ defaultName: 'semantic-diff.md', content: expect.stringContaining('100.00') })));
  });
});
