import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import type { ChatSession } from '../../src/types/session';
import type { Matter, MatterNote, MatterTodo, PersistedMatterState } from '../../src/features/matters/types';
import type { RuntimeTask } from '../../src/features/runtime/api';
import type { EvidenceBundle } from '../../src/features/evidenceGraph/types';
import {
  MATTER_PACKAGE_FORMAT,
  MATTER_PACKAGE_VERSION,
  type MatterArtifactOption,
  type MatterContentCounts,
  type MatterContents,
  type MatterImportConflict,
  type MatterImportPreview,
  type MatterImportResult,
  type MatterPackageFileManifest,
  type MatterPackageManifest,
  type MatterProtectionStatus,
} from '../../src/features/matterSecurity/types';
import {
  MATTER_FILE_COUNT_LIMIT,
  MATTER_FILE_LIMIT,
  packMatterPackage,
  unpackMatterPackage,
  validateMatterPassword,
} from './matterSecurityCrypto';
import { MatterProtectionManager } from './matterSecurityProtection';

const RECORD_LIMITS = {
  sessions: 2_000,
  tasks: 5_000,
  notes: 10_000,
  todos: 10_000,
  evidence: 2_000,
} as const;

const SENSITIVE_KEYS = new Set([
  'apikey', 'apikeys', 'authorization', 'proxyauthorization', 'password', 'passwd',
  'secret', 'secretkey', 'token', 'accesstoken', 'refreshtoken', 'accesskey',
  'appkey', 'privatekey', 'clientsecret', 'sessiontoken', 'credential', 'credentials',
  'modelstorage', 'connectionstorage', 'globalmodels', 'modelconfigs', 'availablemodels',
  'fallbackmodels', 'imagegeneratorconfig', 'connections', 'logs', 'eventlogs', 'executionlogs',
]);

const DATA_KEYS = new Set(['matter', 'sessions', 'tasks', 'notes', 'todos', 'evidenceBundles']);
const EVIDENCE_ID_KEYS = ['sources', 'claims', 'edges', 'coverage', 'conflicts', 'invalidCitations'] as const;

type JsonObject = Record<string, unknown>;

export interface MatterRepositorySnapshot {
  matterState: PersistedMatterState;
  sessions: ChatSession[];
  tasks: RuntimeTask[];
  evidenceBundles: EvidenceBundle[];
}

export interface MatterSecurityStorage {
  read(): Promise<MatterRepositorySnapshot>;
  /** Writes a complete merge plan without replacing it with package-only data. */
  write(snapshot: MatterRepositorySnapshot): Promise<void>;
}

export interface MatterPackageData {
  matter: Matter;
  sessions: ChatSession[];
  tasks: RuntimeTask[];
  notes: MatterNote[];
  todos: MatterTodo[];
  evidenceBundles: EvidenceBundle[];
}

interface PreparedFile {
  target: string;
  bytes: Uint8Array;
  skipWrite: boolean;
}

interface PreparedImport {
  preview: MatterImportPreview;
  snapshot: MatterRepositorySnapshot;
  files: PreparedFile[];
  fingerprint: string;
}

export interface MatterSecurityServiceOptions {
  storage: MatterSecurityStorage;
  protection: MatterProtectionManager;
  filesRoot: string;
  conflictLogFile?: string;
  now?: () => number;
  newId?: () => string;
}

function object(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value) ? value as JsonObject : undefined;
}

function nonEmptyId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 512;
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizedKey(key: string): string {
  return key.replace(/[-_\s]/g, '').toLowerCase();
}

function sensitiveKey(key: string): boolean {
  const normalized = normalizedKey(key);
  return SENSITIVE_KEYS.has(normalized)
    || /(apikey|accesskey|appkey|secretkey|accesstoken|refreshtoken|sessiontoken|authorization|password|credential)$/.test(normalized);
}

