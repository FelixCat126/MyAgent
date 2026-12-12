import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UndoBanner, type UndoBannerState } from './UndoBanner';
import { useChatStore } from '../store/chatStore';
import { useSettingStore } from '../store/settingStore';
import type { ChatSession } from '../types';

const deletedSession = (): ChatSession => ({
  id: 'deleted-chat',
  title: '待恢复会话',
  messages: [{
    id: 'deleted-message',
    role: 'user',
    content: '这条消息必须随会话一起恢复',
    model: 'fixture',
    timestamp: 1,
  }],
  activeLeafId: 'deleted-message',
  createdAt: 1,
  updatedAt: 2,
});

const remainingSession = (): ChatSession => ({
  id: 'remaining-chat',
  title: '仍存在的会话',
  messages: [],
  createdAt: 1,
  updatedAt: 2,
});

const undo = (): UndoBannerState => {
  const snapshot = deletedSession();
  return { snapshotId: snapshot.id, title: snapshot.title, snapshot, expiresAt: Date.now() + 15_000 };
};

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  useChatStore.setState({
    sessions: [remainingSession()],
    currentSessionId: 'remaining-chat',
    activeLeafId: null,
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('UndoBanner', () => {
  it('从顶栏撤销入口恢复完整会话快照并选中它', () => {
    const onDismiss = vi.fn();
    render(<UndoBanner undo={undo()} onDismiss={onDismiss} />);

    fireEvent.click(screen.getByRole('button', { name: '撤销' }));

    const state = useChatStore.getState();
    expect(state.sessions).toHaveLength(2);
    expect(state.sessions[0]).toEqual(deletedSession());
    expect(state.sessions[0].messages[0].content).toBe('这条消息必须随会话一起恢复');
    expect(state.currentSessionId).toBe('deleted-chat');
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('按实际到期时间显示逐秒递减的倒计时', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-10-26T08:00:00Z'));
    render(<UndoBanner undo={undo()} onDismiss={vi.fn()} />);

    expect(screen.getByRole('timer')).toHaveTextContent('15 秒');
    act(() => vi.advanceTimersByTime(3200));
    expect(screen.getByRole('timer')).toHaveTextContent('12 秒');
    act(() => vi.advanceTimersByTime(9000));
    expect(screen.getByRole('timer')).toHaveTextContent('3 秒');
  });

  it('关闭横幅只关闭提示，不改变会话列表', () => {
    const onDismiss = vi.fn();
    render(<UndoBanner undo={undo()} onDismiss={onDismiss} />);

    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    expect(useChatStore.getState().sessions).toEqual([remainingSession()]);
    expect(useChatStore.getState().currentSessionId).toBe('remaining-chat');
    expect(onDismiss).toHaveBeenCalledOnce();
  });

  it('没有待撤销会话时不占用顶栏空间', () => {
    const { container } = render(<UndoBanner undo={null} onDismiss={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();
  });
});
