import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RoleQuickActions } from './RoleQuickActions';

describe('RoleQuickActions', () => {
  it('opens the selected signed pack workspace instead of a built-in lawyer Runbook', () => {
    const openAgent = vi.fn();
    const openTab = vi.fn();
    window.addEventListener('myagent-open-agent', openAgent);
    window.addEventListener('myagent-open-agent-tab', openTab);
    render(<RoleQuickActions activeIds={['lawyer-cn']} />);
    fireEvent.click(screen.getByRole('button', { name: '打开已选职业包工作区' }));
    expect(openAgent).toHaveBeenCalledOnce();
    expect(openTab).toHaveBeenCalledOnce();
    expect(openTab.mock.calls[0][0].detail).toEqual({ tab: 'signed-pack' });
    window.removeEventListener('myagent-open-agent', openAgent);
    window.removeEventListener('myagent-open-agent-tab', openTab);
  });

  it('renders no professional actions for the general agent', () => {
    const { container } = render(<RoleQuickActions activeIds={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