/** Remove credentials and global-only stores even when they were copied into a task checkpoint. */
function sanitizeForPackage(value: unknown, depth = 0, counter = { count: 0 }): unknown {
  if (++counter.count > 1_000_000 || depth > 100) throw new Error('案件结构化数据过深或条目过多');
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map((item) => sanitizeForPackage(item, depth + 1, counter));
  const record = object(value);
  if (!record) throw new Error('案件数据包含不可序列化内容');
  const output: JsonObject = Object.create(null) as JsonObject;
  for (const [key, item] of Object.entries(record)) {
    if (key === '__proto__' || key === 'prototype' || key === 'constructor') throw new Error('案件数据包含非法字段');
    if (sensitiveKey(key)) continue;
    // Message.model is a harmless display name; embedded model objects are configuration and stay local.
    if (normalizedKey(key) === 'model' && object(item)) continue;
    output[key] = sanitizeForPackage(item, depth + 1, counter);
  }
  return output;
}

function transformStrings(value: unknown, transform: (text: string) => string): unknown {
  if (typeof value === 'string') return transform(value);
  if (Array.isArray(value)) return value.map((item) => transformStrings(item, transform));
  const record = object(value);
  if (!record) return value;
  return Object.fromEntries(Object.entries(record).map(([key, item]) => [key, transformStrings(item, transform)]));
}

function remapExactStrings(value: unknown, ids: ReadonlyMap<string, string>): unknown {
  return transformStrings(value, (text) => ids.get(text) ?? text);
}

function remapKeyedAssociations(
  value: unknown,
  sourceMatterId: string,
  targetMatterId: string,
  taskIds: ReadonlyMap<string, string>,
): unknown {
  if (Array.isArray(value)) return value.map((item) => remapKeyedAssociations(item, sourceMatterId, targetMatterId, taskIds));
  const record = object(value);
  if (!record) return value;
  return Object.fromEntries(Object.entries(record).map(([key, item]) => {
    if (typeof item === 'string' && (key === 'workspaceId' || key === 'matterId') && item === sourceMatterId) {
      return [key, targetMatterId];
    }
    if (typeof item === 'string' && (key === 'parentTaskId' || key === 'taskId' || key === 'runtimeTaskId')) {
      return [key, taskIds.get(item) ?? item];
    }
    return [key, remapKeyedAssociations(item, sourceMatterId, targetMatterId, taskIds)];
  }));
}

function isTaskInMatter(task: RuntimeTask, matterId: string): boolean {
  const checkpoint = object(task.checkpoint);
  const associated = task.workspaceId === matterId || checkpoint?.workspaceId === matterId;
  const validDirect = task.workspaceId === undefined || task.workspaceId === matterId;
  const validCheckpoint = (checkpoint?.workspaceId === undefined || checkpoint.workspaceId === matterId)
    && (checkpoint?.matterId === undefined || checkpoint.matterId === matterId);
  return associated && validDirect && validCheckpoint;
}

function fileName(filePath: string): string {
  return path.basename(filePath) || '文件';
}

function artifactEntries(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (typeof entry === 'string' && entry) return [entry];
    const item = object(entry);
    const candidate = item?.path ?? item?.localPath;
    return typeof candidate === 'string' && candidate ? [candidate] : [];
  });
}

function taskArtifacts(task: RuntimeTask): string[] {
  const result = object(task.result);
  if (!result) return [];
  return [
    ...artifactEntries(result.files),
    ...artifactEntries(result.artifacts),
    ...(typeof result.localPath === 'string' ? [result.localPath] : []),
  ];
}

function sessionArtifacts(session: ChatSession): string[] {
  return session.messages.flatMap((message) => (message.files ?? []).flatMap((file) => file.path ? [file.path] : []));
}

function evidenceAnchorPaths(anchor: unknown): string[] {
  const record = object(anchor);
  if (!record) return [];
  return ['path', 'screenshotPath', 'domPath', 'textPath'].flatMap((key) => {
    const value = record[key];
    return typeof value === 'string' && value ? [value] : [];
  });
}

function bundleEvidencePaths(bundle: EvidenceBundle): string[] {
  return [
    ...bundle.sources.flatMap((source) => evidenceAnchorPaths(source.anchor)),
    ...bundle.edges.flatMap((edge) => evidenceAnchorPaths(edge.anchor)),
  ];
}

