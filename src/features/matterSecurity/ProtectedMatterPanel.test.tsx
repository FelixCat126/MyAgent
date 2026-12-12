import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProtectedMatterGate } from './ProtectedMatterGate';
import { ProtectedMatterPanel } from './ProtectedMatterPanel';
import type { MatterContents, MatterImportPreview, MatterProtectionStatus, MatterSecurityAPI } from './types';

const unlocked: MatterProtectionStatus = { matterId: 'm1', protected: true, unlocked: true };
const locked: MatterProtectionStatus = { matterId: 'm1', protected: true, unlocked: false };
const contents: MatterContents = {
  matterId: 'm1',
  counts: { sessions: 2, tasks: 3, notes: 4, todos: 5, evidence: 1, files: 2 },
  artifacts: [
    { path: '/tmp/evidence.txt', name: 'evidence.txt', kind: 'evidence' },
    { path: '/tmp/report.docx', name: 'report.docx', kind: 'artifact' },
  ],
};

function mockApi(overrides: Partial<MatterSecurityAPI> = {}): MatterSecurityAPI {
  return {
    matterSecurityGetStatus: vi.fn(async () => unlocked),
    matterSecurityGetContents: vi.fn(async () => contents),
    matterSecuritySetProtection: vi.fn(async () => locked),
    matterSecurityRemoveProtection: vi.fn(async () => ({ matterId: 'm1', protected: false, unlocked: true })),
    matterSecurityLock: vi.fn(async () => locked),
    matterSecurityUnlock: vi.fn(async () => unlocked),
    matterSecurityExport: vi.fn(async () => ({ path: '/tmp/m1.myagent-matter', bytes: 100 })),
    matterSecurityPreviewImport: vi.fn(async () => null),
    matterSecurityMergeImport: vi.fn(async () => ({ matterId: 'imported', counts: contents.counts, conflicts: [], restartRequired: true as const })),
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('ProtectedMatterGate', () => {
  it('fails closed, clears transient passwords, and mounts children only after unlock', async () => {
    let isUnlocked = false;
    const api = mockApi({
      matterSecurityGetStatus: vi.fn(async () => isUnlocked ? unlocked : locked),
      matterSecurityUnlock: vi.fn(async () => { isUnlocked = true; return unlocked; }),
      matterSecurityLock: vi.fn(async () => { isUnlocked = false; return locked; }),
    });
    render(<ProtectedMatterGate matterId="m1" api={api}><p>敏感案件正文</p></ProtectedMatterGate>);
    expect(await screen.findByLabelText('案件解锁口令')).toBeInTheDocument();
    expect(screen.queryByText('敏感案件正文')).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('案件解锁口令'), { target: { value: 'correct horse battery' } });
    fireEvent.click(screen.getByRole('button', { name: '解锁案件' }));
    expect(await screen.findByText('敏感案件正文')).toBeInTheDocument();
    expect(api.matterSecurityUnlock).toHaveBeenCalledWith({ matterId: 'm1', password: 'correct horse battery' });
    expect(screen.queryByDisplayValue('correct horse battery')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '锁定案件' }));
    await waitFor(() => expect(screen.queryByText('敏感案件正文')).not.toBeInTheDocument());
    expect(localStorage.getItem('password')).toBeNull();
  });

  it('does not expose children when protection status cannot be read', async () => {
    const api = mockApi({ matterSecurityGetStatus: vi.fn(async () => { throw new Error('配置不可读'); }) });
    render(<ProtectedMatterGate matterId="m1" api={api}><p>敏感案件正文</p></ProtectedMatterGate>);
    expect(await screen.findByRole('alert')).toHaveTextContent('配置不可读');
    expect(screen.queryByText('敏感案件正文')).not.toBeInTheDocument();
  });
});

describe('ProtectedMatterPanel', () => {
  it('sets protection with matching transient passwords and never persists them', async () => {
    const api = mockApi({
      matterSecurityGetStatus: vi.fn(async () => ({ matterId: 'm1', protected: false, unlocked: true })),
    });
    render(<ProtectedMatterPanel matterId="m1" api={api} />);
    expect(await screen.findByLabelText('新案件口令')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('新案件口令'), { target: { value: 'correct horse battery' } });
    fireEvent.change(screen.getByLabelText('确认新案件口令'), { target: { value: 'correct horse battery' } });
    fireEvent.click(screen.getByRole('button', { name: '设置保护并锁定' }));
    await waitFor(() => expect(api.matterSecuritySetProtection).toHaveBeenCalledWith({ matterId: 'm1', password: 'correct horse battery' }));
    expect(screen.queryByDisplayValue('correct horse battery')).not.toBeInTheDocument();
    expect(Object.values(localStorage)).not.toContain('correct horse battery');
  });

  it('exports only checked optional artifacts and displays preview contents and conflicts before merge', async () => {
    const preview: MatterImportPreview = {
      id: 'preview-1',
      createdAt: 1,
      sourceMatter: { id: 'source', title: '离线案件' },
      targetMatterId: 'new-matter',
      counts: contents.counts,
      files: [{ name: 'report.docx', kind: 'artifact', size: 2048 }],
      conflicts: [{ id: 'c1', kind: 'session', sourceId: 's1', existingId: 's1', importedId: 's2', resolution: 'keep-both', detail: '会话冲突，保留双方' }],
      warnings: ['不会覆盖本机会话'],
    };
    const api = mockApi({
      matterSecurityPreviewImport: vi.fn(async () => preview),
      matterSecurityMergeImport: vi.fn(async () => ({ matterId: 'new-matter', counts: contents.counts, conflicts: preview.conflicts, restartRequired: true as const })),
    });
    render(<ProtectedMatterPanel matterId="m1" api={api} />);
    const artifact = await screen.findByLabelText('选择产物 report.docx');
    expect(screen.getByLabelText('包含证据 evidence.txt')).toBeChecked();
    expect(screen.getByLabelText('包含证据 evidence.txt')).toBeDisabled();
    fireEvent.click(artifact);
    fireEvent.change(screen.getByLabelText('工作包导出口令'), { target: { value: 'package password' } });
    fireEvent.click(screen.getByRole('button', { name: '导出加密工作包' }));
    await waitFor(() => expect(api.matterSecurityExport).toHaveBeenCalledWith({ matterId: 'm1', password: 'package password', artifactPaths: ['/tmp/report.docx'] }));
    expect(screen.getByLabelText('工作包导出口令')).toHaveValue('');

    fireEvent.change(screen.getByLabelText('工作包导入口令'), { target: { value: 'package password' } });
    fireEvent.click(screen.getByRole('button', { name: '选择工作包并预检' }));
    expect(await screen.findByText('预检：离线案件')).toBeInTheDocument();
    expect(screen.getByText('会话冲突，保留双方')).toBeInTheDocument();
    expect(within(screen.getByTestId('matter-import-preview')).getByText('会话：2 条')).toBeInTheDocument();
    expect(api.matterSecurityMergeImport).not.toHaveBeenCalled();
    expect(screen.getByLabelText('工作包导入口令')).toHaveValue('');

    fireEvent.click(screen.getByRole('button', { name: '确认合并（保留双方）' }));
    await waitFor(() => expect(api.matterSecurityMergeImport).toHaveBeenCalledWith({ previewId: 'preview-1' }));
    expect(await screen.findByText(/导入案件标识：new-matter/)).toBeInTheDocument();
  });
});
