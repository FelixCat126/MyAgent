import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { app, ipcMain } from 'electron';
import {
  RUNBOOK_PLUGINS_IPC_CHANNELS,
  type RunbookPluginErrorCode,
  type RunbookPluginExecuteRequest,
  type RunbookPluginExecuteResponse,
  type RunbookPluginExecutionResult,
  type RunbookPluginRecord,
  type RunbookPluginRegisterRequest,
  type RunbookPluginRegisterResponse,
  type RunbookPluginSetEnabledResponse,
  type RunbookPluginTemplate,
  type RunbookPluginTestResponse,
  type RunbookPluginTestResult,
} from '../../src/features/runbookPlugins/types';
import { authorizeRunbookPluginExecution } from '../../src/features/runbookPlugins/permissions';
import { assertRunbookPluginInput, assertRunbookPluginOutput } from '../../src/features/runbookPlugins/schema';
import { compareSemver } from '../../src/features/runbookPlugins/semver';
import { defineRunbookPlugin, migrateRunbookPluginTemplate, validateRunbookPluginManifest } from '../../src/features/runbookPlugins/sdk';
import {
  CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE,
  CustomToolRuntimeUnavailableError,
  deleteCustomTool,
  executeCustomToolForRunbook,
  installCustomTool,
  listCustomTools,
  setCustomToolEnabled,
  validateCustomTool,
  type CustomToolSpec,
} from '../utils/customTools';

interface StoredPlugin extends RunbookPluginRecord {
  sandboxName: string;
}

export class RunbookPluginServiceError extends Error {
  constructor(message: string, readonly code?: RunbookPluginErrorCode) {
    super(message);
    this.name = 'RunbookPluginServiceError';
  }
}

const loaded = new Map<string, StoredPlugin>();
let loadedOnce = false;
let queue: Promise<void> = Promise.resolve();

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const result = queue.then(operation, operation);
  queue = result.then(() => undefined, () => undefined);
  return result;
}

function registryPath(): string {
  return path.join(app.getPath('userData'), 'runbook-plugins.json');
}

function sandboxName(id: string): string {
  return `runbook_plugin_${createHash('sha256').update(id).digest('hex').slice(0, 24)}`;
}

function publicRecord(plugin: StoredPlugin): RunbookPluginRecord {
  const { sandboxName: _sandboxName, ...record } = plugin;
  return record;
}

function customSandboxInputSchema(schema: RunbookPluginTemplate['manifest']['inputSchema']): Record<string, unknown> {
  if (Array.isArray(schema)) return schema.map((item) => customSandboxInputSchema(item as Record<string, unknown>)) as unknown as Record<string, unknown>;
  if (!schema || typeof schema !== 'object') return schema;
  return Object.fromEntries(Object.entries(schema).map(([key, value]) => {
    if (key === 'type' && value === 'integer') return [key, 'number'];
    if (value && typeof value === 'object') return [key, customSandboxInputSchema(value as Record<string, unknown>)];
    return [key, value];
  }));
}

function sandboxSpec(plugin: RunbookPluginTemplate & { manifest: RunbookPluginTemplate['manifest'] }, name: string): Omit<CustomToolSpec, 'id' | 'createdAt' | 'enabled'> {
  return {
    name,
    description: `Runbook plugin ${plugin.manifest.id}@${plugin.manifest.version} (${plugin.manifest.kind})`,
    inputSchema: customSandboxInputSchema(plugin.manifest.inputSchema),
    code: plugin.code,
    tests: plugin.tests,
  };
}

async function ensureLoaded(): Promise<void> {
  if (loadedOnce) return;
  try {
    const raw = JSON.parse(await fs.readFile(registryPath(), 'utf8')) as { plugins?: Array<StoredPlugin & { enabled?: boolean; createdAt?: number; updatedAt?: number }> };
    for (const stored of raw.plugins ?? []) {
      const template = migrateRunbookPluginTemplate(stored);
      if (!template.manifest.id || loaded.has(template.manifest.id)) continue;
      loaded.set(template.manifest.id, {
        ...template,
        enabled: stored.enabled !== false,
        createdAt: stored.createdAt || Date.now(),
        updatedAt: stored.updatedAt || stored.createdAt || Date.now(),
        sandboxName: sandboxName(template.manifest.id),
      });
    }
  } catch { /* First run, missing registry, or an unreadable legacy registry. */ }
  loadedOnce = true;
}

async function persist(): Promise<void> {
  const file = registryPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify({ version: 1, plugins: [...loaded.values()] }, null, 2), { mode: 0o600 });
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch(() => undefined);
  }
}

function requirePlugin(id: string): StoredPlugin {
  const plugin = loaded.get(String(id || ''));
  if (!plugin) throw new RunbookPluginServiceError('插件不存在', 'PLUGIN_NOT_FOUND');
  return plugin;
}