function researchEvidencePaths(task: RuntimeTask): string[] {
  const result = object(task.result);
  const sources = Array.isArray(result?.sources) ? result.sources : [];
  return sources.flatMap((source) => {
    const record = object(source);
    return ['screenshotPath', 'domPath', 'textPath'].flatMap((key) => {
      const value = record?.[key];
      return typeof value === 'string' && value ? [value] : [];
    });
  });
}

function uniqueArtifacts(entries: MatterArtifactOption[]): MatterArtifactOption[] {
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (seen.has(entry.path)) return false;
    seen.add(entry.path);
    return true;
  });
}

export function collectMatterPackageData(snapshot: MatterRepositorySnapshot, matterId: string): MatterPackageData {
  const matter = snapshot.matterState.matters.find((item) => item.id === matterId);
  if (!matter) throw new Error('案件不存在');
  const sessions = snapshot.sessions.filter((session) => session.workspaceId === matterId).map((session) => {
    const next = clone(session) as ChatSession & { projectId?: unknown };
    delete next.projectId;
    return next;
  });
  const tasks = snapshot.tasks.filter((task) => isTaskInMatter(task, matterId)).map((task) => {
    const next = clone(task);
    delete next.projectId;
    return next;
  });
  const includedTaskIds = new Set(tasks.map((task) => task.id));
  for (const task of tasks) if (task.parentTaskId && !includedTaskIds.has(task.parentTaskId)) delete task.parentTaskId;
  const data: MatterPackageData = {
    matter: clone(matter),
    sessions,
    tasks,
    notes: clone(snapshot.matterState.notes.filter((note) => note.matterId === matterId)),
    todos: clone(snapshot.matterState.todos.filter((todo) => todo.matterId === matterId)),
    evidenceBundles: clone(snapshot.evidenceBundles.filter((bundle) => bundle.matterId === matterId)),
  };
  const collections: Array<[unknown[], number]> = [
    [data.sessions, RECORD_LIMITS.sessions],
    [data.tasks, RECORD_LIMITS.tasks],
    [data.notes, RECORD_LIMITS.notes],
    [data.todos, RECORD_LIMITS.todos],
    [data.evidenceBundles, RECORD_LIMITS.evidence],
  ];
  for (const [values, limit] of collections) {
    if (values.length > limit) throw new Error(`案件记录超过 ${limit} 条上限`);
  }
  return data;
}

export function matterArtifactOptions(data: MatterPackageData): MatterArtifactOption[] {
  const evidence = [
    ...data.evidenceBundles.flatMap(bundleEvidencePaths),
    ...data.tasks.flatMap(researchEvidencePaths),
  ].map((filePath) => ({ path: filePath, name: fileName(filePath), kind: 'evidence' as const }));
  const artifacts = [
    ...data.tasks.flatMap(taskArtifacts),
    ...data.sessions.flatMap(sessionArtifacts),
  ].map((filePath) => ({ path: filePath, name: fileName(filePath), kind: 'artifact' as const }));
  return uniqueArtifacts([...evidence, ...artifacts]);
}

function countsFor(data: MatterPackageData, files: number): MatterContentCounts {
  return {
    sessions: data.sessions.length,
    tasks: data.tasks.length,
    notes: data.notes.length,
    todos: data.todos.length,
    evidence: data.evidenceBundles.length,
    files,
  };
}

function snapshotFingerprint(snapshot: MatterRepositorySnapshot): string {
  return createHash('sha256').update(JSON.stringify(snapshot)).digest('hex');
}

function validateIdArray(value: unknown, name: string, limit: number): asserts value is JsonObject[] {
  if (!Array.isArray(value) || value.length > limit) throw new Error(`工作包${name}记录无效或超过上限`);
  const ids = new Set<string>();
  for (const item of value) {
    const record = object(item);
    if (!record || !nonEmptyId(record.id) || ids.has(record.id)) throw new Error(`工作包${name}记录或标识无效`);
    ids.add(record.id);
  }
}

function assertOnlyMatter(value: unknown, matterId: string, field: string): void {
  if (value !== undefined && value !== null && value !== matterId) {
    throw new Error(`工作包${field}包含其他案件的数据`);
  }
}

