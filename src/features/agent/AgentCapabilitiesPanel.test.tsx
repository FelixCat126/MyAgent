import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentCapabilitiesPanel } from './AgentCapabilitiesPanel';
import { useSettingStore } from '../../store/settingStore';
import { useChatStore } from '../../store/chatStore';
import type { ProfessionalPackActiveDetails } from '../packs/api';

function signedPack(packId: string, name: string): ProfessionalPackActiveDetails {
  return {
    origin: { packId, version: '1.0.0', releaseDigest: 'a'.repeat(64), checkpointVersion: 1 },
    manifest: {
      schemaVersion: 1,
      packId,
      version: '1.0.0',
      hostApiVersion: '1.0.0',
      rolePack: { id: packId, name },
      runtime: { apiVersion: '1.0.0' },
      workspace: { schemaVersion: 1, views: [{ id: 'main', label: '工作区', controls: [] }], actions: [] },
      executions: [],
    },
  } as unknown as ProfessionalPackActiveDetails;
}

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  useChatStore.setState({ sessions: [], currentSessionId: null, activeLeafId: null });
});
afterEach(() => { vi.restoreAllMocks(); });

describe('AgentCapabilitiesPanel', () => {
  it('opens memory and switches to the role team', () => {
    render(<AgentCapabilitiesPanel initialTab="memory" />);
    expect(screen.getByTestId('memory-panel')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: '高级工作区' }));
    fireEvent.click(screen.getByRole('tab', { name: '角色团队' }));
    expect(screen.getByTestId('agent-team-panel')).toBeInTheDocument();
  });

  it('keeps daily workspaces flat and hides developer configuration behind advanced', () => {
    render(<AgentCapabilitiesPanel />);
    expect(screen.getByRole('tab', { name: '工作区' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '自动化' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '高级工作区' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '订阅与授权' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '证据图谱' })).not.toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: '评测实验室' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '更多工具' }));
    fireEvent.click(screen.getByRole('tab', { name: '高级工作区' }));
    expect(screen.getByRole('tab', { name: '评测实验室' })).toBeInTheDocument();
  });

  it('shows only the active signed pack workspace for the role selected in the current conversation', async () => {
    const sessionId = useChatStore.getState().createSession();
    useChatStore.getState().setSessionRolePacks(sessionId, ['finance-cn']);
    vi.spyOn(window.electron, 'professionalPackActive').mockImplementation(async (packId) => {
      if (packId === 'finance-cn') return signedPack(packId, '财务对账');
      if (packId === 'ip-cn') return signedPack(packId, '知识产权核查');
      return null;
    });
    render(<AgentCapabilitiesPanel />);
    fireEvent.click(await screen.findByRole('tab', { name: '财务对账' }));
    expect(await screen.findByTestId('professional-pack-workspace-host')).toHaveAttribute('aria-label', '财务对账工作区');
    expect(screen.queryByRole('tab', { name: '知识产权核查' })).not.toBeInTheDocument();

    useChatStore.getState().setSessionRolePacks(sessionId, ['ip-cn']);
    fireEvent.click(await screen.findByRole('tab', { name: '知识产权核查' }));
    expect(await screen.findByTestId('professional-pack-workspace-host')).toHaveAttribute('aria-label', '知识产权核查工作区');
    expect(screen.queryByRole('tab', { name: '财务对账' })).not.toBeInTheDocument();
  });
});
