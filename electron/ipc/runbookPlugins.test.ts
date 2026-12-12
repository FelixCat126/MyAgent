// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { RunbookPluginRegisterRequest } from '../../src/features/runbookPlugins/types';

const state = vi.hoisted(() => ({ userData: '', handlers: new Map<string, (...args: any[]) => any>() }));
vi.mock('electron', () => ({
  app: { getPath: () => state.userData },
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler) },
}));
import './customTools';
import './runbookPlugins';
import { CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE } from '../utils/customTools';

const template: RunbookPluginRegisterRequest = {
  templateVersion: 2,
  manifest: {
    id: 'real-adder', version: '1.0.0', apiVersion: '1.0.0', kind: 'plugin',
    inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] },
    outputSchema: { type: 'object', properties: { total: { type: 'number' } }, required: ['total'] }, permissions: [],
  },
  code: 'return { total: args.a + args.b };',
  tests: [{ name: 'two plus three', args: { a: 2, b: 3 }, expect: { equals: { total: 5 } } }],
};
const writer: RunbookPluginRegisterRequest = {
  ...template,
  manifest: { ...template.manifest, id: 'writer', permissions: ['writeFile'] },
};
const mirrorName = (id: string) => `runbook_plugin_${createHash('sha256').update(id).digest('hex').slice(0, 24)}`;

beforeAll(async () => {
  state.userData = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-runbook-plugins-'));
  const now = Date.now();
  await fs.writeFile(path.join(state.userData, 'runbook-plugins.json'), JSON.stringify({
    version: 1,
    plugins: [template, writer].map((plugin) => ({ ...plugin, enabled: true, createdAt: now, updatedAt: now })),
  }));
  await fs.writeFile(path.join(state.userData, 'custom-tools.json'), JSON.stringify({
    version: 1,
    tools: [template, writer].map((plugin) => ({
      id: `mirror-${plugin.manifest.id}`,
      name: mirrorName(plugin.manifest.id),
      description: `Runbook plugin ${plugin.manifest.id}`,
      inputSchema: plugin.manifest.inputSchema,
      code: plugin.code,
      tests: plugin.tests,
      enabled: true,
      createdAt: now,
    })),
  }));
  const listed = await state.handlers.get('runbookPlugins:list')!({});
  expect(listed.map((plugin: { manifest: { id: string } }) => plugin.manifest.id)).toEqual(expect.arrayContaining(['real-adder', 'writer']));
});

afterAll(async () => { await fs.rm(state.userData, { recursive: true, force: true }); });

describe('runbookPlugins IPC with preserved registries and no trusted code runtime', () => {
  it('lists and tests existing plugins without executing code, and blocks direct mirror IPC', async () => {
    const listed = await state.handlers.get('runbookPlugins:list')!({});
    expect(listed.map((plugin: { manifest: { id: string } }) => plugin.manifest.id)).toContain('real-adder');
    const tested = await state.handlers.get('runbookPlugins:test')!({}, { id: 'real-adder' });
    expect(tested).toMatchObject({ ok: true, result: { passed: false, pluginId: 'real-adder' } });
    expect(tested.result.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: '安全运行时', ok: false, detail: CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE }),
      expect.objectContaining({ name: 'two plus three', ok: false, detail: CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE }),
    ]));
    const executed = await state.handlers.get('runbookPlugins:execute')!({}, { id: 'real-adder', input: { a: 7, b: 8 } });
    expect(executed).toMatchObject({ ok: false, error: CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE });
    expect(await state.handlers.get('runbookPlugins:execute')!({}, { id: 'real-adder', input: { a: 'wrong', b: 8 } })).toMatchObject({ ok: false, code: 'PLUGIN_INPUT_INVALID' });

    const bypass = await state.handlers.get('custom-tools:execute')!({}, { name: mirrorName('real-adder'), args: { a: 7, b: 8 } });
    expect(bypass).toMatchObject({ ok: false });
    expect(bypass.error).toContain('统一执行入口');
    expect(bypass.error).not.toContain(template.code);
  });

  it('enforces enablement for test and execute, plus requested permissions', async () => {
    const denied = await state.handlers.get('runbookPlugins:execute')!({}, { id: 'real-adder', input: { a: 1, b: 2 }, capabilities: { network: true } });
    expect(denied).toMatchObject({ ok: false, code: 'PLUGIN_PERMISSION_DENIED' });
    expect(await state.handlers.get('runbookPlugins:set-enabled')!({}, { id: 'real-adder', enabled: false })).toMatchObject({ ok: true, plugin: { enabled: false } });
    expect(await state.handlers.get('runbookPlugins:execute')!({}, { id: 'real-adder', input: { a: 1, b: 2 } })).toMatchObject({ ok: false, code: 'PLUGIN_DISABLED' });
    expect(await state.handlers.get('runbookPlugins:test')!({}, { id: 'real-adder' })).toMatchObject({ ok: false, code: 'PLUGIN_DISABLED' });
    await state.handlers.get('runbookPlugins:set-enabled')!({}, { id: 'real-adder', enabled: true });

    const badOutput: RunbookPluginRegisterRequest = { ...template, manifest: { ...template.manifest, id: 'bad-output' }, code: 'return { wrong: 1 };', tests: [{ name: 'bad output', args: { a: 1, b: 2 } }] };
    const rejected = await state.handlers.get('runbookPlugins:register')!({}, badOutput);
    expect(rejected).toMatchObject({ ok: false, code: 'PLUGIN_TEST_FAILED', error: expect.stringContaining(CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE) });
    const listed = await state.handlers.get('runbookPlugins:list')!({});
    expect(listed.some((plugin: { manifest: { id: string } }) => plugin.manifest.id === 'bad-output')).toBe(false);
  });

  it('uses the same approval and exact version guards for test and execute', async () => {
    expect(await state.handlers.get('runbookPlugins:execute')!({}, { id: 'writer', input: { a: 2, b: 4 } })).toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' });
    expect(await state.handlers.get('runbookPlugins:test')!({}, { id: 'writer' })).toMatchObject({ ok: false, code: 'APPROVAL_REQUIRED' });
    expect(await state.handlers.get('runbookPlugins:execute')!({}, { id: 'writer', input: { a: 2, b: 4 }, approved: true, capabilities: { writeFile: true } })).toMatchObject({ ok: false, error: CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE });
    expect(await state.handlers.get('runbookPlugins:execute')!({}, { id: 'writer', version: '0.9.0', input: { a: 2, b: 4 }, approved: true })).toMatchObject({ ok: false, code: 'PLUGIN_VERSION_INCOMPATIBLE' });
  });
});