function assertEvidenceMatterReferences(value: unknown, matterId: string, depth = 0): void {
  if (depth > 100) throw new Error('工作包证据数据过深');
  if (Array.isArray(value)) {
    for (const item of value) assertEvidenceMatterReferences(item, matterId, depth + 1);
    return;
  }
  const record = object(value);
  if (!record) return;
  for (const [key, item] of Object.entries(record)) {
    if (key === 'matterId') assertOnlyMatter(item, matterId, '证据');
    else assertEvidenceMatterReferences(item, matterId, depth + 1);
  }
}

function validatePackageData(value: unknown, manifest: MatterPackageManifest): MatterPackageData {
  const root = object(value);
  if (!root || Object.keys(root).some((key) => !DATA_KEYS.has(key))) throw new Error('工作包含有未授权的数据仓库');
  const data = value as unknown as MatterPackageData;
  const matter = object(data.matter);
  if (!matter || matter.id !== manifest.matterId || typeof matter.title !== 'string') throw new Error('工作包案件元数据无效');
  validateIdArray(data.sessions, '会话', RECORD_LIMITS.sessions);
  validateIdArray(data.tasks, '任务', RECORD_LIMITS.tasks);
  validateIdArray(data.notes, '笔记', RECORD_LIMITS.notes);
  validateIdArray(data.todos, '待办', RECORD_LIMITS.todos);
  validateIdArray(data.evidenceBundles, '证据', RECORD_LIMITS.evidence);
  for (const session of data.sessions) {
    if (session.workspaceId !== manifest.matterId || !Array.isArray(session.messages)) throw new Error('工作包会话范围无效');
  }
  const packageTaskIds = new Set(data.tasks.map((task) => task.id));
  for (const task of data.tasks) {
    const checkpoint = object(task.checkpoint);
    if (task.parentTaskId && !packageTaskIds.has(task.parentTaskId)) throw new Error('工作包任务含有范围外父任务');
    assertOnlyMatter(task.workspaceId, manifest.matterId, '任务');
    assertOnlyMatter(checkpoint?.workspaceId, manifest.matterId, '任务检查点');
    assertOnlyMatter(checkpoint?.matterId, manifest.matterId, '任务检查点');
    if (!isTaskInMatter(task, manifest.matterId)) throw new Error('工作包任务范围无效');
  }
  for (const note of data.notes) if (note.matterId !== manifest.matterId) throw new Error('工作包笔记范围无效');
  for (const todo of data.todos) if (todo.matterId !== manifest.matterId) throw new Error('工作包待办范围无效');
  for (const bundle of data.evidenceBundles) {
    if (bundle.matterId !== manifest.matterId) throw new Error('工作包证据范围无效');
    assertEvidenceMatterReferences(bundle, manifest.matterId);
  }
  const counts = countsFor(data, manifest.files.length);
  if (JSON.stringify(counts) !== JSON.stringify(manifest.counts)) throw new Error('工作包清单包含项计数不一致');
  // Validate depth, dangerous keys and JSON-only values before any merge planning.
  sanitizeForPackage(data);
  return clone(data);
}

function safeFileName(name: string): string {
  const base = path.basename(name).replace(/[\x00-\x1f\\/:*?"<>|]/g, '_').replace(/^[.\s]+|[.\s]+$/g, '');
  return (base || 'file').slice(0, 120);
}

function matterDirectory(matterId: string): string {
  return createHash('sha256').update(matterId).digest('hex').slice(0, 32);
}

async function atomicJson(file: string, value: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const temporary = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temporary, JSON.stringify(value), { mode: 0o600 });
    await fs.rename(temporary, file);
  } finally {
    await fs.rm(temporary, { force: true }).catch(() => undefined);
  }
}

