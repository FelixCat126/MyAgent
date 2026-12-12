import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ShortcutsModal } from './ShortcutsModal';

describe('ShortcutsModal', () => {
  it('opens on Cmd+/ and closes on Escape', () => {
    render(<ShortcutsModal />);
    expect(screen.queryByTestId('shortcuts-modal')).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: '/', metaKey: true });
    expect(screen.getByTestId('shortcuts-modal')).toBeInTheDocument();
    expect(screen.getByText('MyAgent 桌面快捷键速查')).toBeInTheDocument();

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByTestId('shortcuts-modal')).not.toBeInTheDocument();
  });
});
