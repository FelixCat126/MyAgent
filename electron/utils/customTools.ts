import { app } from 'electron';
import fs from 'fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { McpTool } from '../../src/features/runtime/api';

export interface CustomToolTestCase {
  name: string;
  args: Record<string, unknown>;
  expect?: { equals?: unknown; contains?: string; rejects?: boolean };
}

export interface CustomToolSpec {
  id: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  code: string;
  tests: CustomToolTestCase[];
  enabled: boolean;
  createdAt: number;
}

export interface CustomToolCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface CustomToolValidation {
  passed: boolean;
  checks: CustomToolCheck[];
}

export const CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE = '未配置可信的隔离代码运行时，已默认禁止执行自定义工具和 Runbook 插件代码；已有配置与列表会保留，不会自动运行。';
export const RUNBOOK_MIRROR_EXECUTION_MESSAGE = 'Runbook 插件镜像不能通过自定义工具或 MCP 直接执行；请使用 Runbook 插件统一执行入口并完成权限与人工授权检查。';

const RUNBOOK_MIRROR_NAME = /^runbook_plugin_[a-f0-9]{24}$/;
const loaded = new Map<string, CustomToolSpec>();
let loadedOnce = false;

export class CustomToolRuntimeUnavailableError extends Error {
  constructor() {
    super(CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE);
    this.name = 'CustomToolRuntimeUnavailableError';
  }
}

export function isRunbookPluginMirrorName(name: string): boolean {
  return RUNBOOK_MIRROR_NAME.test(name);
}

function validateSource(code: string): void {
  if (!code.trim() || code.length > 50_000) throw new Error('工具源码为空或超过 50 KB');
}

function validateSchema(schema: Record<string, unknown>): void {
  if (schema.type !== 'object' || !schema.properties || typeof schema.properties !== 'object' || Array.isArray(schema.properties)) throw new Error('inputSchema 必须是 object 且含 properties');
  if (schema.required !== undefined && (!Array.isArray(schema.required) || schema.required.some((item) => typeof item !== 'string'))) throw new Error('inputSchema.required 必须是字符串数组');
}

function validateArgs(schema: Record<string, unknown>, args: Record<string, unknown>): void {
  const properties = schema.properties as Record<string, { type?: string }>;
  for (const required of (schema.required as string[] | undefined) ?? []) {
    if (args[required] === undefined || args[required] === null || args[required] === '') throw new Error(`缺少必填参数：${required}`);
  }
  for (const [key, value] of Object.entries(args)) {
    const expected = properties[key]?.type;
    if (!expected) continue;
    const actual = Array.isArray(value) ? 'array' : typeof value;
    if (actual !== expected) throw new Error(`参数 ${key} 应为 ${expected}，实际为 ${actual}`);
  }
}

export function validateCustomTool(spec: Omit<CustomToolSpec, 'id' | 'createdAt' | 'enabled'>): CustomToolValidation {
  const checks: CustomToolCheck[] = [];
  const check = (name: string, ok: boolean, detail: string) => { checks.push({ name, ok, detail }); };
  try {
    if (!/^[a-z][a-zA-Z0-9_-]{1,60}$/.test(spec.name)) throw new Error('工具名须以字母开头，仅含字母数字、下划线和连字符');
    check('工具名称', true, spec.name);
  } catch (error) { check('工具名称', false, error instanceof Error ? error.message : String(error)); }
  try { validateSchema(spec.inputSchema); check('参数 Schema', true, 'object'); }
  catch (error) { check('参数 Schema', false, error instanceof Error ? error.message : String(error)); }
  try { validateSource(spec.code); check('源码格式', true, '已保留源码，未执行'); }
  catch (error) { check('源码格式', false, error instanceof Error ? error.message : String(error)); }

  // node:vm and source filtering are not security boundaries. Do not evaluate untrusted code,
  // including test bodies, until a separately isolated runtime is available.
  check('安全运行时', false, CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE);
  if (!spec.tests.length) check('测试用例', false, '至少一个测试用例');
  for (const test of spec.tests) {
    try {
      validateArgs(spec.inputSchema, test.args);
      check(test.name, false, CUSTOM_TOOL_RUNTIME_UNAVAILABLE_MESSAGE);
    } catch (error) {
      if (test.expect?.rejects) check(test.name, true, '参数按预期拒绝；代码未执行');
      else check(test.name, false, error instanceof Error ? error.message : String(error));
    }
  }
  return { passed: checks.every((check) => check.ok), checks };
}

