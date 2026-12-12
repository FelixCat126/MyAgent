import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LegalIntakeCard } from './LegalIntakeCard';
import { legalIntakeDemoDocuments } from '../../features/legalIntake/fixtures';
import { synthesizeMatter } from '../../features/legalIntake/matterSynthesis';
import { fillElementPleading } from '../../features/legalPleading/fillPleading';

function result() {
  const matter = synthesizeMatter(legalIntakeDemoDocuments(), '设备采购质量争议');
  const pleading = fillElementPleading(matter);
  return { matter, pleading, artifacts: [], summary: '材料受理完成' };
}

describe('LegalIntakeCard', () => {
  it('shows real progress', () => {
    render(<LegalIntakeCard value={{ taskId: 'task', status: 'running', currentStep: '正在解析合同' }} />);
    expect(screen.getByText('正在解析合同')).toBeInTheDocument();
  });

  it('shows matter facts, official template and sourced pleading fields', () => {
    render(<LegalIntakeCard value={{ taskId: 'task', status: 'completed', result: result() }} />);
    expect(screen.getByText(/官方示范文本/)).toBeInTheDocument();
    expect(screen.getAllByText(/合同价款：100000/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByText(/查看 .* 个起诉状栏目及来源/));
    expect(screen.getByText('远山制造有限公司')).toBeInTheDocument();
    expect(screen.getAllByText(/来源：/).length).toBeGreaterThan(0);
    expect(screen.getByText('【待核查管辖法院】')).toBeInTheDocument();
  });
});
