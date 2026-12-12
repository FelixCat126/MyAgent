import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ConfigSection } from './ConfigSection';

describe('ConfigSection', () => {
  it('collapses advanced content by default and expands on demand', () => {
    render(<ConfigSection id="lawyer" title="职业能力" description="一键启用"><button>专业功能</button></ConfigSection>);
    expect(screen.getByRole('button', { name: '职业能力' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('button', { name: '专业功能' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '职业能力' }));
    expect(screen.getByRole('button', { name: '专业功能' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '职业能力' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('keeps the model region expanded initially', () => {
    render(<ConfigSection id="models" title="模型与服务连接" defaultOpen><button>添加模型</button></ConfigSection>);
    expect(screen.getByRole('button', { name: '模型与服务连接' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: '添加模型' })).toBeInTheDocument();
  });
});
