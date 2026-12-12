import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EventsPanel } from './EventsPanel';
import { useSettingStore } from '../../store/settingStore';

beforeEach(() => {
  useSettingStore.setState({ locale: 'zh' });
  vi.spyOn(window.electron, 'runtimeGetState').mockResolvedValue({ tasks: [], schedules: [], connections: [], eventRules: [], eventLogs: [] });
  vi.spyOn(window.electron, 'runtimeSaveEventRule').mockImplementation(async (rule) => rule);
  vi.spyOn(window.electron, 'runtimeEmitEvent').mockResolvedValue(undefined);
});

describe('EventsPanel', () => {
  it('saves a rule and emits a test event', async () => {
    render(<EventsPanel />);
    fireEvent.change(screen.getByLabelText('规则名称'), { target: { value: '证据规则' } });
    fireEvent.change(screen.getByLabelText('授权目录'), { target: { value: '/fixture' } });
    fireEvent.change(screen.getByLabelText('动作标题'), { target: { value: '通知' } });
    fireEvent.change(screen.getByLabelText('动作内容'), { target: { value: '检查新文件' } });
    fireEvent.click(screen.getByRole('button', { name: '保存规则' }));
    expect(window.electron.runtimeSaveEventRule).toHaveBeenCalledWith(expect.objectContaining({ name: '证据规则' }));
    fireEvent.click(screen.getByRole('button', { name: '模拟一次事件' }));
    expect(window.electron.runtimeEmitEvent).toHaveBeenCalledWith(expect.objectContaining({ type: 'file-added', root: '/fixture' }));
  });
});
