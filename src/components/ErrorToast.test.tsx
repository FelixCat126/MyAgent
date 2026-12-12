/** ErrorToast 撤销按钮可点验证（真实 DOM 点击，不是理论推断） */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import ErrorToast from '../components/ErrorToast';
import { useErrorStore, showWithAction } from '../store/errorStore';

describe('ErrorToast 撤销按钮', () => {
  it('showWithAction 创建的 toast 渲染出可点击的撤销按钮', () => {
    const run = vi.fn();
    showWithAction('info', 'sessionList.deletedUndoable', undefined, { label: '撤销', run }, 5200);
    render(<ErrorToast />);
    const btn = screen.getByRole('button', { name: '撤销' });
    expect(btn).toBeInTheDocument();
    /** 按钮在 pointer-events-auto 容器内，无 pointer-events:none */
    expect(btn.closest('.pointer-events-auto')).not.toBeNull();
    expect(btn).not.toHaveStyle({ pointerEvents: 'none' });
    fireEvent.click(btn);
    expect(run).toHaveBeenCalledTimes(1);
  });
});
