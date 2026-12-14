import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../utils/zustandFileStorage', async () => {
  const { createJSONStorage } = await import('zustand/middleware');
  return {
    zustandPersistJson: createJSONStorage(() => localStorage),
    flushZustandFilePersist: async () => {},
  };
});

import { useChatStore } from '../../store/chatStore';
import type { WebResearchReport } from '../research/types';
import { MatterWorkbench } from './MatterWorkbench';
import type { MatterSession, MatterTask } from './selectors';
import { MATTER_STORAGE_KEY, useMatterStore } from './store';

const emptySnapshot = { tasks: [], schedules: [], connections: [] };

function makeSession(id: string, workspaceId?: string): MatterSession {
  return { id, title: `会话 ${id}`, workspaceId, messages: [], createdAt: 1, updatedAt: 2 };
}

function makeTask(id: string, patch: Partial<MatterTask> = {}): MatterTask {
  return { id, title: `任务 ${id}`, kind: 'agent', status: 'completed', steps: [], createdAt: 1, updatedAt: 2, ...patch };
}

const report: WebResearchReport = {
  id: 'report-ui', goal: '研究目标', createdAt: 1, summary: '研究摘要',
  findings: [{ text: '有来源的结论', sourceRefs: ['W1'] }],
  sources: [{ ref: 'W1', requestedUrl: 'https://example.test', url: 'https://example.test', title: '证据来源', text: '正文', excerpt: '证据摘录', contentHash: 'hash', capturedAt: 1, screenshotPath: '/tmp/W1.png', domPath: '/tmp/W1.html', textPath: '/tmp/W1.txt', links: [], depth: 0, origin: 'search', warnings: [] }],
  steps: [], warnings: [], incomplete: false, synthesis: 'evidence-only',
};

function activeMatter(title = '当前案件') {
  const matter = useMatterStore.getState().createMatter({ title, description: '案件背景' });
  useMatterStore.getState().selectMatter(matter.id);
  return matter;
}

beforeEach(() => {
  localStorage.removeItem(MATTER_STORAGE_KEY);
  sessionStorage.removeItem('myagent-matter-workbench-view');
  useMatterStore.setState({ matters: [], notes: [], todos: [], activeMatterId: null });
  useChatStore.setState({ sessions: [], currentSessionId: null, activeLeafId: null, loadingSessionIds: new Set(), compressingSessionIds: new Set() });
  vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(emptySnapshot);
  vi.spyOn(window.electron, 'onRuntimeChanged').mockReturnValue(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.removeItem(MATTER_STORAGE_KEY);
  sessionStorage.removeItem('myagent-matter-workbench-view');
});

describe('MatterWorkbench matter and persistence UI', () => {
  it('creates, edits, archives and restores a workbench without a fake delete confirmation', async () => {
    render(<MatterWorkbench />);
    fireEvent.click(screen.getByRole('button', { name: '新建工作台' }));
    fireEvent.change(screen.getByLabelText('事项名称'), { target: { value: 'UI 项目' } });
    fireEvent.change(screen.getByLabelText('工作台类型'), { target: { value: 'project' } });
    fireEvent.change(screen.getByLabelText('事项描述'), { target: { value: '项目说明' } });
    fireEvent.click(screen.getByRole('button', { name: '创建工作台' }));
    expect(useMatterStore.getState().matters[0]).toMatchObject({ title: 'UI 项目', kind: 'project', description: '项目说明' });

    fireEvent.click(screen.getByRole('button', { name: '编辑' }));
    fireEvent.change(screen.getByLabelText('编辑事项名称'), { target: { value: 'UI 项目（更新）' } });
    fireEvent.click(screen.getByRole('button', { name: '保存修改' }));
    expect(useMatterStore.getState().matters[0].title).toBe('UI 项目（更新）');

    fireEvent.click(screen.getByRole('button', { name: '归档', exact: true }));
    expect(useMatterStore.getState().matters[0].status).toBe('archived');
    expect(useMatterStore.getState().activeMatterId).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '恢复工作台 UI 项目（更新）' }));
    expect(useMatterStore.getState().matters[0].status).toBe('active');
    expect(useMatterStore.getState().activeMatterId).toBe(useMatterStore.getState().matters[0].id);
  });

  it('writes notes and todo checkbox changes to the persisted matter repository', async () => {
    activeMatter();
    render(<MatterWorkbench />);
    fireEvent.change(screen.getByLabelText('新事项笔记'), { target: { value: '持久化笔记' } });
    fireEvent.click(screen.getByRole('button', { name: '保存笔记' }));
    fireEvent.change(screen.getByLabelText('新待办'), { target: { value: '持久化待办' } });
    fireEvent.click(screen.getByRole('button', { name: '添加待办' }));
    fireEvent.click(screen.getByRole('checkbox', { name: '完成待办 持久化待办' }));

    await waitFor(() => {
      const saved = JSON.parse(localStorage.getItem(MATTER_STORAGE_KEY)!);
      expect(saved.state.notes[0].content).toBe('持久化笔记');
      expect(saved.state.todos[0]).toMatchObject({ text: '持久化待办', done: true });
    });
    expect(useMatterStore.getState().todos[0].done).toBe(true);
  });

  it('creates a session with the active matter id and opens selected sessions', async () => {
    const matter = activeMatter();
    const create = vi.spyOn(useChatStore.getState(), 'createSession').mockReturnValue('created-session');
    const onOpenSession = vi.fn();
    const { unmount } = render(<MatterWorkbench onOpenSession={onOpenSession} />);
    fireEvent.click(await screen.findByRole('button', { name: '新建关联会话' }));
    expect(create).toHaveBeenCalledWith(null, matter.id);
    expect(onOpenSession).toHaveBeenCalledWith('created-session');
    unmount();

    create.mockRestore();
    useChatStore.setState({ sessions: [makeSession('linked', matter.id)] });
    render(<MatterWorkbench onOpenSession={onOpenSession} />);
    fireEvent.click(await screen.findByRole('button', { name: '会话 (1)' }));
    fireEvent.click(screen.getByRole('button', { name: '打开会话 会话 linked' }));
    expect(useChatStore.getState().currentSessionId).toBe('linked');
    expect(onOpenSession).toHaveBeenCalledWith('linked');
  });
  it('retains the selected daily or advanced view across a safety-gate remount', async () => {
    const first = render(<MatterWorkbench initialView="home" />);
    fireEvent.click(await screen.findByRole('button', { name: /高级工作台/ }));
    expect(await screen.findByRole('button', { name: '新建工作台' })).toBeInTheDocument();
    first.unmount();
    render(<MatterWorkbench initialView="home" />);
    expect(await screen.findByRole('button', { name: '新建工作台' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '返回日常首页' })).toBeInTheDocument();
  });
});

