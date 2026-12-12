import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LegalProWorkspace } from './LegalProWorkspace';
import { buildCaseAnalysis } from './analysis';
import { calculateLoss, computeDeadline } from './calculation';
import { assessContractPlaybook } from './research';
import { createLegalWorkPackage } from './drafting';

beforeEach(() => {
  vi.spyOn(window.electron, 'legalProAnalyze').mockImplementation(async (input) => ({ ok: true, analysis: buildCaseAnalysis(input.issues, input.evidence) }));
  vi.spyOn(window.electron, 'legalProCalculateLoss').mockImplementation(async (input) => ({ ok: true, result: calculateLoss(input) }));
  vi.spyOn(window.electron, 'legalProDeadline').mockImplementation(async (input) => ({ ok: true, result: computeDeadline(input) }));
  vi.spyOn(window.electron, 'legalProPlaybook').mockImplementation(async (input) => ({ ok: true, assessment: assessContractPlaybook(input.playbookId, input.diff) }));
  vi.spyOn(window.electron, 'legalProVerifyAuthority').mockImplementation(async (input) => ({ ok: true, authority: { ...input, status: 'official-verified' } }));
  vi.spyOn(window.electron, 'legalProDraft').mockImplementation(async (input) => ({ ok: true, work: createLegalWorkPackage(input) }));
});

describe('LegalProWorkspace', () => {
  it('keeps the professional workspace inactive for a general conversation', () => {
    render(<LegalProWorkspace active={false} />);
    expect(screen.getByText('请先启用 lawyer-cn 角色包')).toBeInTheDocument();
  });

  it('runs real analysis, loss calculation and sourced drafting for lawyer-cn', async () => {
    render(<LegalProWorkspace active />);
    fireEvent.click(screen.getByRole('button', { name: '生成要件与证据链' }));
    expect(await screen.findByText('补材与复核清单')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '损失与期限' }));
    fireEvent.click(screen.getByRole('button', { name: '计算损失' }));
    expect(await screen.findByText('预期情景（按现有证据口径） · 18594.52 CNY')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '计算期限' }));
    expect(await screen.findByText('举证期限计算示例 · 2026-04-21')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '文书与工作包' }));
    fireEvent.click(screen.getByRole('button', { name: '生成文书与工作包' }));
    expect(await screen.findByTestId('legal-draft-content')).toHaveTextContent('民事起诉状');
    expect(screen.getByTestId('legal-draft-content')).toHaveTextContent('录音16.m4a');
  });
});
