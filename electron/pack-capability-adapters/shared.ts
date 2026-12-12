import fs from 'node:fs/promises';
import path from 'node:path';
import type { PackCapabilityInvocation } from '../pack-execution';
import type { CapabilityExecutionContext } from '../pack-host';
import { resolveSelectedFile } from '../pack-host';
import { canonicalJson } from '../../src/features/entitlement/canonical';
import { hashFile, openRegularFile, assertStableFile, sha256Bytes, writeExclusiveBuffer } from '../pack-capabilities/io';
import { newRelativeFile, resolveExisting, resolveRoot, type RootContext } from '../pack-capabilities/paths';
import { PackCapabilityError, throwIfAborted } from '../pack-capabilities/errors';

export const MAX_BYTES = 128 * 1024 * 1024;
export const MAX_RESOURCE_BYTES = 1024 * 1024;
export const IDEMPOTENT_WRITE = { allowSameContent: true } as const;
export const IMAGE_TYPES = new Set(['image/png', 'image/jpeg']);
export type Json = Record<string, unknown>;

export interface AdapterExecution {
  executionId: string;
  declarationId: string;
  stepId?: string;
  idempotencyKey: string;
  stepOutputs: PackCapabilityInvocation['stepOutputs'];
  engineCheckpoint?: unknown;
  executionPurpose?: PackCapabilityInvocation['executionPurpose'];
  deliveryScope?: PackCapabilityInvocation['deliveryScope'];
  /** Host-only source grants retained for frozen-source verification. */
  sourceGrantIds?: readonly string[];
  /** Internal only; never copied into capability output or checkpoints. */
  signal?: AbortSignal;
}

export function record(value: unknown): Json {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('职业能力输入必须是对象');
  return value as Json;
}

export function array<T = unknown>(value: unknown): T[] {
  if (!Array.isArray(value)) throw new Error('职业能力输入必须是数组');
  return value as T[];
}

