import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  evidenceBundleArtifactInputs,
  researchArtifactInputs,
  runtimeTaskArtifactInputs,
  type EvidenceBundleImportShape,
  type EvidenceImportOptions,
  type ResearchReportImportShape,
  type RuntimeTaskImportShape,
} from './imports';
import type {
  EvidenceArtifact,
  EvidenceArtifactKind,
  EvidenceArtifactQuery,
  EvidenceCleanupPreview,
  EvidenceCleanupResult,
  EvidenceExportResult,
  EvidenceImportResult,
  EvidenceRetentionPolicy,
  EvidenceStorageStats,
  EvidenceUndoRecord,
  EvidenceUndoResult,
  RegisterEvidenceArtifactInput,
} from './types';

export const DEFAULT_MAX_ARTIFACT_BYTES = 100 * 1024 * 1024;
export const DEFAULT_CLEANUP_PREVIEW_TTL_MS = 15 * 60 * 1000;
const INDEX_VERSION = 1;
const MANIFEST_VERSION = 1;
const KINDS = new Set<EvidenceArtifactKind>([
  'runtime-task', 'research', 'evidence-bundle', 'document', 'image', 'audio', 'video', 'export', 'other',
]);
const SAFE_ID = /^[a-zA-Z0-9_-]{1,128}$/;
const SHA256 = /^[a-f0-9]{64}$/;

interface RepositoryOptions {
  maxBytes?: number;
  previewTtlMs?: number;
  now?: () => number;
}

interface IndexFile {
  version: number;
  updatedAt: number;
  artifacts: EvidenceArtifact[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function copyArtifact(artifact: EvidenceArtifact): EvidenceArtifact {
  return { ...artifact, ...(artifact.source ? { source: { ...artifact.source } } : {}) };
}

function bounded(value: unknown, maximum: number): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value.trim().slice(0, maximum);
}

function validId(value: unknown, label: string): string {
  if (typeof value !== 'string' || !SAFE_ID.test(value)) throw new Error(`${label} is invalid`);
  return value;
}

function validHash(value: unknown): value is string {
  return typeof value === 'string' && SHA256.test(value);
}

function timestamp(value: number | string | undefined, endOfDay = false): number | undefined {
  if (value === undefined || value === '') return undefined;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Date filter is invalid');
    return value;
  }
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  const parsed = Date.parse(dateOnly ? `${value}T00:00:00.000Z` : value);
  if (!Number.isFinite(parsed)) throw new Error('Date filter is invalid');
  return parsed + (dateOnly && endOfDay ? 86_399_999 : 0);
}

