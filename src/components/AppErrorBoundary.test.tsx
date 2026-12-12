import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AppErrorBoundary } from './AppErrorBoundary';

function Boom({ shouldThrow }: { shouldThrow: boolean }) {
  if (shouldThrow) throw new Error('Simulated panel crash');
  return <div>Panel healthy</div>;
}

describe('AppErrorBoundary', () => {
  it('isolates panel render crash and recovers cleanly on retry', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(
      <AppErrorBoundary scopeName="对话工作区">
        <Boom shouldThrow={true} />
      </AppErrorBoundary>,
    );

    expect(screen.getByTestId('error-boundary-对话工作区')).toBeInTheDocument();
    expect(screen.getByText(/Simulated panel crash/)).toBeInTheDocument();

    rerender(
      <AppErrorBoundary scopeName="对话工作区">
        <Boom shouldThrow={false} />
      </AppErrorBoundary>,
    );
    fireEvent.click(screen.getByRole('button', { name: /局部恢复重试/ }));
    expect(screen.getByText('Panel healthy')).toBeInTheDocument();
    spy.mockRestore();
  });
});
