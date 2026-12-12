import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ChatComposer, type ChatComposerProps } from './ChatComposer';

vi.mock('./ComposerInput', () => ({
  ComposerInput: ({ templateSlot }: { templateSlot?: React.ReactNode }) => (
    <div data-testid="template-slot">{templateSlot}</div>
  ),
}));

vi.mock('../RolePackSelector', () => ({
  RolePackSelector: ({ sessionId, disabled }: { sessionId: string | null; disabled?: boolean }) => (
    <div
      data-testid="role-pack-selector"
      data-session-id={sessionId ?? ''}
      data-disabled={String(Boolean(disabled))}
    />
  ),
}));

function props(overrides: Partial<ChatComposerProps> = {}): ChatComposerProps {
  return {
    attachments: [],
    attachmentPreviews: {},
    fileInputRef: React.createRef<HTMLInputElement>(),
    onFileInputClick: vi.fn(),
    onFileInputChange: vi.fn(),
    onRemoveAttachment: vi.fn(),
    input: '待发送草稿',
    setInput: vi.fn(),
    inputAreaRef: React.createRef<HTMLTextAreaElement>(),
    onInputKeyDown: vi.fn(),
    onCompositionStart: vi.fn(),
    onCompositionEnd: vi.fn(),
    isSessionBusy: false,
    inputPlaceholder: '请输入',
    speechInputEnabled: false,
    speechSupported: false,
    speechListening: false,
    speechStarting: false,
    speechBanner: null,
    onSpeechToggle: vi.fn(),
    onSpeechClearBanner: vi.fn(),
    voiceWakeListening: false,
    voiceWakeStarting: false,
    voiceWakePhrase: '',
    setVoiceWakeLoop: vi.fn(),
    voiceStopTitle: '停止语音',
    voiceStartingLabel: '正在启动',
    voiceInputLabel: '语音输入',
    voiceListeningTitle: '正在聆听',
    speechNotSupportedLabel: '不支持语音',
    voiceWakeListeningHint: '正在等待唤醒词',
    voiceWakeStartingLabel: '正在启动唤醒',
    closeLabel: '关闭',
    stored: 0,
    overhead: 0,
    softLimit: 100,
    fullAt: 100,
    truncateRisk: false,
    contextUsageHintTemplate: '{used}/{limit}',
    contextSanitizeWarn: '',
    sessionId: 'session-1',
    onSend: vi.fn(),
    onStop: vi.fn(),
    showStop: false,
    sendLabel: '发送',
    sendTitle: '发送',
    stopLabel: '停止',
    stopTitle: '停止',
    removeFileLabel: '移除文件',
    attachmentsAriaLabel: '附件',
    uploadFileLabel: '上传文件',
    footerH: 80,
    showScrollToLatest: false,
    onScrollToLatest: vi.fn(),
    scrollToLatestLabel: '滚动到最新',
    ...overrides,
  };
}

describe('ChatComposer', () => {
  it('keeps only RolePackSelector in templateSlot and sends without a template binding', () => {
    const onSend = vi.fn();
    render(<ChatComposer {...props({ onSend })} />);

    const slot = screen.getByTestId('template-slot');
    expect(slot.childElementCount).toBe(1);
    expect(screen.getByTestId('role-pack-selector')).toHaveAttribute('data-session-id', 'session-1');
    expect(screen.getByTestId('role-pack-selector')).toHaveAttribute('data-disabled', 'false');

    fireEvent.click(screen.getByRole('button', { name: '发送' }));
    expect(onSend).toHaveBeenCalledTimes(1);
    expect(onSend).toHaveBeenCalledWith();
  });
});