function isInside(root: string, candidate: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return Boolean(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
}

async function exists(filePath: string): Promise<boolean> {
  try {
    await fs.lstat(filePath);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

async function hashFile(filePath: string): Promise<{ sha256: string; size: number }> {
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of await fs.open(filePath, 'r').then((handle) => handle.createReadStream())) {
    const bytes = chunk as Buffer;
    size += bytes.length;
    hash.update(bytes);
  }
  return { sha256: hash.digest('hex'), size };
}

async function writeFileAtomic(filePath: string, content: string | Uint8Array): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const temporary = path.join(path.dirname(filePath), `.${path.basename(filePath)}.${process.pid}.${randomUUID()}.tmp`);
  let handle: fs.FileHandle | undefined;
  try {
    handle = await fs.open(temporary, 'wx');
    await handle.writeFile(content);
    await handle.sync();
    await handle.close();
    handle = undefined;
    await fs.rename(temporary, filePath);
  } finally {
    await handle?.close().catch(() => undefined);
    await fs.rm(temporary, { force: true }).catch(() => undefined);
  }
}

async function writeJsonAtomic(filePath: string, value: unknown): Promise<void> {
  await writeFileAtomic(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

async function readJson(filePath: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(filePath, 'utf8')) as unknown;
}

function normalizeSource(source: RegisterEvidenceArtifactInput['source']): EvidenceArtifact['source'] {
  if (!source || typeof source !== 'object') return undefined;
  const normalized = {
    ...(bounded(source.adapter, 40) ? { adapter: source.adapter } : {}),
    ...(bounded(source.taskId, 300) ? { taskId: source.taskId } : {}),
    ...(bounded(source.bundleId, 300) ? { bundleId: source.bundleId } : {}),
    ...(bounded(source.sourceId, 300) ? { sourceId: source.sourceId } : {}),
    ...(bounded(source.ref, 300) ? { ref: source.ref } : {}),
    ...(bounded(source.uri, 4000) ? { uri: source.uri } : {}),
  };
  return Object.keys(normalized).length ? normalized : undefined;
}

function isArtifact(value: unknown): value is EvidenceArtifact {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<EvidenceArtifact>;
  return typeof item.id === 'string' && SAFE_ID.test(item.id)
    && validHash(item.sha256)
    && typeof item.size === 'number' && Number.isSafeInteger(item.size) && item.size >= 0
    && typeof item.mimeType === 'string' && item.mimeType.length > 0 && item.mimeType.length <= 255
    && item.mimetype === item.mimeType
    && typeof item.name === 'string' && item.name.length > 0 && item.name.length <= 255
    && !/[/\\\u0000-\u001f]/.test(item.name) && item.name !== '.' && item.name !== '..'
    && typeof item.workspaceId === 'string' && item.workspaceId.length > 0 && item.workspaceId.length <= 200
    && typeof item.kind === 'string' && KINDS.has(item.kind)
    && typeof item.createdAt === 'number' && Number.isFinite(item.createdAt) && item.createdAt >= 0
    && (item.archivedAt === undefined || (typeof item.archivedAt === 'number' && Number.isFinite(item.archivedAt)))
    && (item.text === undefined || (typeof item.text === 'string' && item.text.length <= 20_000));
}

function isUndoRecord(value: unknown): value is EvidenceUndoRecord {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<EvidenceUndoRecord>;
  return typeof item.id === 'string' && SAFE_ID.test(item.id)
    && typeof item.previewId === 'string' && SAFE_ID.test(item.previewId)
    && ['prepared', 'completed', 'undone'].includes(item.status ?? '')
    && Array.isArray(item.artifacts) && item.artifacts.every(isArtifact)
    && Array.isArray(item.blobs) && item.blobs.every((blob) => validHash(blob?.sha256) && Number.isSafeInteger(blob?.size) && blob.size >= 0);
}

/**
 * Main-process-only local repository. There is deliberately no permanent-delete API:
 * cleanup moves data into an undo area and manifests remain the rebuild source of truth.
 */
export class LocalEvidenceRepository {
  readonly root: string;
  readonly maxBytes: number;
  private readonly previewTtlMs: number;
  private readonly now: () => number;
  private readonly objectsDir: string;
  private readonly manifestsDir: string;
  private readonly previewsDir: string;
  private readonly undoDir: string;
  private readonly quarantineDir: string;
  private readonly incomingDir: string;
  private readonly indexPath: string;
  private artifacts: EvidenceArtifact[] = [];
  private tail: Promise<void> = Promise.resolve();
  private readonly ready: Promise<void>;

  constructor(root: string, options: RepositoryOptions = {}) {
    if (!path.isAbsolute(root)) throw new Error('Evidence repository root must be absolute');
    this.root = path.resolve(root);
    this.maxBytes = options.maxBytes ?? DEFAULT_MAX_ARTIFACT_BYTES;
    if (!Number.isSafeInteger(this.maxBytes) || this.maxBytes < 1 || this.maxBytes > DEFAULT_MAX_ARTIFACT_BYTES) {
      throw new Error(`maxBytes must be between 1 and ${DEFAULT_MAX_ARTIFACT_BYTES}`);
    }
    this.previewTtlMs = options.previewTtlMs ?? DEFAULT_CLEANUP_PREVIEW_TTL_MS;
    this.now = options.now ?? Date.now;
    this.objectsDir = path.join(this.root, 'objects');
    this.manifestsDir = path.join(this.root, 'manifests');
    this.previewsDir = path.join(this.root, 'previews');
    this.undoDir = path.join(this.root, 'undo');
    this.quarantineDir = path.join(this.root, 'quarantine');
    this.incomingDir = path.join(this.root, 'incoming');
    this.indexPath = path.join(this.root, 'index.json');
    this.ready = this.initialize();
  }

  async whenReady(): Promise<void> {
    await this.ready;
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(async () => {
      await this.ready;
      return operation();
    });
    this.tail = result.then(() => undefined, () => undefined);
    return result;
  }

  private objectPath(sha256: string, base = this.objectsDir): string {
    if (!validHash(sha256)) throw new Error('SHA-256 is invalid');
    const result = path.join(base, sha256.slice(0, 2), sha256);
    if (!isInside(base, result)) throw new Error('Unsafe object path');
    return result;
  }

  private manifestPath(id: string, base = this.manifestsDir): string {
    validId(id, 'Artifact id');
    const result = path.join(base, `${id}.json`);
    if (!isInside(base, result)) throw new Error('Unsafe manifest path');
    return result;
  }

  private undoRecordPath(id: string): string {
    validId(id, 'Undo id');
    const result = path.join(this.undoDir, id, 'undo.json');
    if (!isInside(this.undoDir, result)) throw new Error('Unsafe undo path');
    return result;
  }

  private previewPath(id: string): string {
    validId(id, 'Preview id');
    const result = path.join(this.previewsDir, `${id}.json`);
    if (!isInside(this.previewsDir, result)) throw new Error('Unsafe preview path');
    return result;
  }

  private async quarantine(filePath: string, label: string): Promise<void> {
    if (!(await exists(filePath))) return;
    const destinationDir = path.join(this.quarantineDir, `${this.now()}-${randomUUID()}`);
    await fs.mkdir(destinationDir, { recursive: true });
    await fs.rename(filePath, path.join(destinationDir, `${label}${path.extname(filePath) || '.bin'}`));
  }

  private async initialize(): Promise<void> {
    await Promise.all([
      fs.mkdir(this.objectsDir, { recursive: true }), fs.mkdir(this.manifestsDir, { recursive: true }),
      fs.mkdir(this.previewsDir, { recursive: true }), fs.mkdir(this.undoDir, { recursive: true }),
      fs.mkdir(this.quarantineDir, { recursive: true }), fs.mkdir(this.incomingDir, { recursive: true }),
    ]);
    if (await exists(this.indexPath)) {
      try {
        const index = await readJson(this.indexPath) as Partial<IndexFile>;
        if (index.version !== INDEX_VERSION || !Array.isArray(index.artifacts)) throw new Error('Invalid index');
      } catch {
        await this.quarantine(this.indexPath, 'index');
      }
    }
    await this.recoverPreparedCleanups();
    this.artifacts = await this.rebuildFromManifests();
    await this.writeIndex();
  }

  private async rebuildFromManifests(): Promise<EvidenceArtifact[]> {
    const result: EvidenceArtifact[] = [];
    const verified = new Map<string, boolean>();
    let names: string[] = [];
    try {
      names = await fs.readdir(this.manifestsDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    for (const name of names.sort()) {
      if (!name.endsWith('.json')) continue;
      const manifestPath = path.join(this.manifestsDir, name);
      let artifact: EvidenceArtifact | undefined;
      try {
        const manifest = await readJson(manifestPath) as { version?: number; artifact?: unknown };
        if (manifest.version !== MANIFEST_VERSION || !isArtifact(manifest.artifact)) throw new Error('Invalid manifest');
        if (manifest.artifact.id !== name.slice(0, -5)) throw new Error('Manifest id mismatch');
        artifact = copyArtifact(manifest.artifact);
        const objectPath = this.objectPath(artifact.sha256);
        if (!verified.has(artifact.sha256)) {
          let valid = false;
          try {
            const stat = await fs.lstat(objectPath);
            if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Object is not a regular file');
            const actual = await hashFile(objectPath);
            valid = actual.sha256 === artifact.sha256 && actual.size === artifact.size;
          } catch {
            valid = false;
          }
          verified.set(artifact.sha256, valid);
          if (!valid && (await exists(objectPath))) await this.quarantine(objectPath, artifact.sha256);
        }
        if (!verified.get(artifact.sha256)) throw new Error('Object failed integrity verification');
        result.push(artifact);
      } catch {
        await this.quarantine(manifestPath, 'manifest');
      }
    }
    return result.sort((left, right) => right.createdAt - left.createdAt || left.id.localeCompare(right.id));
  }

  private async writeIndex(): Promise<void> {
    const index: IndexFile = { version: INDEX_VERSION, updatedAt: this.now(), artifacts: this.artifacts };
    await writeJsonAtomic(this.indexPath, index);
  }

  private async readUndoRecords(): Promise<EvidenceUndoRecord[]> {
    const records: EvidenceUndoRecord[] = [];
    let ids: string[] = [];
    try {
      ids = await fs.readdir(this.undoDir);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    for (const id of ids) {
      if (!SAFE_ID.test(id)) continue;
      try {
        const record = await readJson(this.undoRecordPath(id));
        if (isUndoRecord(record) && record.id === id) records.push(record);
      } catch {
        // A damaged undo record is left untouched for manual recovery, never silently erased.
      }
    }
    return records;
  }

  private async recoverPreparedCleanups(): Promise<void> {
    for (const record of await this.readUndoRecords()) {
      if (record.status !== 'prepared') continue;
      await this.restoreUndoFiles(record);
      record.status = 'undone';
      record.undoneAt = this.now();
      await writeJsonAtomic(this.undoRecordPath(record.id), record);
    }
  }

  private async restoreUndoFiles(record: EvidenceUndoRecord): Promise<void> {
    for (const blob of record.blobs) {
      const source = this.objectPath(blob.sha256, path.join(this.undoDir, record.id, 'objects'));
      const destination = this.objectPath(blob.sha256);
      if (await exists(destination)) {
        const actual = await hashFile(destination);
        if (actual.sha256 !== blob.sha256 || actual.size !== blob.size) throw new Error('Cannot undo over a different content object');
        continue;
      }
      if (!(await exists(source))) throw new Error(`Undo object is missing: ${blob.sha256}`);
      await fs.mkdir(path.dirname(destination), { recursive: true });
      const temporary = `${destination}.${randomUUID()}.restore`;
      await fs.copyFile(source, temporary);
      const actual = await hashFile(temporary);
      if (actual.sha256 !== blob.sha256 || actual.size !== blob.size) {
        await fs.rm(temporary, { force: true });
        throw new Error('Undo object failed integrity verification');
      }
      await fs.rename(temporary, destination);
    }
    for (const artifact of record.artifacts) {
      const source = this.manifestPath(artifact.id, path.join(this.undoDir, record.id, 'manifests'));
      const destination = this.manifestPath(artifact.id);
      if (await exists(source)) {
        const manifest = await readJson(source) as { version?: number; artifact?: unknown };
        if (manifest.version !== MANIFEST_VERSION || !isArtifact(manifest.artifact) || manifest.artifact.id !== artifact.id) {
          throw new Error('Undo manifest failed integrity verification');
        }
        await writeJsonAtomic(destination, manifest);
      } else if (!(await exists(destination))) {
        throw new Error(`Undo manifest is missing: ${artifact.id}`);
      }
    }
  }

  private normalizeRegistration(input: RegisterEvidenceArtifactInput): Omit<EvidenceArtifact, 'id' | 'sha256' | 'size'> {
    if (!input || typeof input !== 'object') throw new Error('Registration input is required');
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (!name || name.length > 255 || name === '.' || name === '..' || /[/\\\u0000-\u001f]/.test(name)) throw new Error('Artifact name must be a safe file name');
    const workspaceId = typeof input.workspaceId === 'string' ? input.workspaceId.trim() : '';
    if (!workspaceId || workspaceId.length > 200 || /[\u0000-\u001f]/.test(workspaceId)) throw new Error('workspaceId is required and must be at most 200 characters');
    const kind = input.kind ?? 'other';
    if (!KINDS.has(kind)) throw new Error('Artifact kind is invalid');
    const inferredText = (typeof input.content === 'string' && input.encoding !== 'base64') || /\.(?:txt|md|csv|html?|json|xml|log)$/i.test(name);
    const mimeType = (input.mimeType ?? input.mimetype ?? (inferredText ? 'text/plain' : 'application/octet-stream')).trim().toLowerCase();
    if (!mimeType || mimeType.length > 255 || !/^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*(?:\s*;.*)?$/.test(mimeType)) throw new Error('MIME type is invalid');
    const createdAt = input.createdAt ?? this.now();
    if (!Number.isFinite(createdAt) || createdAt < 0) throw new Error('createdAt is invalid');
    return {
      name, workspaceId, kind, mimeType, mimetype: mimeType, createdAt,
      ...(bounded(input.description, 4000) ? { description: bounded(input.description, 4000) } : {}),
      ...(bounded(input.text, 20_000) ? { text: bounded(input.text, 20_000) } : {}),
      ...(normalizeSource(input.source) ? { source: normalizeSource(input.source) } : {}),
    };
  }

  private async stagedSearchText(filePath: string, mimeType: string): Promise<string | undefined> {
    if (!mimeType.startsWith('text/') && !/(?:json|xml|javascript|x-www-form-urlencoded)/.test(mimeType)) return undefined;
    const handle = await fs.open(filePath, 'r');
    try {
      const buffer = Buffer.alloc(20_001);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const text = buffer.subarray(0, bytesRead).toString('utf8');
      if (text.includes('\u0000')) return undefined;
      return bounded(text, 20_000);
    } finally {
      await handle.close();
    }
  }

  private contentBytes(input: RegisterEvidenceArtifactInput): Uint8Array {
    if (typeof input.content === 'string') {
      if (input.encoding === 'base64') {
        const value = input.content.replace(/\s/g, '');
        if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) throw new Error('Base64 content is invalid');
        return new Uint8Array(Buffer.from(value, 'base64'));
      }
      return new Uint8Array(Buffer.from(input.content, 'utf8'));
    }
    if (input.content instanceof ArrayBuffer) return new Uint8Array(input.content.slice(0));
    if (input.content instanceof Uint8Array) return new Uint8Array(input.content);
    throw new Error('Content is invalid');
  }

  private async stageInput(input: RegisterEvidenceArtifactInput, temporary: string): Promise<{ sha256: string; size: number }> {
    const hasPath = typeof input.filePath === 'string' && Boolean(input.filePath.trim());
    const hasContent = input.content !== undefined;
    if (hasPath === hasContent) throw new Error('Provide exactly one of filePath or content');
    if (hasContent) {
      const bytes = this.contentBytes(input);
      if (bytes.byteLength > this.maxBytes) throw new Error(`Artifact exceeds the ${this.maxBytes}-byte limit`);
      await writeFileAtomic(temporary, bytes);
      return hashFile(temporary);
    }
    const sourcePath = path.resolve(String(input.filePath).trim());
    const stat = await fs.lstat(sourcePath);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Source must be a regular, non-symlink file');
    if (stat.size > this.maxBytes) throw new Error(`Artifact exceeds the ${this.maxBytes}-byte limit`);
    const hash = createHash('sha256');
    let size = 0;
    const meter = new Transform({
      transform: (chunk: Buffer, _encoding, callback) => {
        size += chunk.length;
        if (size > this.maxBytes) {
          callback(new Error(`Artifact exceeds the ${this.maxBytes}-byte limit`));
          return;
        }
        hash.update(chunk);
        callback(undefined, chunk);
      },
    });
    await pipeline(createReadStream(sourcePath), meter, createWriteStream(temporary, { flags: 'wx' }));
    const expected = { sha256: hash.digest('hex'), size };
    const actual = await hashFile(temporary);
    if (actual.sha256 !== expected.sha256 || actual.size !== expected.size) throw new Error('Staged artifact failed write verification');
    return actual;
  }

  async register(input: RegisterEvidenceArtifactInput): Promise<EvidenceArtifact> {
    return this.enqueue(async () => {
      const metadata = this.normalizeRegistration(input);
      const temporary = path.join(this.incomingDir, `${randomUUID()}.tmp`);
      try {
        const staged = await this.stageInput(input, temporary);
        if (!metadata.text) metadata.text = await this.stagedSearchText(temporary, metadata.mimeType);
        const duplicate = this.artifacts.find((item) => item.sha256 === staged.sha256 && item.workspaceId === metadata.workspaceId && item.kind === metadata.kind && item.name === metadata.name);
        if (duplicate) return copyArtifact(duplicate);
        const artifact: EvidenceArtifact = { id: randomUUID(), ...metadata, ...staged };
        const destination = this.objectPath(staged.sha256);
        if (await exists(destination)) {
          const actual = await hashFile(destination);
          if (actual.sha256 !== staged.sha256 || actual.size !== staged.size) throw new Error('Existing content object failed integrity verification');
        } else {
          await fs.mkdir(path.dirname(destination), { recursive: true });
          await fs.rename(temporary, destination);
          const actual = await hashFile(destination);
          if (actual.sha256 !== staged.sha256 || actual.size !== staged.size) {
            await this.quarantine(destination, staged.sha256);
            throw new Error('Artifact failed post-write integrity verification');
          }
        }
        await writeJsonAtomic(this.manifestPath(artifact.id), { version: MANIFEST_VERSION, artifact });
        this.artifacts = [artifact, ...this.artifacts];
        await this.writeIndex();
        return copyArtifact(artifact);
      } finally {
        await fs.rm(temporary, { force: true }).catch(() => undefined);
      }
    });
  }

  private query(query: EvidenceArtifactQuery, textSearch: boolean): EvidenceArtifact[] {
    const from = timestamp(query.from);
    const to = timestamp(query.to, true);
    const needle = textSearch && query.text ? query.text.trim().toLocaleLowerCase() : '';
    const offset = query.offset ?? 0;
    const limit = query.limit ?? 200;
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new Error('Pagination is invalid');
    return this.artifacts.filter((artifact) => {
      if (query.workspaceId !== undefined && artifact.workspaceId !== query.workspaceId) return false;
      if (query.kind !== undefined && artifact.kind !== query.kind) return false;
      if (!(query.includeArchived ?? true) && artifact.archivedAt !== undefined) return false;
      if (from !== undefined && artifact.createdAt < from) return false;
      if (to !== undefined && artifact.createdAt > to) return false;
      if (needle) {
        const haystack = [artifact.name, artifact.mimeType, artifact.workspaceId, artifact.kind, artifact.description, artifact.text, artifact.source?.taskId, artifact.source?.bundleId, artifact.source?.ref, artifact.source?.uri].filter(Boolean).join('\n').toLocaleLowerCase();
        if (!haystack.includes(needle)) return false;
      }
      return true;
    }).slice(offset, offset + limit).map(copyArtifact);
  }

  async get(id: string): Promise<EvidenceArtifact | null> {
    validId(id, 'Artifact id');
    return this.enqueue(async () => {
      const artifact = this.artifacts.find((item) => item.id === id);
      return artifact ? copyArtifact(artifact) : null;
    });
  }

  async list(query: EvidenceArtifactQuery = {}): Promise<EvidenceArtifact[]> {
    return this.enqueue(async () => this.query(query, false));
  }

  async search(query: EvidenceArtifactQuery = {}): Promise<EvidenceArtifact[]> {
    return this.enqueue(async () => this.query(query, true));
  }

  async stats(): Promise<EvidenceStorageStats> {
    return this.enqueue(async () => {
      const blobs = new Map<string, number>();
      const workspaces = new Map<string, { artifacts: number; bytes: number }>();
      let logicalBytes = 0;
      let archivedArtifacts = 0;
      for (const artifact of this.artifacts) {
        blobs.set(artifact.sha256, artifact.size);
        logicalBytes += artifact.size;
        if (artifact.archivedAt !== undefined) archivedArtifacts += 1;
        const workspace = workspaces.get(artifact.workspaceId) ?? { artifacts: 0, bytes: 0 };
        workspace.artifacts += 1;
        workspace.bytes += artifact.size;
        workspaces.set(artifact.workspaceId, workspace);
      }
      const physicalBytes = [...blobs.values()].reduce((sum, size) => sum + size, 0);
      return {
        totalArtifacts: this.artifacts.length,
        activeArtifacts: this.artifacts.length - archivedArtifacts,
        archivedArtifacts,
        blobCount: blobs.size,
        logicalBytes,
        physicalBytes,
        deduplicatedBytes: logicalBytes - physicalBytes,
        workspaceCount: workspaces.size,
        undoRecordCount: (await this.readUndoRecords()).filter((record) => record.status === 'completed').length,
        byWorkspace: [...workspaces.entries()].map(([workspaceId, value]) => ({ workspaceId, ...value })).sort((a, b) => a.workspaceId.localeCompare(b.workspaceId)),
      };
    });
  }

  async archive(id: string, archived = true): Promise<EvidenceArtifact> {
    validId(id, 'Artifact id');
    return this.enqueue(async () => {
      const index = this.artifacts.findIndex((item) => item.id === id);
      if (index < 0) throw new Error('Artifact not found');
      const artifact = { ...this.artifacts[index] };
      if (archived) artifact.archivedAt = this.now();
      else delete artifact.archivedAt;
      await writeJsonAtomic(this.manifestPath(id), { version: MANIFEST_VERSION, artifact });
      this.artifacts[index] = artifact;
      await this.writeIndex();
      return copyArtifact(artifact);
    });
  }

  private cleanupCutoff(policy: EvidenceRetentionPolicy): number {
    const hasAge = policy.olderThanDays !== undefined;
    const hasBefore = policy.before !== undefined;
    if (hasAge === hasBefore) throw new Error('Provide exactly one retention cutoff: olderThanDays or before');
    if (hasAge) {
      if (typeof policy.olderThanDays !== 'number' || !Number.isFinite(policy.olderThanDays) || policy.olderThanDays < 0 || policy.olderThanDays > 36_500) throw new Error('olderThanDays is invalid');
      return this.now() - policy.olderThanDays * 86_400_000;
    }
    const cutoff = timestamp(policy.before);
    if (cutoff === undefined) throw new Error('Retention cutoff is invalid');
    return cutoff;
  }

  async previewCleanup(policy: EvidenceRetentionPolicy): Promise<EvidenceCleanupPreview> {
    return this.enqueue(async () => {
      if (!policy || typeof policy !== 'object') throw new Error('Retention policy is required');
      const cutoff = this.cleanupCutoff(policy);
      const limit = policy.limit ?? 500;
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1000) throw new Error('Cleanup limit is invalid');
      const candidates = this.artifacts.filter((artifact) => artifact.createdAt < cutoff
        && (policy.includeUnarchived === true || artifact.archivedAt !== undefined)
        && (policy.workspaceId === undefined || artifact.workspaceId === policy.workspaceId)
        && (policy.kind === undefined || artifact.kind === policy.kind));
      const selected = candidates.slice(0, limit);
      const ids = new Set(selected.map((artifact) => artifact.id));
      const remaining = this.artifacts.filter((artifact) => !ids.has(artifact.id));
      const selectedHashes = new Set(selected.map((artifact) => artifact.sha256));
      const remainingHashes = new Set(remaining.map((artifact) => artifact.sha256));
      const preview: EvidenceCleanupPreview = {
        id: randomUUID(), createdAt: this.now(), expiresAt: this.now() + this.previewTtlMs,
        policy: { ...policy }, artifacts: selected.map(copyArtifact), artifactIds: selected.map((artifact) => artifact.id),
        logicalBytes: selected.reduce((sum, artifact) => sum + artifact.size, 0),
        blobCount: [...selectedHashes].filter((hash) => !remainingHashes.has(hash)).length,
      };
      await writeJsonAtomic(this.previewPath(preview.id), preview);
      return { ...preview, artifacts: preview.artifacts.map(copyArtifact), artifactIds: [...preview.artifactIds], policy: { ...preview.policy } };
    });
  }

  async cleanup(previewId: string): Promise<EvidenceCleanupResult> {
    validId(previewId, 'Preview id');
    return this.enqueue(async () => {
      let preview: EvidenceCleanupPreview;
      try {
        preview = await readJson(this.previewPath(previewId)) as EvidenceCleanupPreview;
      } catch (error) {
        throw new Error(`Cleanup preview is unavailable: ${errorMessage(error)}`);
      }
      if (!preview || preview.id !== previewId || !Array.isArray(preview.artifacts) || !preview.artifacts.every(isArtifact) || preview.consumedByUndoId) throw new Error('Cleanup preview is invalid or already consumed');
      if (!Number.isFinite(preview.expiresAt) || this.now() > preview.expiresAt) throw new Error('Cleanup preview has expired; preview again');
      const ids = new Set(preview.artifactIds);
      if (ids.size !== preview.artifacts.length || preview.artifacts.some((artifact) => !ids.has(artifact.id))) throw new Error('Cleanup preview ids are inconsistent');
      const previous = this.artifacts;
      const current = previous.filter((artifact) => ids.has(artifact.id));
      if (current.length !== preview.artifacts.length || preview.artifacts.some((snapshot) => {
        const artifact = previous.find((item) => item.id === snapshot.id);
        return !artifact || JSON.stringify(artifact) !== JSON.stringify(snapshot);
      })) throw new Error('Artifacts changed after preview; preview again');
      const remaining = previous.filter((artifact) => !ids.has(artifact.id));
      const remainingHashes = new Set(remaining.map((artifact) => artifact.sha256));
      const blobs = preview.artifacts.filter((artifact) => !remainingHashes.has(artifact.sha256))
        .filter((artifact, index, all) => all.findIndex((item) => item.sha256 === artifact.sha256) === index)
        .map((artifact) => ({ sha256: artifact.sha256, size: artifact.size }));
      const undo: EvidenceUndoRecord = {
        id: randomUUID(), previewId, createdAt: this.now(), status: 'prepared',
        artifacts: preview.artifacts.map(copyArtifact), blobs,
      };
      const undoRoot = path.join(this.undoDir, undo.id);
      try {
        await writeJsonAtomic(this.undoRecordPath(undo.id), undo);
        for (const blob of blobs) {
          const source = this.objectPath(blob.sha256);
          const destination = this.objectPath(blob.sha256, path.join(undoRoot, 'objects'));
          await fs.mkdir(path.dirname(destination), { recursive: true });
          await fs.rename(source, destination);
        }
        for (const artifact of preview.artifacts) {
          const source = this.manifestPath(artifact.id);
          const destination = this.manifestPath(artifact.id, path.join(undoRoot, 'manifests'));
          await fs.mkdir(path.dirname(destination), { recursive: true });
          await fs.rename(source, destination);
        }
        this.artifacts = remaining;
        await this.writeIndex();
        undo.status = 'completed';
        undo.completedAt = this.now();
        await writeJsonAtomic(this.undoRecordPath(undo.id), undo);
        preview.consumedByUndoId = undo.id;
        await writeJsonAtomic(this.previewPath(previewId), preview);
        return { previewId, undoId: undo.id, artifactCount: preview.artifacts.length, logicalBytes: preview.logicalBytes, blobCount: blobs.length };
      } catch (error) {
        try {
          await this.restoreUndoFiles(undo);
          undo.status = 'undone';
          undo.undoneAt = this.now();
          await writeJsonAtomic(this.undoRecordPath(undo.id), undo);
          this.artifacts = previous;
          await this.writeIndex();
        } catch {
          // A prepared record remains durable and startup recovery will roll it forward safely.
        }
        throw error;
      }
    });
  }

  async undoCleanup(undoId: string): Promise<EvidenceUndoResult> {
    validId(undoId, 'Undo id');
    return this.enqueue(async () => {
      let record: EvidenceUndoRecord;
      try {
        const value = await readJson(this.undoRecordPath(undoId));
        if (!isUndoRecord(value) || value.id !== undoId) throw new Error('Invalid undo record');
        record = value;
      } catch (error) {
        throw new Error(`Undo record is unavailable: ${errorMessage(error)}`);
      }
      if (record.status !== 'completed') throw new Error('Only a completed cleanup can be undone');
      if (record.artifacts.some((artifact) => this.artifacts.some((item) => item.id === artifact.id))) throw new Error('An artifact id has been reused; undo cannot overwrite it');
      await this.restoreUndoFiles(record);
      this.artifacts = [...record.artifacts.map(copyArtifact), ...this.artifacts]
        .sort((left, right) => right.createdAt - left.createdAt || left.id.localeCompare(right.id));
      await this.writeIndex();
      record.status = 'undone';
      record.undoneAt = this.now();
      await writeJsonAtomic(this.undoRecordPath(record.id), record);
      return { undoId, restoredArtifacts: record.artifacts.length, restoredBlobs: record.blobs.length };
    });
  }

  async exportArtifact(id: string, destinationPath: string, overwrite = false): Promise<EvidenceExportResult> {
    validId(id, 'Artifact id');
    return this.enqueue(async () => {
      const artifact = this.artifacts.find((item) => item.id === id);
      if (!artifact) throw new Error('Artifact not found');
      if (typeof destinationPath !== 'string' || !path.isAbsolute(destinationPath)) throw new Error('Export destination must be an absolute path');
      const destination = path.resolve(destinationPath);
      if (isInside(this.root, destination) || destination === this.root) throw new Error('Export destination must be outside the repository');
      const source = this.objectPath(artifact.sha256);
      const actual = await hashFile(source);
      if (actual.sha256 !== artifact.sha256 || actual.size !== artifact.size) throw new Error('Artifact failed integrity verification before export');
      await fs.mkdir(path.dirname(destination), { recursive: true });
      const temporary = path.join(path.dirname(destination), `.${path.basename(destination)}.${randomUUID()}.tmp`);
      try {
        await fs.copyFile(source, temporary);
        const copied = await hashFile(temporary);
        if (copied.sha256 !== artifact.sha256 || copied.size !== artifact.size) throw new Error('Exported artifact failed integrity verification');
        if (overwrite) await fs.rename(temporary, destination);
        else {
          await fs.link(temporary, destination);
          await fs.rm(temporary, { force: true });
        }
      } finally {
        await fs.rm(temporary, { force: true }).catch(() => undefined);
      }
      return { path: destination, sha256: artifact.sha256, bytes: artifact.size };
    });
  }

  private async importInputs(inputs: RegisterEvidenceArtifactInput[]): Promise<EvidenceImportResult> {
    const result: EvidenceImportResult = { artifacts: [], failures: [] };
    for (const input of inputs) {
      try {
        result.artifacts.push(await this.register(input));
      } catch (error) {
        result.failures.push({ name: input.name, error: errorMessage(error) });
      }
    }
    return result;
  }

  async importRuntimeTasks(tasks: RuntimeTaskImportShape[], options: EvidenceImportOptions = {}): Promise<EvidenceImportResult> {
    return this.importInputs(runtimeTaskArtifactInputs(tasks, options));
  }

  async importResearch(report: ResearchReportImportShape, options: EvidenceImportOptions = {}): Promise<EvidenceImportResult> {
    return this.importInputs(researchArtifactInputs(report, options));
  }

  async importEvidenceBundle(bundle: EvidenceBundleImportShape, options: EvidenceImportOptions = {}): Promise<EvidenceImportResult> {
    return this.importInputs(evidenceBundleArtifactInputs(bundle, options));
  }
}