describe('MatterWorkbench workspace data views', () => {
  it('filters sessions/tasks and opens research evidence and task files', async () => {
    const matter = activeMatter();
    useChatStore.setState({ sessions: [makeSession('linked', matter.id), makeSession('other', 'other-matter'), makeSession('legacy')] });
    const tasks = [
      makeTask('research', { title: '关联研究', kind: 'research', workspaceId: matter.id, result: report }),
      makeTask('running', { title: '关联待办', workspaceId: matter.id, status: 'running' }),
      makeTask('document', { title: '关联文件', checkpoint: { workspaceId: matter.id }, result: { files: [{ path: '/tmp/a.docx', name: 'a.docx' }], artifacts: [{ path: '/tmp/b.pdf', name: 'b.pdf' }] } }),
      makeTask('other', { title: '其他任务', workspaceId: 'other-matter' }),
    ];
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks, schedules: [], connections: [] });
    const open = vi.spyOn(window.electron, 'openLocalFile').mockResolvedValue({ ok: true });
    render(<MatterWorkbench />);

    fireEvent.click(screen.getByRole('button', { name: '会话 (1)' }));
    expect(screen.getByText('会话 linked')).toBeInTheDocument();
    expect(screen.queryByText('会话 other')).not.toBeInTheDocument();
    expect(screen.queryByText('会话 legacy')).not.toBeInTheDocument();

    fireEvent.click(await screen.findByRole('button', { name: '任务 (3)' }));
    expect(await screen.findByText('关联研究')).toBeInTheDocument();
    expect(screen.getByText('关联待办')).toBeInTheDocument();
    expect(screen.queryByText('其他任务')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '仅显示未完成任务' }));
    expect(screen.getByText('关联待办')).toBeInTheDocument();
    expect(screen.queryByText('关联研究')).not.toBeInTheDocument();
    expect(screen.queryByText('关联文件')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '研究来源 (1)' }));
    expect(screen.getByRole('link', { name: 'https://example.test' })).toHaveAttribute('href', 'https://example.test');
    expect(screen.getByRole('img', { name: 'W1 证据来源' })).toHaveAttribute('src', 'local-file:///tmp/W1.png');
    fireEvent.click(screen.getByRole('button', { name: 'DOM' }));
    expect(open).toHaveBeenCalledWith({ path: '/tmp/W1.html' });
    fireEvent.click(screen.getByRole('button', { name: '正文' }));
    expect(open).toHaveBeenCalledWith({ path: '/tmp/W1.txt' });

    fireEvent.click(screen.getByRole('button', { name: '文件产物 (2)' }));
    fireEvent.click(screen.getByRole('button', { name: '打开文件 a.docx' }));
    expect(open).toHaveBeenCalledWith({ path: '/tmp/a.docx' });
    fireEvent.click(screen.getByRole('button', { name: '打开文件 b.pdf' }));
    expect(open).toHaveBeenCalledWith({ path: '/tmp/b.pdf' });

    fireEvent.click(screen.getByRole('button', { name: '时间线' }));
    expect(screen.getAllByText('研究来源').length).toBeGreaterThan(0);
    expect(screen.getByText('证据来源')).toBeInTheDocument();
  });

  it('displays cross-document alerts and injects matter context snapshot into chat composer', async () => {
    const matter = activeMatter();
    const tasks = [
      makeTask('review-needed', { title: '合同条款复核', workspaceId: matter.id, status: 'awaiting_action' }),
    ];
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks, schedules: [], connections: [] });
    const received: string[] = [];
    const onInject = (event: Event) => {
      const detail = (event as CustomEvent<{ text?: string }>).detail;
      if (detail?.text) received.push(detail.text);
    };
    window.addEventListener('myagent-inject-composer', onInject);
    try {
      render(<MatterWorkbench />);
      const alertSection = await screen.findByTestId('matter-cross-alerts');
      expect(alertSection).toHaveTextContent('合同条款复核');
      fireEvent.click(screen.getByTestId('matter-inject-context'));
      expect(received).toHaveLength(1);
      expect(received[0]).toContain(matter.title);
      expect(received[0]).toContain('合同条款复核');
    } finally {
      window.removeEventListener('myagent-inject-composer', onInject);
    }
  });
});
