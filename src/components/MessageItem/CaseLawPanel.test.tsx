import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CaseLawPanel } from './CaseLawPanel';
import { buildCaseResearchProfile } from '../../features/legalCaseLaw/caseProfile';
import { searchCaseLaw } from '../../features/legalCaseLaw/ranker';
import { CASE_RANKING_FIXTURES } from '../../features/legalCaseLaw/testFixtures';
import { legalIntakeDemoDocuments } from '../../features/legalIntake/fixtures';
import { synthesizeMatter } from '../../features/legalIntake/matterSynthesis';

function result() {
  return searchCaseLaw(buildCaseResearchProfile(synthesizeMatter(legalIntakeDemoDocuments())), CASE_RANKING_FIXTURES, 'test-v1', 1, synthesizeMatter(legalIntakeDemoDocuments()));
}

describe('CaseLawPanel', () => {
  it('separates guiding and extended cases and never auto-inserts them into pleadings', () => {
    render(<CaseLawPanel result={result()} />);
    fireEvent.click(screen.getByText(/类案与裁判规则/));
    expect(screen.getByTestId('case-law-guiding')).toHaveTextContent('最高人民法院指导案例');
    expect(screen.getByText(/测试设备质量争议指导案例/)).toBeInTheDocument();
    expect(screen.getAllByText(/不是胜诉率/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: '标记复核' })[0]);
    expect(screen.getByText(/未自动写入起诉状/)).toBeInTheDocument();
    fireEvent.click(screen.getByText(/诉辩对照矩阵/));
    expect(screen.getByTestId('argument-matrix')).toHaveTextContent('合同关系及义务内容');
  });

  it('shows honest empty results and exclusions', () => {
    render(<CaseLawPanel result={{ ...result(), guidingCases: [], extendedCases: [] }} />);
    fireEvent.click(screen.getByText(/类案与裁判规则/));
    expect(screen.getByText(/未达到纳入阈值的指导案例/)).toBeInTheDocument();
    expect(screen.getByText(/交易结构不同/)).toBeInTheDocument();
  });
});
