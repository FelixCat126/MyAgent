import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DataAnalysisPanel } from './DataAnalysisPanel';
import { useSettingStore } from '../../store/settingStore';

beforeEach(() => useSettingStore.setState({ locale: 'zh' }));

describe('DataAnalysisPanel', () => {
  it('inspects, computes and exports reproducible analysis', async () => {
    vi.spyOn(window.electron, 'analysisInspect').mockResolvedValue({ ok: true, columns: ['region', 'amount'], rows: [{ region: 'East', amount: 10 }], totalRows: 3, duplicates: 0, profiles: [{ name: 'amount', type: 'number', nonNull: 3, missing: 0, unique: 2, outliers: [10000] }] });
    vi.spyOn(window.electron, 'analysisRun').mockResolvedValue({ ok: true, result: { totalRows: 3, groups: [{ group: 'East', count: 2, sum: 15 }], trace: ['ROWS(3)', 'SUM(amount)'], chartData: { labels: ['East'], values: [15] } } });
    const exportMock = vi.spyOn(window.electron, 'analysisExport').mockResolvedValue({ ok: true, path: '/fixture/analysis.xlsx' });
    render(<DataAnalysisPanel />);
    fireEvent.change(screen.getByLabelText('数据文件路径'), { target: { value: '/fixture/data.csv' } });
    fireEvent.click(screen.getByRole('button', { name: '读取画像' }));
    expect(await screen.findByText('10000')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('计算方式'), { target: { value: 'sum' } });
    fireEvent.click(screen.getByRole('button', { name: '计算' }));
    expect(await screen.findByText('East')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'XLSX' }));
    expect(exportMock).toHaveBeenCalledOnce();
    expect(await screen.findByText(/已导出/)).toBeInTheDocument();
  });
});