async function ensureManagedTarget(root: string, target: string): Promise<void> {
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  const relative = path.relative(resolvedRoot, resolvedTarget);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('导入目标路径越界');
  await fs.mkdir(resolvedRoot, { recursive: true, mode: 0o700 });
  const rootInfo = await fs.lstat(resolvedRoot);
  if (rootInfo.isSymbolicLink() || !rootInfo.isDirectory()) throw new Error('案件文件根目录不安全');
  const parts = relative.split(path.sep);
  let current = resolvedRoot;
  for (let index = 0; index < parts.length; index += 1) {
    current = path.join(current, parts[index]);
    const info = await fs.lstat(current).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (info?.isSymbolicLink()) throw new Error('导入目标包含符号链接');
    if (index < parts.length - 1) {
      if (info && !info.isDirectory()) throw new Error('导入目标目录被文件占用');
      if (!info) await fs.mkdir(current, { mode: 0o700 });
    } else if (info && !info.isFile()) {
      throw new Error('导入目标不是普通文件');
    }
  }
  const realRoot = await fs.realpath(resolvedRoot);
  const realParent = await fs.realpath(path.dirname(resolvedTarget));
  const parentRelative = path.relative(realRoot, realParent);
  if (parentRelative.startsWith('..') || path.isAbsolute(parentRelative)) throw new Error('导入目标真实路径越界');
}

export class MatterSecurityService {
  private previews = new Map<string, PreparedImport>();
  private now: () => number;
  private newId: () => string;

  constructor(private options: MatterSecurityServiceOptions) {
    this.now = options.now ?? Date.now;
    this.newId = options.newId ?? randomUUID;
  }

  status(matterId: string): MatterProtectionStatus {
    return this.options.protection.status(matterId);
  }

  assertMatterReadable(matterId: string): void {
    this.options.protection.assertReadable(matterId);
  }

  async setProtection(matterId: string, password: string): Promise<MatterProtectionStatus> {
    this.assertMatterReadable(matterId);
    const snapshot = await this.options.storage.read();
    if (!snapshot.matterState.matters.some((matter) => matter.id === matterId)) throw new Error('案件不存在');
    const status = await this.options.protection.setProtection(matterId, password);
    this.previews.clear();
    return status;
  }

  removeProtection(matterId: string, password: string): Promise<MatterProtectionStatus> {
    return this.options.protection.removeProtection(matterId, password);
  }

  unlock(matterId: string, password: string): Promise<MatterProtectionStatus> {
    return this.options.protection.unlock(matterId, password);
  }

  lock(matterId: string): MatterProtectionStatus {
    this.previews.clear();
    return this.options.protection.lock(matterId);
  }

  lockAll(): void {
    this.previews.clear();
    this.options.protection.lockAll();
  }

  async contents(matterId: string): Promise<MatterContents> {
    this.assertMatterReadable(matterId);
    const snapshot = await this.options.storage.read();
    const data = collectMatterPackageData(snapshot, matterId);
    const artifacts = matterArtifactOptions(data);
    this.assertMatterReadable(matterId);
    return { matterId, counts: countsFor(data, artifacts.length), artifacts };
  }

