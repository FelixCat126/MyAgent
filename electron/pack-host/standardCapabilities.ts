import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveSelectedFile } from './pathPolicy';
import type { HostCapabilityRegistry } from './registry';

export const STANDARD_PACK_CAPABILITY_IDS = Object.freeze({
  chooseFiles: 'files.choose',
  readFile: 'files.read',
  writeDocument: 'documents.write',
});

export type PackFileExtension = 'xlsx' | 'csv' | 'docx' | 'pdf' | 'txt' | 'md' | 'png' | 'jpg' | 'jpeg';

export interface ChoosePackFilesInput {
  multiple?: boolean;
  accept?: PackFileExtension[];
}

export interface HostFileSelection {
  canceled: boolean;
  paths: readonly string[];
}

export interface SelectedPackFile {
  path: string;
  name: string;
  size: number;
}

export interface ChoosePackFilesResult {
  canceled: boolean;
  files: SelectedPackFile[];
}

export interface ReadPackFileInput {
  path: string;
  encoding?: 'utf8' | 'base64';
  maxBytes?: number;
}

export interface ReadPackFileResult {
  path: string;
  name: string;
  size: number;
  encoding: 'utf8' | 'base64';
  data: string;
}

export type PackDocumentFormat = 'txt' | 'md' | 'docx' | 'pdf';

export interface WritePackDocumentInput {
  path: string;
  format: PackDocumentFormat;
  content: string;
  overwrite?: boolean;
}

export interface WritePackDocumentResult {
  path: string;
  format: PackDocumentFormat;
  bytes: number;
}

export interface RenderPackDocumentInput {
  format: 'docx' | 'pdf';
  content: string;
}

export interface StandardPackHostAdapters {
  /** The embedding host normally implements this with Electron dialog.showOpenDialog. */
  chooseFiles(input: Readonly<Required<ChoosePackFilesInput>>): Promise<HostFileSelection>;
  /** Optional native renderers. No professional engine is called or migrated by this module. */
  renderDocument?(input: Readonly<RenderPackDocumentInput>): Promise<Uint8Array>;
  /** Host-owned sensitive-path rules, applied to user selections as well as broker paths. */
  deniedPaths?: readonly string[];
}

const ACCEPTED_EXTENSIONS = new Set<PackFileExtension>([
  'xlsx', 'csv', 'docx', 'pdf', 'txt', 'md', 'png', 'jpg', 'jpeg',
]);
const DEFAULT_READ_BYTES = 8 * 1024 * 1024;
const MAX_READ_BYTES = 64 * 1024 * 1024;
const MAX_DOCUMENT_BYTES = 64 * 1024 * 1024;

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('An object is required');
  const prototype = Object.getPrototypeOf(value) as object | null;
  if (prototype !== Object.prototype && prototype !== null) throw new Error('A plain object is required');
  if (Object.getOwnPropertySymbols(value).length) throw new Error('Symbol fields are not accepted');
  for (const key of Object.getOwnPropertyNames(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor)) throw new Error('Accessor fields are not accepted');
  }
  return value as Record<string, unknown>;
}

function onlyKeys(input: Record<string, unknown>, allowed: readonly string[]): void {
  if (Object.keys(input).some((key) => !allowed.includes(key))) throw new Error('Unknown input field');
}

function requiredPath(input: Record<string, unknown>): string {
  if (typeof input.path !== 'string' || !input.path || input.path.includes('\0')) throw new Error('A path is required');
  return input.path;
}

function validateChooseInput(value: unknown): ChoosePackFilesInput {
  const input = record(value);
  onlyKeys(input, ['multiple', 'accept']);
  if (input.multiple !== undefined && typeof input.multiple !== 'boolean') throw new Error('multiple must be boolean');
  if (input.accept !== undefined) {
    if (!Array.isArray(input.accept) || !input.accept.length || input.accept.length > ACCEPTED_EXTENSIONS.size
      || input.accept.some((extension) => typeof extension !== 'string' || !ACCEPTED_EXTENSIONS.has(extension as PackFileExtension))
      || new Set(input.accept).size !== input.accept.length) {
      throw new Error('accept contains unsupported or duplicate extensions');
    }
  }
  return {
    ...(input.multiple !== undefined ? { multiple: input.multiple as boolean } : {}),
    ...(input.accept ? { accept: [...input.accept] as PackFileExtension[] } : {}),
  };
}

function validateReadInput(value: unknown): ReadPackFileInput {
  const input = record(value);
  onlyKeys(input, ['path', 'encoding', 'maxBytes']);
  const filePath = requiredPath(input);
  if (input.encoding !== undefined && input.encoding !== 'utf8' && input.encoding !== 'base64') {
    throw new Error('Unsupported file encoding');
  }
  if (input.maxBytes !== undefined && (!Number.isSafeInteger(input.maxBytes)
    || Number(input.maxBytes) < 1 || Number(input.maxBytes) > MAX_READ_BYTES)) {
    throw new Error('maxBytes exceeds the host limit');
  }
  return {
    path: filePath,
    ...(input.encoding ? { encoding: input.encoding as 'utf8' | 'base64' } : {}),
    ...(input.maxBytes !== undefined ? { maxBytes: Number(input.maxBytes) } : {}),
  };
}

