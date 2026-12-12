import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FactTimelinePanel } from './FactTimelinePanel';
import { confirmCaseFact, createCaseFact, exactFactDate } from './timeline';
import type { CaseFact } from './types';

function sourcedFact(id: string, text: string, date: string, confirmed = false): CaseFact {
  const fact = createCaseFact({
    workspaceId: 'matter', eventType: 'quality-objection', eventKey: 'device-defect', text,
    occurredAt: exactFactDate(date), sourceCreatedAt: exactFactDate('2026-01-01'), capturedAt: exactFactDate('2026-02-01'),
    sources: [{ ref: `E-${id}`, excerpt: `${text}原文` }],
  }, { id, now: 1_000 });
  return confirmed ? confirmCaseFact(fact, { now: 2_000 }) : fact;
}

function addQualityObjection(text: string, date: string, ref: string) {
  fireEvent.change(screen.getByLabelText('事实内容'), { target: { value: text } });
  fireEvent.change(screen.getByLabelText('同一事件标识'), { target: { value: 'device-defect' } });
  fireEvent.change(screen.getByLabelText('确定发生日期'), { target: { value: date } });
  fireEvent.change(screen.getByLabelText('来源编号'), { target: { value: ref } });
  fireEvent.change(screen.getByLabelText('来源摘录'), { target: { value: `${text}原文` } });
  fireEvent.click(screen.getByRole('button', { name: '添加事实' }));
}

describe('FactTimelinePanel', () => {
  it('builds sourced facts, shows conflicts and keeps first answers stable after confirmation', () => {
    const onChange = vi.fn();
    render(<FactTimelinePanel workspaceId="matter" initialFacts={[sourcedFact('later', '较晚异议', '2026-06-10', true)]} onChange={onChange} />);
    expect(screen.getByTestId('first-quality-objection-date')).toHaveTextContent('2026-06-10');
    expect(screen.getByTestId('query-first-quality-objection')).toHaveTextContent('人工确认 · 稳定');

    addQualityObjection('更早异议', '2026-06-01', 'E-early');
    expect(screen.getByTestId('first-quality-objection-date')).toHaveTextContent('2026-06-10');
    expect(screen.getByTestId('fact-conflicts')).toHaveTextContent('同一事件存在不同发生日期');
    expect(screen.getByTestId('fact-conflicts')).toHaveTextContent('2026-06-01');
    expect(onChange).toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: '确认 更早异议' }));
    expect(screen.getByTestId('first-quality-objection-date')).toHaveTextContent('2026-06-01');

    fireEvent.click(screen.getByRole('button', { name: '编辑 更早异议' }));
    fireEvent.change(screen.getByLabelText('事实内容'), { target: { value: '更早异议（修订）' } });
    fireEvent.click(screen.getByRole('button', { name: '保存事实' }));
    expect(screen.getByText('更早异议（修订）')).toBeInTheDocument();
    expect(screen.getByTestId('first-quality-objection-date')).toHaveTextContent('2026-06-10');
    expect(screen.getByRole('button', { name: '确认 更早异议（修订）' })).toBeInTheDocument();
  });

  it('constructs relative and inherited dates in the editor and requires a real source reference', () => {
    render(<FactTimelinePanel workspaceId="matter" initialFacts={[sourcedFact('base', '基准交付', '2026-03-10')]} />);
    addQualityObjection('相对异议', '2026-03-11', 'E-relative');
    fireEvent.change(screen.getByLabelText('发生日期类型'), { target: { value: 'relative' } });
    // Re-enter the base fields after switching the date editor.
    fireEvent.change(screen.getByLabelText('事实内容'), { target: { value: '三日后异议' } });
    fireEvent.change(screen.getByLabelText('相对日期锚点'), { target: { value: 'base' } });
    fireEvent.change(screen.getByLabelText('相对偏移天数'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('来源编号'), { target: { value: 'E-relative-3' } });
    fireEvent.click(screen.getByRole('button', { name: '添加事实' }));
    expect(screen.getByText('2026-03-13（相对）')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('发生日期类型'), { target: { value: 'inherited' } });
    fireEvent.change(screen.getByLabelText('事实内容'), { target: { value: '继承异议' } });
    const inheritedAnchor = screen.getByLabelText('继承日期锚点') as HTMLSelectElement;
    const relativeOption = [...inheritedAnchor.options].find((option) => option.textContent === '三日后异议');
    fireEvent.change(inheritedAnchor, { target: { value: relativeOption?.value } });
    fireEvent.change(screen.getByLabelText('来源编号'), { target: { value: 'E-inherited' } });
    fireEvent.click(screen.getByRole('button', { name: '添加事实' }));
    expect(screen.getByText('2026-03-13（继承）')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('事实内容'), { target: { value: '无来源陈述' } });
    fireEvent.click(screen.getByRole('button', { name: '添加事实' }));
    expect(screen.getByRole('alert')).toHaveTextContent('必须填写真实来源编号');
  });
});