  async export(matterId: string, password: string, artifactPaths: string[] = []): Promise<{
    bytes: Buffer;
    manifest: MatterPackageManifest;
  }> {
    this.assertMatterReadable(matterId);
    validateMatterPassword(password);
    if (!Array.isArray(artifactPaths) || artifactPaths.length > MATTER_FILE_COUNT_LIMIT || artifactPaths.some((item) => typeof item !== 'string')) {
      throw new Error('选择的产物无效');
    }
    const snapshot = await this.options.storage.read();
    const original = collectMatterPackageData(snapshot, matterId);
    const available = matterArtifactOptions(original);
    const byPath = new Map(available.map((item) => [item.path, item]));
    const requested = new Set(artifactPaths);
    for (const selected of requested) {
      const item = byPath.get(selected);
      if (!item || item.kind !== 'artifact') throw new Error('选择中包含不属于该案件的产物');
    }
    const included = available.filter((item) => item.kind === 'evidence' || requested.has(item.path));
    if (included.length > MATTER_FILE_COUNT_LIMIT) throw new Error(`工作包文件超过 ${MATTER_FILE_COUNT_LIMIT} 个上限`);
    const excluded = new Set(available.filter((item) => item.kind === 'artifact' && !requested.has(item.path)).map((item) => item.path));
    const sanitized = sanitizeForPackage(original) as MatterPackageData;
    const data = transformStrings(sanitized, (text) => excluded.has(text) ? `[未包含的文件] ${fileName(text)}` : text) as MatterPackageData;
    const files: Record<string, Uint8Array> = Object.create(null) as Record<string, Uint8Array>;
    const manifests: MatterPackageFileManifest[] = [];
    for (let index = 0; index < included.length; index += 1) {
      const source = included[index];
      const info = await fs.lstat(source.path).catch(() => null);
      if (!info || info.isSymbolicLink() || !info.isFile()) throw new Error(`证据或产物不是可读取的普通文件：${source.name}`);
      if (info.size > MATTER_FILE_LIMIT) throw new Error(`单文件超过 32 MB：${source.name}`);
      const bytes = await fs.readFile(source.path);
      const id = `f${String(index + 1).padStart(4, '0')}`;
      const archivePath = `files/${id}`;
      files[archivePath] = bytes;
      manifests.push({
        id,
        archivePath,
        originalPath: source.path,
        name: source.name,
        kind: source.kind,
        size: bytes.length,
        sha256: createHash('sha256').update(bytes).digest('hex'),
      });
    }
    const manifest: MatterPackageManifest = {
      format: MATTER_PACKAGE_FORMAT,
      version: MATTER_PACKAGE_VERSION,
      createdAt: this.now(),
      matterId,
      matterTitle: data.matter.title,
      counts: countsFor(data, manifests.length),
      files: manifests,
    };
    const bytes = await packMatterPackage({ manifest, data, files }, password);
    this.assertMatterReadable(matterId);
    return { bytes, manifest };
  }

