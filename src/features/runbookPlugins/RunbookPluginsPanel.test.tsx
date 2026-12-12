import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RunbookPluginsPanel } from './RunbookPluginsPanel';
import type { RunbookPluginRecord, RunbookPluginsAPI } from './types';

const plugin: RunbookPluginRecord = {
  templateVersion: 2,
  manifest: {
    id: 'writer', version: '1.1.0', apiVersion: '1.0.0', kind: 'plugin',
    inputSchema: { type: 'object', properties: {} }, outputSchema: { type: 'object' },
    permissions: ['network', 'writeFile'], sideEffects: ['audit-log'],
  },
  code: 'return {};', tests: [{ name: 'smoke', args: {} }], enabled: true, createdAt: 1, updatedAt: 1,
};

describe('RunbookPluginsPanel', () => {
  it('manages enablement, displays permissions, runs tests and migrates legacy templates', async () => {
    const api: RunbookPluginsAPI = {
      runbookPluginsList: vi.fn(async () => [plugin]),
      runbookPluginsSetEnabled: vi.fn(async ({ id }) => ({ ok: true as const, plugin: { ...plugin, manifest: { ...plugin.manifest, id }, enabled: false } })),
      runbookPluginsTest: vi.fn(async () => ({ ok: true as const, result: { pluginId: 'writer', version: '1.1.0', passed: true, checks: [{ name: 'smoke', ok: true, detail: '通过' }] } })),
      runbookPluginsRegister: vi.fn(async (template) => ({ ok: true as const, plugin: { ...plugin, ...template } })),
      runbookPluginsExecute: vi.fn(async () => ({ ok: true as const, result: { pluginId: 'writer', version: '1.1.0', kind: 'plugin', output: {}, executedAt: 2 } })),
    };
    render(<RunbookPluginsPanel api={api} />);
    expect(await screen.findByText('writer@1.1.0')).toBeInTheDocument();
    expect(screen.getByText(/network, writeFile, sideEffects/)).toBeInTheDocument();
    expect(screen.getByText('approval required')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '运行测试' }));
    await waitFor(() => expect(api.runbookPluginsTest).toHaveBeenCalledWith({ id: 'writer' }));
    expect(await screen.findByText(/smoke: 通过/)).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('writer enabled'));
    await waitFor(() => expect(api.runbookPluginsSetEnabled).toHaveBeenCalledWith({ id: 'writer', enabled: false }));

    const legacy = {
      manifest: { ...plugin.manifest, id: 'legacy', version: '1.0.0', permissions: { network: true }, sideEffects: undefined },
      code: 'return {};', tests: [{ name: 'legacy smoke', args: {} }],
    };
    fireEvent.change(screen.getByLabelText('插件模板 JSON'), { target: { value: JSON.stringify(legacy) } });
    fireEvent.click(screen.getByRole('button', { name: '迁移模板' }));
    await waitFor(() => expect(JSON.parse((screen.getByLabelText('插件模板 JSON') as HTMLTextAreaElement).value)).toEqual(expect.objectContaining({ templateVersion: 2 })));
    fireEvent.click(screen.getByRole('button', { name: '测试并注册插件' }));
    await waitFor(() => expect(api.runbookPluginsRegister).toHaveBeenCalled());
    const migrated = vi.mocked(api.runbookPluginsRegister).mock.calls[0][0];
    expect(migrated.templateVersion).toBe(2);
    expect(migrated.manifest.permissions).toEqual(['network']);
  });
});