function validateDocumentInput(value: unknown): WritePackDocumentInput {
  const input = record(value);
  onlyKeys(input, ['path', 'format', 'content', 'overwrite']);
  const outputPath = requiredPath(input);
  if (!['txt', 'md', 'docx', 'pdf'].includes(String(input.format))) throw new Error('Unsupported document format');
  if (typeof input.content !== 'string' || Buffer.byteLength(input.content, 'utf8') > MAX_DOCUMENT_BYTES) {
    throw new Error('Document content exceeds the host limit');
  }
  if (input.overwrite !== undefined && typeof input.overwrite !== 'boolean') throw new Error('overwrite must be boolean');
  return {
    path: outputPath,
    format: input.format as PackDocumentFormat,
    content: input.content,
    ...(input.overwrite !== undefined ? { overwrite: input.overwrite as boolean } : {}),
  };
}

async function writeDocument(destination: string, bytes: Uint8Array, overwrite: boolean): Promise<void> {
  if (!bytes.byteLength || bytes.byteLength > MAX_DOCUMENT_BYTES) throw new Error('Rendered document size is invalid');
  if (!overwrite) {
    // wx refuses to follow an existing final-component symlink or replace an existing file.
    await fs.writeFile(destination, bytes, { flag: 'wx', mode: 0o600 });
    return;
  }
  const temporary = path.join(path.dirname(destination), `.${path.basename(destination)}.${randomUUID()}.tmp`);
  try {
    await fs.writeFile(temporary, bytes, { flag: 'wx', mode: 0o600 });
    // rename replaces a raced final symlink itself rather than following its target.
    await fs.rename(temporary, destination);
  } finally {
    await fs.unlink(temporary).catch(() => undefined);
  }
}

/**
 * Registers only generic host primitives. Parsing, legal/finance workflows, and
 * professional document engines remain outside the capability security boundary.
 */
export function registerStandardPackHostCapabilities(
  registry: HostCapabilityRegistry,
  adapters: StandardPackHostAdapters,
): HostCapabilityRegistry {
  const selectionDeniedPaths = Object.freeze([...(adapters.deniedPaths ?? [])]);

  registry.register<ChoosePackFilesInput, ChoosePackFilesResult>({
    capabilityId: STANDARD_PACK_CAPABILITY_IDS.chooseFiles,
    apiVersion: '1.0.0',
    permission: 'files.read',
    validateInput: validateChooseInput,
    execute: async (input) => {
      const selected = await adapters.chooseFiles({
        multiple: input.multiple ?? false,
        accept: [...(input.accept ?? [])],
      });
      if (selected.canceled || !selected.paths.length) return { canceled: true, files: [] };
      const files: SelectedPackFile[] = [];
      const seen = new Set<string>();
      for (const selectedPath of selected.paths) {
        const resolved = await resolveSelectedFile(selectedPath, selectionDeniedPaths);
        if (seen.has(resolved.path)) continue;
        seen.add(resolved.path);
        files.push({ path: resolved.path, name: path.basename(resolved.path), size: resolved.size });
      }
      return { canceled: false, files };
    },
  });

  registry.register<ReadPackFileInput, ReadPackFileResult>({
    capabilityId: STANDARD_PACK_CAPABILITY_IDS.readFile,
    apiVersion: '1.0.0',
    permission: 'files.read',
    validateInput: validateReadInput,
    resolveAccess: (input) => ({ kind: 'file.read', path: input.path }),
    execute: async (input, context) => {
      if (context.access.kind !== 'file.read') throw new Error('Read access was not resolved');
      const stat = await fs.stat(context.access.path);
      const limit = input.maxBytes ?? DEFAULT_READ_BYTES;
      if (!stat.isFile() || stat.size > limit) throw new Error('The file exceeds the read limit');
      const bytes = await fs.readFile(context.access.path);
      if (bytes.byteLength > limit) throw new Error('The file grew beyond the read limit');
      const encoding = input.encoding ?? 'utf8';
      return {
        path: context.access.path,
        name: path.basename(context.access.path),
        size: bytes.byteLength,
        encoding,
        data: encoding === 'base64' ? bytes.toString('base64') : bytes.toString('utf8'),
      };
    },
  });

  registry.register<WritePackDocumentInput, WritePackDocumentResult>({
    capabilityId: STANDARD_PACK_CAPABILITY_IDS.writeDocument,
    apiVersion: '1.0.0',
    permission: 'documents.write',
    validateInput: validateDocumentInput,
    resolveAccess: (input) => ({ kind: 'file.write', path: input.path }),
    execute: async (input, context) => {
      if (context.access.kind !== 'file.write') throw new Error('Write access was not resolved');
      let bytes: Uint8Array;
      if (input.format === 'txt' || input.format === 'md') {
        bytes = Buffer.from(input.content, 'utf8');
      } else {
        if (!adapters.renderDocument) throw new Error('No native document renderer is registered');
        bytes = await adapters.renderDocument({ format: input.format, content: input.content });
        if (!(bytes instanceof Uint8Array)) throw new Error('The document renderer returned invalid bytes');
      }
      await writeDocument(context.access.path, bytes, input.overwrite ?? false);
      return { path: context.access.path, format: input.format, bytes: bytes.byteLength };
    },
  });

  return registry;
}