  async previewImport(bytes: Buffer, password: string): Promise<MatterImportPreview> {
    const unpacked = await unpackMatterPackage(bytes, password);
    const imported = validatePackageData(unpacked.data, unpacked.manifest);
    const data = sanitizeForPackage(imported) as MatterPackageData;
    const current = await this.options.storage.read();
    const conflicts: MatterImportConflict[] = [];
    const addConflict = (kind: MatterImportConflict['kind'], sourceId: string, importedId: string, detail: string, existingId = sourceId) => {
      conflicts.push({
        id: this.newId(),
        kind,
        sourceId,
        existingId,
        importedId,
        resolution: 'keep-both',
        detail,
      });
    };
    const collisionId = (sourceId: string, exists: boolean, kind: MatterImportConflict['kind'], label: string): string => {
      if (!exists) return sourceId;
      const importedId = this.newId();
      addConflict(kind, sourceId, importedId, `${label}标识冲突，已保留本机与导入双方`);
      return importedId;
    };

    const targetMatterId = collisionId(
      data.matter.id,
      current.matterState.matters.some((matter) => matter.id === data.matter.id),
      'matter',
      '案件',
    );
    const sessionIdMap = new Map<string, string>();
    const existingSessionIds = new Set(current.sessions.map((session) => session.id));
    for (const session of data.sessions) {
      sessionIdMap.set(session.id, collisionId(session.id, existingSessionIds.has(session.id), 'session', '会话'));
    }
    const taskIdMap = new Map<string, string>();
    const existingTaskIds = new Set(current.tasks.map((task) => task.id));
    for (const task of data.tasks) {
      taskIdMap.set(task.id, collisionId(task.id, existingTaskIds.has(task.id), 'task', '任务'));
    }
    const noteIdMap = new Map<string, string>();
    const existingNoteIds = new Set(current.matterState.notes.map((note) => note.id));
    for (const note of data.notes) {
      noteIdMap.set(note.id, collisionId(note.id, existingNoteIds.has(note.id), 'note', '笔记'));
    }
    const todoIdMap = new Map<string, string>();
    const existingTodoIds = new Set(current.matterState.todos.map((todo) => todo.id));
    for (const todo of data.todos) {
      todoIdMap.set(todo.id, collisionId(todo.id, existingTodoIds.has(todo.id), 'todo', '待办'));
    }

    const evidenceIdMap = new Map<string, string>();
    const bundleIds = new Set(current.evidenceBundles.map((bundle) => bundle.id));
    const existingEvidenceIds = new Set<string>();
    for (const bundle of current.evidenceBundles) {
      existingEvidenceIds.add(bundle.id);
      for (const key of EVIDENCE_ID_KEYS) {
        for (const item of bundle[key] as Array<{ id: string }>) existingEvidenceIds.add(item.id);
      }
    }
    for (const bundle of data.evidenceBundles) {
      if (!evidenceIdMap.has(bundle.id)) {
        evidenceIdMap.set(bundle.id, collisionId(bundle.id, bundleIds.has(bundle.id), 'evidence', '证据包'));
      }
      for (const key of EVIDENCE_ID_KEYS) {
        for (const item of bundle[key] as Array<{ id: string }>) {
          if (!nonEmptyId(item.id)) throw new Error('工作包证据子项标识无效');
          // De-duplicated source ids shared by imported bundles keep one consistent mapping.
          if (evidenceIdMap.has(item.id)) continue;
          const replacement = existingEvidenceIds.has(item.id) ? this.newId() : item.id;
          if (replacement !== item.id) addConflict('evidence', item.id, replacement, '证据子项标识冲突，已保留双方');
          evidenceIdMap.set(item.id, replacement);
        }
      }
    }

    const remapped: MatterPackageData = {
      matter: {
        ...remapKeyedAssociations(data.matter, data.matter.id, targetMatterId, taskIdMap) as Matter,
        id: targetMatterId,
      },
      sessions: data.sessions.map((session) => ({
        ...remapKeyedAssociations(session, data.matter.id, targetMatterId, taskIdMap) as ChatSession,
        id: sessionIdMap.get(session.id)!,
        workspaceId: targetMatterId,
      })),
      tasks: data.tasks.map((task) => ({
        ...remapKeyedAssociations(task, data.matter.id, targetMatterId, taskIdMap) as RuntimeTask,
        id: taskIdMap.get(task.id)!,
      })),
      notes: data.notes.map((note) => ({ ...note, id: noteIdMap.get(note.id)!, matterId: targetMatterId })),
      todos: data.todos.map((todo) => ({ ...todo, id: todoIdMap.get(todo.id)!, matterId: targetMatterId })),
      evidenceBundles: data.evidenceBundles.map((bundle) => remapKeyedAssociations(
        remapExactStrings(bundle, evidenceIdMap),
        data.matter.id,
        targetMatterId,
        taskIdMap,
      ) as EvidenceBundle),
    };
    for (const task of remapped.tasks) {
      delete task.idempotencyKey;
      if (task.status === 'running' || task.status === 'awaiting_action') task.status = 'interrupted';
      for (const step of task.steps) if (step.status === 'running') step.status = 'interrupted';
    }

    const pathMap = new Map<string, string>();
    const preparedFiles: PreparedFile[] = [];
    const managedMatterRoot = path.join(this.options.filesRoot, matterDirectory(targetMatterId));
    for (const item of unpacked.manifest.files) {
      const extension = path.extname(safeFileName(item.name)).slice(0, 16);
      const base = safeFileName(path.basename(item.name, path.extname(item.name)));
      let target = path.join(managedMatterRoot, `${item.id}-${base}${extension}`);
      let info = await fs.lstat(target).catch(() => null);
      if (info?.isSymbolicLink() || (info && !info.isFile())) throw new Error('导入目标包含不安全路径');
      let skipWrite = false;
      if (info) {
        let same = false;
        if (info.size === item.size) {
          const existing = await fs.readFile(target);
          same = createHash('sha256').update(existing).digest('hex') === item.sha256;
        }
        if (same) skipWrite = true;
        else {
          const originalTarget = target;
          target = path.join(managedMatterRoot, `${item.id}-import-${this.newId().slice(0, 8)}-${base}${extension}`);
          info = await fs.lstat(target).catch(() => null);
          if (info) throw new Error('无法分配不覆盖现有文件的导入路径');
          addConflict('file', item.id, target, '同名文件内容不同，已保留双方', originalTarget);
        }
      }
      pathMap.set(item.originalPath, target);
      preparedFiles.push({ target, bytes: unpacked.files[item.archivePath], skipWrite });
    }
    const withFiles = transformStrings(remapped, (text) => {
      let output = pathMap.get(text) ?? text;
      for (const [original, target] of pathMap) {
        if (path.isAbsolute(original)) {
          const fileUrl = pathToFileURL(original).href;
          const targetUrl = pathToFileURL(target).href;
          output = output.split(fileUrl).join(targetUrl).split(fileUrl.replace(/^file:/, 'local-file:')).join(targetUrl.replace(/^file:/, 'local-file:'));
        }
      }
      return output;
    }) as MatterPackageData;

    if (conflicts.length) {
      const existingMetadata = object(withFiles.matter.metadata) ?? {};
      withFiles.matter.metadata = {
        ...existingMetadata,
        matterSecurityImport: {
          importedAt: this.now(),
          sourceMatterId: data.matter.id,
          conflicts: clone(conflicts),
        },
      };
    }

    const next: MatterRepositorySnapshot = {
      matterState: {
        ...current.matterState,
        matters: [...current.matterState.matters, withFiles.matter],
        notes: [...current.matterState.notes, ...withFiles.notes],
        todos: [...current.matterState.todos, ...withFiles.todos],
      },
      sessions: [...current.sessions, ...withFiles.sessions],
      tasks: [...current.tasks, ...withFiles.tasks],
      evidenceBundles: [...current.evidenceBundles, ...withFiles.evidenceBundles],
    };
    const preview: MatterImportPreview = {
      id: this.newId(),
      createdAt: unpacked.manifest.createdAt,
      sourceMatter: { id: data.matter.id, title: data.matter.title },
      targetMatterId,
      counts: unpacked.manifest.counts,
      files: unpacked.manifest.files.map((item) => ({ name: item.name, kind: item.kind, size: item.size })),
      conflicts: clone(conflicts),
      warnings: [
        '导入始终保留本机现有记录；冲突项使用新标识，不覆盖会话或任务。',
        '运行中任务会以“可继续”状态导入，不会自动执行。',
      ],
    };
    this.previews.clear();
    this.previews.set(preview.id, {
      preview,
      snapshot: next,
      files: preparedFiles,
      fingerprint: snapshotFingerprint(current),
    });
    return preview;
  }

