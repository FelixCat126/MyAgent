import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EvidenceRepositoryPanel } from './EvidenceRepositoryPanel';
import type { EvidenceArtifact } from './types';

const artifact: EvidenceArtifact = { id: 'a1', sha256: 'a'.repeat(64), size: 1000, mimeType: 'text/plain', mimetype: 'text/plain', name: '研究正文.txt', workspaceId: 'matter', kind: 'research', createdAt: 1, archivedAt: 2 };

beforeEach(() => {
  vi.spyOn(window.electron, 'evidenceRepositorySearch').mockResolvedValue([artifact]);
  vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [], schedules: [], connections: [] });
});

describe('EvidenceRepositoryPanel', () => {
  it('imports runtime data and requires a cleanup preview before undoable deletion', async () => {
    const importRuntime = vi.spyOn(window.electron, 'evidenceRepositoryImportRuntime').mockResolvedValue({ artifacts: [artifact], failures: [] });
    const preview = vi.spyOn(window.electron, 'evidenceRepositoryPreviewCleanup').mockResolvedValue({ id: 'preview-1', createdAt: 1, expiresAt: 2, policy: { olderThanDays: 30 }, artifacts: [artifact], artifactIds: ['a1'], logicalBytes: 1000, blobCount: 1 });
    const cleanup = vi.spyOn(window.electron, 'evidenceRepositoryCleanup').mockResolvedValue({ previewId: 'preview-1', undoId: 'undo-1', artifactCount: 1, logicalBytes: 1000, blobCount: 1 });
    const undo = vi.spyOn(window.electron, 'evidenceRepositoryUndoCleanup').mockResolvedValue({ undoId: 'undo-1', restoredArtifacts: 1, restoredBlobs: 1 });
    render(<EvidenceRepositoryPanel workspaceId="matter" />);
    fireEvent.click(screen.getByRole('button', { name: '导入运行时' }));
    await waitFor(() => expect(importRuntime).toHaveBeenCalledWith({ tasks: [], workspaceId: 'matter' }));
    fireEvent.click(screen.getByRole('button', { name: '预览清理' }));
    await waitFor(() => expect(preview).toHaveBeenCalled());
    expect(cleanup).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: '清理 1 项' }));
    await waitFor(() => expect(cleanup).toHaveBeenCalledWith('preview-1'));
    fireEvent.click(screen.getByRole('button', { name: '撤销清理' }));
    await waitFor(() => expect(undo).toHaveBeenCalledWith('undo-1'));
    expect(screen.getAllByText('研究正文.txt').length).toBeGreaterThan(0);
  });
});
