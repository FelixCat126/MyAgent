import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ProfessionalPackCard } from './ProfessionalPackCard';
import type { RuntimeSnapshot, RuntimeTask } from '../../features/runtime/api';

const output = { name: 'report.docx', path: '/fixture/report.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', size: 256 };
const review = { reviewId: 'review-1', stepId: 'approve', fingerprint: 'a'.repeat(64) };

function publicationResult() {
  return {
    outputs: {
      published: {
        published: true, externalSubmission: false, generationId: 'generation-one', directory: '/fixture',
        classification: {
          mode: 'draft', testDraft: true, readyForFinalDelivery: false,
          ruleBasis: { kind: 'legacy-unclassified', reason: 'Host test receipt.' },
        },
        artifacts: [{ ...output, kind: 'document', sha256: 'a'.repeat(64) }],
      },
    },
  };
}

function task(patch: Partial<RuntimeTask> = {}): RuntimeTask {
  return {
    id: 'task-1', title: '职业任务', kind: 'professional-pack', status: 'running',
    steps: [], createdAt: 1, updatedAt: 2, ...patch,
  };
}

function snapshot(value: RuntimeTask): RuntimeSnapshot {
  return { tasks: [value], schedules: [], connections: [] };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('professional pack runtime task card', () => {
  it('loads a real snapshot on mount, keeps subscribing after completion, and unsubscribes on unmount', async () => {
    let emit: ((value: RuntimeSnapshot) => void) | undefined;
    const unsubscribe = vi.fn();
    vi.spyOn(window.electron, 'onRuntimeChanged').mockImplementation((callback) => { emit = callback; return unsubscribe; });
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(snapshot(task({
      steps: [{ key: 'read', title: 'Runtime 当前步骤', status: 'running', updatedAt: 2 }],
    })));
    const view = render(<ProfessionalPackCard packId="finance-cn" taskId="task-1" status="failed" currentStep="过期消息步骤" />);

    expect(await screen.findByText('Runtime 当前步骤')).toBeInTheDocument();
    expect(screen.queryByText('过期消息步骤')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '继续任务' })).not.toBeInTheDocument();

    await act(async () => {
      emit?.(snapshot(task({ status: 'completed', updatedAt: 3, result: publicationResult() })));
    });
    expect(await screen.findByRole('button', { name: output.name })).toBeInTheDocument();
    expect(screen.getByRole('list', { name: '正式成果' })).toBeInTheDocument();
    expect(unsubscribe).not.toHaveBeenCalled();
    view.unmount();
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it('survives snapshot failure and updates after an explicitly allowed retry', async () => {
    let emit: ((value: RuntimeSnapshot) => void) | undefined;
    const unsubscribe = vi.fn();
    vi.spyOn(window.electron, 'onRuntimeChanged').mockImplementation((callback) => { emit = callback; return unsubscribe; });
    vi.spyOn(window.electron, 'runtimeGetState').mockRejectedValue(new Error('snapshot unavailable'));
    const running = task({
      status: 'running', updatedAt: 4, error: undefined,
      steps: [{ key: 'retry', title: '重新执行', status: 'running', updatedAt: 4 }],
    });
    const retry = vi.spyOn(window.electron, 'runtimeRetryTask').mockResolvedValue(running);
    const view = render(<ProfessionalPackCard packId="finance-cn" taskId="task-1" status="running" />);

    expect(await screen.findByText(/暂时无法读取任务快照/)).toBeInTheDocument();
    await act(async () => {
      emit?.(snapshot(task({ status: 'failed', updatedAt: 3, error: '可恢复的失败' })));
    });
    expect(screen.getByText('可恢复的失败')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '继续任务' }));
    expect(await screen.findByText('重新执行')).toBeInTheDocument();
    expect(retry).toHaveBeenCalledOnce();
    expect(retry).toHaveBeenCalledWith('task-1');

    await act(async () => {
      emit?.(snapshot(task({ status: 'completed', updatedAt: 5, result: publicationResult() })));
    });
    expect(await screen.findByRole('button', { name: output.name })).toBeInTheDocument();
    expect(unsubscribe).not.toHaveBeenCalled();
    view.unmount();
  });

  it('opens the exact task and review center without treating pending review as retry approval or delivery', async () => {
    const retry = vi.spyOn(window.electron, 'runtimeRetryTask');
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(snapshot(task({
      status: 'awaiting_action',
      checkpoint: { pendingReview: { ...review, stepOutput: { output: { secret: 'proposal-secret', artifacts: [output] } } } },
      result: { artifacts: [{ ...output, path: '/fixture/not-formal.docx' }] },
      steps: [{ key: 'approve', title: '交付复核', status: 'running', updatedAt: 2 }],
    })));
    const open = vi.fn();
    const openReview = vi.fn();
    window.addEventListener('myagent-open-agent-tab', open);
    window.addEventListener('myagent-open-review', openReview);
    try {
      render(<ProfessionalPackCard packId="finance-cn" taskId="task-1" status="completed" />);
      expect(await screen.findByText('交付复核')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: '继续任务' })).not.toBeInTheDocument();
      expect(screen.queryByRole('list', { name: '正式成果' })).not.toBeInTheDocument();
      expect(screen.queryByText(/proposal-secret/)).not.toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '打开此任务' }));
      const openEvent = open.mock.calls[0][0] as CustomEvent;
      expect(openEvent.detail).toEqual({ tab: 'signed-pack', packId: 'finance-cn', taskId: 'task-1' });

      fireEvent.click(screen.getByRole('button', { name: '打开复核中心' }));
      const reviewEvent = openReview.mock.calls[0][0] as CustomEvent;
      expect(reviewEvent.detail).toEqual({ packId: 'finance-cn', taskId: 'task-1', reviewId: 'review-1' });
      expect(retry).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('myagent-open-agent-tab', open);
      window.removeEventListener('myagent-open-review', openReview);
    }
  });

  it('does not offer ordinary retry when paid submission state is unknown', async () => {
    const retry = vi.spyOn(window.electron, 'runtimeRetryTask');
    vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue(snapshot(task({
      status: 'failed', checkpoint: { submissionStarted: true }, error: '提交结果未知',
    })));
    render(<ProfessionalPackCard packId="finance-cn" taskId="task-1" status="failed" />);
    expect(await screen.findByText('提交结果未知')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '继续任务' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开此任务' })).toBeInTheDocument();
    expect(retry).not.toHaveBeenCalled();
  });
});