  async mergeImport(previewId: string): Promise<MatterImportResult> {
    const prepared = this.previews.get(previewId);
    if (!prepared) throw new Error('导入预检已失效，请重新选择工作包');
    const current = await this.options.storage.read();
    if (snapshotFingerprint(current) !== prepared.fingerprint) throw new Error('预检后本机数据已变化，请重新预检');
    const added: string[] = [];
    try {
      for (const file of prepared.files) {
        await ensureManagedTarget(this.options.filesRoot, file.target);
        if (file.skipWrite) continue;
        await fs.writeFile(file.target, file.bytes, { flag: 'wx', mode: 0o600 });
        added.push(file.target);
      }
      await this.options.storage.write(prepared.snapshot);
      if (prepared.preview.conflicts.length && this.options.conflictLogFile) {
        let existing: unknown[] = [];
        try {
          const parsed = JSON.parse(await fs.readFile(this.options.conflictLogFile, 'utf8')) as { records?: unknown[] };
          if (Array.isArray(parsed.records)) existing = parsed.records;
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('冲突记录不可读，已停止导入');
        }
        await atomicJson(this.options.conflictLogFile, {
          version: 1,
          records: [...existing, {
            id: this.newId(),
            importedAt: this.now(),
            sourceMatterId: prepared.preview.sourceMatter.id,
            targetMatterId: prepared.preview.targetMatterId,
            conflicts: prepared.preview.conflicts,
          }],
        });
      }
    } catch (error) {
      await Promise.allSettled(added.map((file) => fs.rm(file, { force: true })));
      try { await this.options.storage.write(current); } catch { /* preserve original import error */ }
      throw error;
    }
    this.previews.clear();
    return {
      matterId: prepared.preview.targetMatterId,
      counts: prepared.preview.counts,
      conflicts: prepared.preview.conflicts,
      restartRequired: true,
    };
  }
}
