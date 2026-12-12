import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RuntimeSnapshot } from '../runtime/api';
import type { WebResearchReport } from '../research/types';
import { EvidenceGraphPanel } from './EvidenceGraphPanel';
import { registerEvidenceBundle, useEvidenceStore } from './store';

function makeReport(id: string, claim: string, invalidRef = false): WebResearchReport {
  return {
    id, goal: `${claim}目标`, createdAt: 1, summary: '',
    findings: [{ text: claim, sourceRefs: invalidRef ? ['W1', 'W99'] : ['W1'] }],
    sources: [{ ref: 'W1', requestedUrl: 'https://example.test/', url: 'https://example.test/', title: `${claim}来源`, text: '原文', excerpt: '原文', contentHash: id, capturedAt: 1, screenshotPath: `/tmp/${id}.png`, domPath: `/tmp/${id}.html`, textPath: `/tmp/${id}.txt`, links: [], depth: 0, origin: 'seed', warnings: [] }],
    steps: [], warnings: invalidRef ? ['覆盖警告'] : [], incomplete: invalidRef, synthesis: 'evidence-only',
  };
}

beforeEach(() => {
  vi.restoreAllMocks();
  useEvidenceStore.setState({ bundles: [], activeMatterId: undefined });
});

describe('EvidenceGraphPanel', () => {
  it('combines store/runtime research, filters matter, opens sources and exports audit views', async () => {
    registerEvidenceBundle(makeReport('stored', '持久化声明', true), { matterId: 'matter-a' });
    const runtimeSnapshot: RuntimeSnapshot = {
      tasks: [{ id: 'runtime-1', title: 'Research', kind: 'research', status: 'completed', projectId: 'matter-b', result: makeReport('runtime', '运行时声明'), steps: [], createdAt: 1, updatedAt: 2 }],
      schedules: [], connections: [],
    };
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    const save = vi.spyOn(window.electron, 'saveTextFile').mockResolvedValue({ ok: true, path: '/tmp/evidence-audit.md' });
    render(<EvidenceGraphPanel runtimeSnapshot={runtimeSnapshot} />);

    expect(await screen.findAllByText('持久化声明')).not.toHaveLength(0);
    expect(screen.getAllByText('运行时声明')).not.toHaveLength(0);
    fireEvent.change(screen.getByLabelText('当前事项'), { target: { value: 'matter-a' } });
    expect(screen.queryAllByText('运行时声明')).toHaveLength(0);
    expect(screen.getAllByText('持久化声明')).not.toHaveLength(0);

    const sourceLink = screen.getAllByRole('button', { name: /https:\/\/example\.test\/#line 1/ })[0];
    fireEvent.click(sourceLink);
    expect(open).toHaveBeenCalledWith('https://example.test/', '_blank', 'noopener,noreferrer');

    fireEvent.click(screen.getByRole('tab', { name: /无效引用/ }));
    expect(await screen.findByText('W99')).toBeInTheDocument();
    expect(screen.getByTestId('invalid-citations-view')).toHaveTextContent('unknown-ref');
    fireEvent.click(screen.getByRole('tab', { name: /覆盖/ }));
    expect(screen.getByTestId('coverage-view')).toHaveTextContent('覆盖警告');

    fireEvent.click(screen.getByRole('button', { name: '导出审计 MD' }));
    await waitFor(() => expect(save).toHaveBeenCalledWith(expect.objectContaining({
      defaultName: 'evidence-audit.md',
      content: expect.stringContaining('W99'),
    })));
    expect(save.mock.calls[0][0].content).toContain('https://example.test/#line 1');
    expect(save.mock.calls[0][0].content).toContain('持久化声明');
  });

  it('opens captured DOM and screenshot artifacts through the local file API', async () => {
    registerEvidenceBundle(makeReport('artifacts', '本地产物声明'), { matterId: 'matter-a' });
    const openLocalFile = vi.spyOn(window.electron, 'openLocalFile').mockResolvedValue({ ok: true });
    render(<EvidenceGraphPanel matterId="matter-a" runtimeSnapshot={{ tasks: [], schedules: [], connections: [] }} />);
    expect(await screen.findAllByText('本地产物声明')).not.toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'DOM' }));
    expect(openLocalFile).toHaveBeenCalledWith({ path: '/tmp/artifacts.html' });
    fireEvent.click(screen.getByRole('button', { name: '截图' }));
    expect(openLocalFile).toHaveBeenCalledWith({ path: '/tmp/artifacts.png' });
  });
});
