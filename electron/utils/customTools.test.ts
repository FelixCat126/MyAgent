// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { CustomToolSpec } from './customTools';

const state = vi.hoisted(() => ({ userData: '' }));
vi.mock('electron', () => ({ app: { getPath: () => state.userData } }));
import {
  CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE,
  executeCustomTool,
  executeCustomToolForRunbook,
  installCustomTool,
  listCustomMcpTools,
  listCustomTools,
  setCustomToolEnabled,
  validateCustomTool,
} from './customTools';

const spec = (patch: Partial<Omit<CustomToolSpec, 'id' | 'createdAt' | 'enabled'>> = {}): Omit<CustomToolSpec, 'id' | 'createdAt' | 'enabled'> => ({
  name: 'sum',
  description: 'sum',
  inputSchema: { type: 'object', properties: { a: { type: 'number' }, b: { type: 'number' } }, required: ['a', 'b'] },
  code: 'return args.a + args.b;',
  tests: [{ name: 'sum', args: { a: 2, b: 3 }, expect: { equals: 5 } }],
  ...patch,
});
let fixture = '';
beforeEach(async () => { fixture = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-custom-tools-')); state.userData = fixture; });
afterEach(async () => { await fs.rm(fixture, { recursive: true, force: true }); });

describe('custom tool security boundary', () => {
  it('keeps static checks but refuses to evaluate code without a trusted isolated runtime', () => {
    const validation = validateCustomTool(spec());
    expect(validation.passed).toBe(false);
    expect(validation.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: '工具名称', ok: true }),
      expect.objectContaining({ name: '参数 Schema', ok: true }),
      expect.objectContaining({ name: '安全运行时', ok: false, detail: CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE }),
      expect.objectContaining({ name: 'sum', ok: false, detail: CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE }),
    ]));
    expect(validateCustomTool(spec({ code: 'for(;;){}' })).passed).toBe(false);
    expect(validateCustomTool(spec({ tests: [{ name: 'missing', args: { a: 2 }, expect: { rejects: true } }] })).passed).toBe(false);
  });

  it.each([
    {
      label: 'array host prototype access',
      code: "return args.items.constructor.constructor('return 7')();",
    },
    {
      label: 'string concatenated property access',
      code: "return args.items['constr' + 'uctor']['constr' + 'uctor']('return 8')();",
    },
  ])('rejects $label without running it or reflecting source details', ({ code }) => {
    const validation = validateCustomTool(spec({
      inputSchema: { type: 'object', properties: { items: { type: 'array' } }, required: ['items'] },
      code,
      tests: [{ name: 'untrusted code', args: { items: [] }, expect: { rejects: true } }],
    }));
    expect(validation.passed).toBe(false);
    expect(validation.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ name: 'untrusted code', ok: false, detail: CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE }),
    ]));
    expect(JSON.stringify(validation)).not.toContain('constructor');
    expect(JSON.stringify(validation)).not.toContain('constr');
  });

  it('preserves existing registry data while refusing execution, installation and mirror bypasses', async () => {
    const mirrorName = 'runbook_plugin_0123456789abcdef01234567';
    const existing: CustomToolSpec = { ...spec(), id: 'existing-sum', enabled: true, createdAt: 1 };
    const mirror: CustomToolSpec = { ...spec({ name: mirrorName }), id: 'existing-mirror', enabled: true, createdAt: 2 };
    await fs.writeFile(path.join(fixture, 'custom-tools.json'), JSON.stringify({ version: 1, tools: [existing, mirror] }));

    expect((await listCustomTools()).map((tool) => tool.name)).toEqual(expect.arrayContaining(['sum', mirrorName]));
    await expect(executeCustomTool('sum', { a: 4, b: 6 })).rejects.toThrow(CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE);
    await expect(installCustomTool(spec({ name: 'another' }))).rejects.toThrow(CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE);
    expect((await listCustomTools()).filter((tool) => tool.name === 'another')).toHaveLength(0);

    const mcpTools = await listCustomMcpTools();
    expect(mcpTools).toHaveLength(2);
    expect(mcpTools.every((tool) => tool.readOnly === false && tool.destructive === true)).toBe(true);
    await expect(executeCustomTool(mirrorName, { a: 1, b: 2 })).rejects.toThrow('统一执行入口');
    await expect(executeCustomToolForRunbook(mirrorName, { a: 1, b: 2 })).rejects.toThrow(CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE);

    await setCustomToolEnabled(existing.id, false);
    await expect(executeCustomTool('sum', { a: 1, b: 2 })).rejects.toThrow('禁用');
    const preserved = await listCustomTools();
    expect(preserved).toHaveLength(2);
    expect(preserved.find((tool) => tool.id === existing.id)?.enabled).toBe(false);
  });
});
