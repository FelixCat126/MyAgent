import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ProfessionalPackWorkspaceDialog } from './ProfessionalPackWorkspaceDialog';
import { useEntitlementStore } from '../entitlement/store';

vi.mock('./ProfessionalPackWorkspaceHost', () => ({
  ProfessionalPackWorkspaceHost: ({ packId, active, initialTaskId, workspaceId }: { packId: string; active: boolean; initialTaskId?: string; workspaceId?: string }) => <div data-testid="professional-pack-host" data-pack-id={packId} data-active={String(active)} data-initial-task-id={initialTaskId ?? ''} data-workspace-id={workspaceId ?? ''} />,
}));

describe('ProfessionalPackWorkspaceDialog', () => {
  it('keeps the workspace scoped to the requested pack and current entitlement', () => {
    useEntitlementStore.setState({
      loaded: true,
      snapshot: { mode: 'community', code: 'lawyer-cn', status: 'community', active: true, message: '可用', lastValidatedAt: 1 },
      snapshots: {},
    });
    const onClose = vi.fn();
    render(<ProfessionalPackWorkspaceDialog packId="lawyer-cn" taskId="task-1" workspaceId="workspace-1" onClose={onClose} />);
    expect(screen.getByRole('dialog', { name: '职业任务' })).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByTestId('professional-pack-host')).toHaveAttribute('data-pack-id', 'lawyer-cn');
    expect(screen.getByTestId('professional-pack-host')).toHaveAttribute('data-initial-task-id', 'task-1');
    expect(screen.getByTestId('professional-pack-host')).toHaveAttribute('data-active', 'true');
    expect(screen.getByTestId('professional-pack-host')).toHaveAttribute('data-workspace-id', 'workspace-1');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledOnce();
  });
});