export function text(value: unknown, label: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${label}不能为空`);
  return value;
}

export function safeId(value: string): string {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(value)) throw new Error('任务或来源标识无效');
  return value;
}

export function fileMime(filePath: string): string {
  const extension = path.extname(filePath).toLowerCase();
  return extension === '.docx' ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    : extension === '.xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      : extension === '.pdf' ? 'application/pdf' : extension === '.json' ? 'application/json'
        : extension === '.png' ? 'image/png' : extension === '.jpg' || extension === '.jpeg' ? 'image/jpeg'
          : extension === '.zip' ? 'application/zip' : 'text/plain';
}

export function outputRoot(context: CapabilityExecutionContext): string {
  if (!context.grant.outputRoot) throw new Error('该职业能力缺少宿主输出目录授权');
  return context.grant.outputRoot;
}

export async function rootContext(root: string): Promise<RootContext> {
  return resolveRoot(root);
}

export function digestOnly(value: { path: string; size: number; sha256: string }): { path: string; size: number; sha256: string } {
  return { path: value.path, size: value.size, sha256: value.sha256 };
}

export async function existingDigest(
  context: RootContext,
  target: string,
  signal?: AbortSignal,
): Promise<{ path: string; size: number; sha256: string } | undefined> {
  throwIfAborted(signal);
  const info = await fs.lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (!info) return undefined;
  return digestOnly(await hashFile(context, target, MAX_BYTES, signal));
}

export interface IdempotentArtifactOperation {
  context: RootContext;
  target: string;
  existing?: { path: string; size: number; sha256: string };
  finish(): Promise<void>;
}

async function readIdempotencyReceipt(context: RootContext, target: string, signal?: AbortSignal): Promise<Json | undefined> {
  const info = await fs.lstat(target).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  });
  if (!info) return undefined;
  const source = await openRegularFile(context, target, 4096, signal);
  try {
    const bytes = await source.handle.readFile();
    const after = await source.handle.stat();
    assertStableFile(source.before, after, bytes.length);
    const parsed: unknown = JSON.parse(bytes.toString('utf8'));
    return record(parsed);
  } finally {
    await source.handle.close();
  }
}

/** Binds an artifact name to its stable step key before a potentially non-deterministic render. */
export async function beginIdempotentArtifact(
  root: string,
  directory: string,
  relativePath: string,
  input: unknown,
  execution: AdapterExecution,
): Promise<IdempotentArtifactOperation> {
  const signal = execution.signal;
  throwIfAborted(signal);
  const context = await rootContext(root);
  const target = await newRelativeFile(context, directory, relativePath, signal, true);
  const receiptTarget = await newRelativeFile(
    context,
    path.dirname(target),
    `.${path.basename(target)}.idempotency.json`,
    signal,
    true,
  );
  const expected = {
    schemaVersion: 1,
    idempotencyKey: execution.idempotencyKey,
    inputSha256: sha256Bytes(Buffer.from(canonicalJson(input), 'utf8')),
  };
  const receiptBytes = Buffer.from(`${JSON.stringify(expected)}\n`, 'utf8');
  const writeReceipt = async () => writeExclusiveBuffer(context, receiptTarget, receiptBytes, 4096, signal, IDEMPOTENT_WRITE);
  const receipt = await readIdempotencyReceipt(context, receiptTarget, signal);
  let receiptReady = receipt !== undefined;
  if (receipt && (receipt.schemaVersion !== expected.schemaVersion
    || receipt.idempotencyKey !== expected.idempotencyKey || receipt.inputSha256 !== expected.inputSha256
    || Object.keys(receipt).length !== Object.keys(expected).length)) {
    throw new PackCapabilityError('ALREADY_EXISTS', 'Refusing to bind an artifact name to different content');
  }
  const existing = await existingDigest(context, target, signal);
  if (existing && receiptReady) {
    return { context, target, existing, finish: async () => undefined };
  }
  if (!receiptReady && !existing) {
    await writeReceipt();
    receiptReady = true;
  }
  return {
    context,
    target,
    finish: async () => {
      if (!receiptReady) {
        await writeReceipt();
        receiptReady = true;
      }
    },
  };
}

export async function writeJson(context: RootContext, directory: string, name: string, value: unknown, signal?: AbortSignal) {
  const target = await newRelativeFile(context, directory, name, signal, true);
  return writeExclusiveBuffer(context, target, Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8'), MAX_BYTES, signal, IDEMPOTENT_WRITE);
}

export async function copyExclusive(context: RootContext, source: string, destination: string, signal?: AbortSignal) {
  const sourceInfo = await resolveExisting(context, source, 'file');
  const target = await newRelativeFile(context, path.dirname(destination), path.basename(destination), signal, true);
  throwIfAborted(signal);
  try { await fs.link(sourceInfo.path, target); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  const actual = await hashFile(context, target, MAX_BYTES, signal);
  const expected = await hashFile(context, sourceInfo.path, MAX_BYTES, signal);
  if (actual.sha256 !== expected.sha256 || actual.size !== expected.size) throw new Error('复制来源的哈希不一致');
  return digestOnly(actual);
}

export async function authorizedSource(grant: CapabilityExecutionContext['grant'], input: string): Promise<string> {
  const source = await resolveSelectedFile(input);
  const allowed = grant.sourcePaths ?? [];
  const allowedReal = await Promise.all(allowed.map((candidate) => fs.realpath(candidate).catch(() => '')));
  if (!allowedReal.includes(source.path)) throw new Error('来源文件不属于本次用户选择授权');
  return source.path;
}

export function sourceName(value: unknown, index: number): string {
  const raw = text(value, '来源文件名');
  const normalized = raw.replace(/[^A-Za-z0-9._\u4e00-\u9fff-]/g, '-').replace(/^\.+/, '');
  return `${String(index + 1).padStart(3, '0')}-${normalized || 'source'}`.slice(0, 180);
}

export function generatedArtifactType(filePath: string): string {
  switch (path.extname(filePath).toLowerCase()) {
    case '.docx': return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case '.pdf': return 'application/pdf';
    case '.xlsx': return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case '.csv': return 'text/csv';
    case '.json': return 'application/json';
    case '.md': return 'text/markdown';
    default: return 'text/plain';
  }
}