async function removeMirror(name: string): Promise<void> {
  const mirror = (await listCustomTools()).find((tool) => tool.name === name);
  if (mirror) await deleteCustomTool(mirror.id);
}

export async function registerRunbookPlugin(input: RunbookPluginRegisterRequest): Promise<RunbookPluginRecord> {
  return serialized(async () => {
    const template = defineRunbookPlugin(input);
    const manifestErrors = validateRunbookPluginManifest(template.manifest);
    if (manifestErrors.length) throw new RunbookPluginServiceError(manifestErrors.join('；'), 'PLUGIN_VERSION_INCOMPATIBLE');
    const name = sandboxName(template.manifest.id);
    const spec = sandboxSpec(template, name);
    const validation = validateCustomTool(spec);
    if (!validation.passed) {
      throw new RunbookPluginServiceError(`插件测试未通过：${validation.checks.filter((check) => !check.ok).map((check) => `${check.name}(${check.detail})`).join('、')}`, 'PLUGIN_TEST_FAILED');
    }
    await ensureLoaded();
    const previous = loaded.get(template.manifest.id);
    if (previous && compareSemver(template.manifest.version, previous.manifest.version) < 0) {
      throw new RunbookPluginServiceError('不允许通过 register 降级插件；请显式注册兼容的迁移版本', 'PLUGIN_VERSION_INCOMPATIBLE');
    }
    await removeMirror(name);
    const mirror = await installCustomTool(spec);
    try {
      for (const test of template.tests) {
        if (test.expect?.rejects) continue;
        const output = await executeCustomToolForRunbook(name, test.args);
        try { assertRunbookPluginOutput(template.manifest.outputSchema, output); }
        catch (error) { throw new RunbookPluginServiceError(error instanceof Error ? error.message : String(error), 'PLUGIN_OUTPUT_INVALID'); }
      }
      const now = Date.now();
      const plugin: StoredPlugin = {
        ...template,
        enabled: input.enabled !== false,
        createdAt: previous?.createdAt ?? now,
        updatedAt: now,
        sandboxName: name,
      };
      if (!plugin.enabled) await setCustomToolEnabled(mirror.id, false);
      loaded.set(plugin.manifest.id, plugin);
      await persist();
      return publicRecord(plugin);
    } catch (error) {
      loaded.delete(template.manifest.id);
      if (previous) loaded.set(previous.manifest.id, previous);
      await removeMirror(name);
      if (previous) {
        const restored = await installCustomTool(sandboxSpec(previous, name));
        if (!previous.enabled) await setCustomToolEnabled(restored.id, false);
      }
      throw error;
    }
  });
}

export async function listRunbookPlugins(): Promise<RunbookPluginRecord[]> {
  return serialized(async () => {
    await ensureLoaded();
    return [...loaded.values()].sort((a, b) => b.updatedAt - a.updatedAt).map(publicRecord);
  });
}

export async function setRunbookPluginEnabled(id: string, enabled: boolean): Promise<RunbookPluginRecord> {
  return serialized(async () => {
    await ensureLoaded();
    const plugin = requirePlugin(id);
    const mirror = (await listCustomTools()).find((tool) => tool.name === plugin.sandboxName);
    if (!mirror) throw new RunbookPluginServiceError('插件沙箱镜像不存在，请重新注册', 'PLUGIN_NOT_FOUND');
    await setCustomToolEnabled(mirror.id, enabled);
    const updated = { ...plugin, enabled, updatedAt: Date.now() };
    loaded.set(plugin.manifest.id, updated);
    await persist();
    return publicRecord(updated);
  });
}

function authorizeStoredPlugin(plugin: StoredPlugin, request: RunbookPluginExecuteRequest): void {
  if (!plugin.enabled) throw new RunbookPluginServiceError('插件已禁用', 'PLUGIN_DISABLED');
  if (request.version && request.version !== plugin.manifest.version) {
    throw new RunbookPluginServiceError(`请求版本 ${request.version} 与注册版本 ${plugin.manifest.version} 不一致`, 'PLUGIN_VERSION_INCOMPATIBLE');
  }
  const authorization = authorizeRunbookPluginExecution(plugin.manifest, request);
  if (!authorization.allowed) throw new RunbookPluginServiceError(authorization.message, authorization.code);
}

