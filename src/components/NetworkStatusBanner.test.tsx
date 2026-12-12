import React from 'react';
import { act, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { NetworkStatusBanner } from './NetworkStatusBanner';

describe('NetworkStatusBanner', () => {
  it('appears on browser offline event and disappears when back online', () => {
    render(<NetworkStatusBanner />);
    expect(screen.queryByTestId('network-offline-banner')).not.toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(screen.getByTestId('network-offline-banner')).toBeInTheDocument();
    expect(screen.getByText(/本地四大职业包引擎/)).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(screen.queryByTestId('network-offline-banner')).not.toBeInTheDocument();
  });
});