function filePath(): string {
  return path.join(app.getPath('userData'), 'custom-tools.json');
}

async function ensureLoaded(): Promise<void> {
  if (loadedOnce) return;
  try {
    const raw = JSON.parse(await fs.readFile(filePath(), 'utf8')) as { tools?: CustomToolSpec[] };
    for (const tool of raw.tools ?? []) loaded.set(tool.id, tool);
  } catch { /* First run or missing registry. */ }
  loadedOnce = true;
}

async function persist(): Promise<void> {
  const file = filePath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify({ version: 1, tools: [...loaded.values()] }, null, 2), { mode: 0o600 });
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch(() => {});
  }
}

export async function installCustomTool(input: Omit<CustomToolSpec, 'id' | 'createdAt' | 'enabled'>): Promise<CustomToolSpec> {
  const validation = validateCustomTool(input);
  if (!validation.passed) {
    const runtimeCheck = validation.checks.find((check) => check.name === '安全运行时' && !check.ok);
    if (runtimeCheck) throw new CustomToolRuntimeUnavailableError();
    throw new Error(`测试未通过：${validation.checks.filter((check) => !check.ok).map((check) => check.name).join('、')}`);
  }
  await ensureLoaded();
  if ([...loaded.values()].some((tool) => tool.name === input.name)) throw new Error('同名工具已存在');
  const tool: CustomToolSpec = { ...input, id: randomUUID(), enabled: true, createdAt: Date.now() };
  loaded.set(tool.id, tool);
  await persist();
  return tool;
}

export async function listCustomTools(): Promise<CustomToolSpec[]> {
  await ensureLoaded();
  return [...loaded.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export async function setCustomToolEnabled(id: string, enabled: boolean): Promise<void> {
  await ensureLoaded();
  const tool = loaded.get(id);
  if (!tool) throw new Error('工具不存在');
  loaded.set(id, { ...tool, enabled });
  await persist();
}

export async function deleteCustomTool(id: string): Promise<void> {
  await ensureLoaded();
  loaded.delete(id);
  await persist();
}

async function executeInstalledCustomTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  await ensureLoaded();
  const tool = [...loaded.values()].find((item) => item.name === name && item.enabled);
  if (!tool) throw new Error('工具不存在或已禁用');
  if (Buffer.byteLength(JSON.stringify(args)) > 1024 * 1024) throw new Error('工具参数超过 1 MB');
  validateArgs(tool.inputSchema, args);
  throw new CustomToolRuntimeUnavailableError();
}

export async function executeCustomTool(name: string, args: Record<string, unknown>): Promise<unknown> {
  if (isRunbookPluginMirrorName(name)) throw new Error(RUNBOOK_MIRROR_EXECUTION_MESSAGE);
  return executeInstalledCustomTool(name, args);
}

/** Main-process-only bridge called after RunbookPluginService has applied its unified checks. */
export async function executeCustomToolForRunbook(name: string, args: Record<string, unknown>): Promise<unknown> {
  if (!isRunbookPluginMirrorName(name)) throw new Error('Runbook 插件沙箱镜像无效');
  return executeInstalledCustomTool(name, args);
}

export async function listCustomMcpTools(): Promise<McpTool[]> {
  const tools = await listCustomTools();
  return tools.filter((tool) => tool.enabled).map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    // Untrusted code and Runbook mirrors must never inherit a read-only auto-execution path.
    readOnly: false,
    destructive: true,
  }));
}