async function executeStoredPlugin(plugin: StoredPlugin, request: RunbookPluginExecuteRequest): Promise<RunbookPluginExecutionResult> {
  authorizeStoredPlugin(plugin, request);
  if (!request.input || typeof request.input !== 'object' || Array.isArray(request.input)) {
    throw new RunbookPluginServiceError('插件 input 必须是对象', 'PLUGIN_INPUT_INVALID');
  }
  try { assertRunbookPluginInput(plugin.manifest.inputSchema, request.input); }
  catch (error) { throw new RunbookPluginServiceError(error instanceof Error ? error.message : String(error), 'PLUGIN_INPUT_INVALID'); }
  const output = await executeCustomToolForRunbook(plugin.sandboxName, request.input);
  try { assertRunbookPluginOutput(plugin.manifest.outputSchema, output); }
  catch (error) { throw new RunbookPluginServiceError(error instanceof Error ? error.message : String(error), 'PLUGIN_OUTPUT_INVALID'); }
  return {
    pluginId: plugin.manifest.id,
    version: plugin.manifest.version,
    kind: plugin.manifest.kind,
    output,
    executedAt: Date.now(),
  };
}

/** Tests are enabled-only and use the exact execution, schema and authorization boundary as execute. */
export async function testRunbookPlugin(id: string): Promise<RunbookPluginTestResult> {
  return serialized(async () => {
    await ensureLoaded();
    const plugin = requirePlugin(id);
    const baseRequest = { id: plugin.manifest.id, version: plugin.manifest.version, input: {} };
    authorizeStoredPlugin(plugin, baseRequest);
    const checks: RunbookPluginTestResult['checks'] = [
      { name: '安全运行时', ok: false, detail: CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE },
    ];
    if (!plugin.tests.length) checks.push({ name: '测试用例', ok: false, detail: '至少一个测试用例' });
    const results: unknown[] = [];
    for (const test of plugin.tests) {
      try {
        const result = await executeStoredPlugin(plugin, { ...baseRequest, input: test.args });
        if (test.expect?.rejects) throw new Error('预期失败但实际成功');
        if (test.expect?.equals !== undefined && JSON.stringify(result.output) !== JSON.stringify(test.expect.equals)) throw new Error(`结果不等：${JSON.stringify(result.output)}`);
        if (test.expect?.contains !== undefined && !JSON.stringify(result.output).includes(test.expect.contains)) throw new Error(`结果不包含 ${test.expect.contains}`);
        results.push(result.output);
        checks.push({ name: test.name, ok: true, detail: '通过' });
      } catch (error) {
        const runtimeUnavailable = error instanceof CustomToolRuntimeUnavailableError;
        if (test.expect?.rejects && !runtimeUnavailable) checks.push({ name: test.name, ok: true, detail: '按预期拒绝' });
        else checks.push({ name: test.name, ok: false, detail: error instanceof Error ? error.message : String(error) });
      }
    }
    return {
      pluginId: plugin.manifest.id,
      version: plugin.manifest.version,
      passed: checks.every((check) => check.ok),
      checks,
      results,
    };
  });
}

/** Main-thread Runbook executor entry. Host capability requests are authorized before any tool bridge is called. */
export async function executeRunbookPlugin(request: RunbookPluginExecuteRequest): Promise<RunbookPluginExecutionResult> {
  return serialized(async () => {
    await ensureLoaded();
    const plugin = requirePlugin(request?.id);
    return executeStoredPlugin(plugin, request);
  });
}

function failure(error: unknown): { ok: false; error: string; code?: RunbookPluginErrorCode } {
  return {
    ok: false,
    error: error instanceof Error ? error.message : String(error),
    ...(error instanceof RunbookPluginServiceError && error.code ? { code: error.code } : {}),
  };
}

ipcMain.handle(RUNBOOK_PLUGINS_IPC_CHANNELS.register, async (_event, arg: RunbookPluginRegisterRequest): Promise<RunbookPluginRegisterResponse> => {
  try { return { ok: true, plugin: await registerRunbookPlugin(arg) }; } catch (error) { return failure(error); }
});
ipcMain.handle(RUNBOOK_PLUGINS_IPC_CHANNELS.list, async () => listRunbookPlugins());
ipcMain.handle(RUNBOOK_PLUGINS_IPC_CHANNELS.setEnabled, async (_event, arg: { id: string; enabled: boolean }): Promise<RunbookPluginSetEnabledResponse> => {
  try { return { ok: true, plugin: await setRunbookPluginEnabled(arg.id, arg.enabled === true) }; } catch (error) { return failure(error); }
});
ipcMain.handle(RUNBOOK_PLUGINS_IPC_CHANNELS.test, async (_event, arg: { id: string }): Promise<RunbookPluginTestResponse> => {
  try { return { ok: true, result: await testRunbookPlugin(arg.id) }; } catch (error) { return failure(error); }
});
ipcMain.handle(RUNBOOK_PLUGINS_IPC_CHANNELS.execute, async (_event, arg: RunbookPluginExecuteRequest): Promise<RunbookPluginExecuteResponse> => {
  try { return { ok: true, result: await executeRunbookPlugin(arg) }; } catch (error) { return failure(error); }
});
