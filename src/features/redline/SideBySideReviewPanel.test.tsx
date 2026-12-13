import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { SideBySideReviewPanel } from './SideBySideReviewPanel';

describe('SideBySideReviewPanel', () => {
  it('highlights anchored original clauses on click, records accept/reject decisions, and triggers Track Changes export', () => {
    const onDecide = vi.fn();
    const onExport = vi.fn();

    render(
      <SideBySideReviewPanel
        documentTitle="技术服务协议.docx"
        clauses={[
          { id: 'c1', label: '第 1 条 服务范围', locator: 'P1 ¶2', text: '乙方提供液冷板散热仿真服务。' },
          { id: 'c2', label: '第 8 条 违约责任', locator: 'P4 ¶1', text: '违约金为合同总额的 20%。' },
        ]}
        findings={[
          {
            id: 'f1',
            anchorId: 'c1',
            severity: 'low',
            title: '交付验收标准建议量化',
            comment: '建议补充温升验收阈值。',
          },
          {
            id: 'f2',
            anchorId: 'c2',
            severity: 'high',
            title: '违约金比例偏高',
            beforeText: '违约金为合同总额的 20%。',
            afterText: '违约金为合同总额的 5%。',
            comment: '建议调低违约金比例。',
          },
        ]}
        onDecide={onDecide}
        onExportTrackChanges={onExport}
      />,
    );

    const finding2 = screen.getByTestId('review-finding-f2');
    fireEvent.click(within(finding2).getByRole('button', { name: '定位原文' }));
    expect(screen.getByTestId('clause-anchor-c2')).toHaveAttribute('data-highlighted', 'true');
    expect(screen.getByTestId('clause-anchor-c1')).toHaveAttribute('data-highlighted', 'false');

    fireEvent.click(within(finding2).getByRole('button', { name: '采纳' }));
    expect(onDecide).toHaveBeenCalledWith('f2', 'accepted');

    fireEvent.click(screen.getByRole('button', { name: '导出 Word 修订批注版 (.docx)' }));
    expect(onExport).toHaveBeenCalledTimes(1);
  });
});
