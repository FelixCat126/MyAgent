import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { VirtualList } from './VirtualList';

const items = Array.from({ length: 100 }, (_, index) => ({ id: `item-${index}`, text: `记录 ${index}` }));

describe('VirtualList', () => {
  it('renders only the visible window and moves it on scroll', () => {
    render(<VirtualList items={items} getKey={(item) => item.id} estimateHeight={80} maxHeight={240} renderItem={(item) => <div>{item.text}</div>} testId="virtual-history" />);
    expect(screen.getByText('记录 0')).toBeInTheDocument();
    expect(screen.queryByText('记录 99')).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-virtual-key]').length).toBeLessThan(15);
    fireEvent.scroll(screen.getByTestId('virtual-history'), { target: { scrollTop: 7_200 } });
    expect(screen.getByText('记录 90')).toBeInTheDocument();
    expect(screen.queryByText('记录 0')).not.toBeInTheDocument();
  });
});
