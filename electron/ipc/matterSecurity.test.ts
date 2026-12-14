// @vitest-environment node
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ChatSession } from '../../src/types/session';
import type { EvidenceBundle } from '../../src/features/evidenceGraph/types';
import type { RuntimeTask } from '../../src/features/runtime/api';
import type { MatterPackageData } from './matterSecurityService';
import { MATTER_PACKAGE_FORMAT, MATTER_PACKAGE_VERSION } from '../../src/features/matterSecurity/types';
import { packMatterPackage, safeMatterArchivePath, unpackMatterPackage } from './matterSecurityCrypto';
import { MatterProtectionManager } from './matterSecurityProtection';
import {
  MatterSecurityService,
  type MatterRepositorySnapshot,
  type MatterSecurityStorage,
} from './matterSecurityService';

const electronState = vi.hoisted(() => ({ handlers: new Map<string, (...args: any[]) => any>() }));
vi.mock('electron', () => ({
  app: { getPath: () => '/unused' },
  dialog: { showSaveDialog: vi.fn(), showOpenDialog: vi.fn() },
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => electronState.handlers.set(channel, handler), on: vi.fn(), removeListener: vi.fn() },
}));
import { MATTER_SECURITY_CHANNELS } from './matterSecurity';

class MemoryStorage implements MatterSecurityStorage {
  writes = 0;
  constructor(public snapshot: MatterRepositorySnapshot) {}
  async read(): Promise<MatterRepositorySnapshot> { return structuredClone(this.snapshot); }
  async write(snapshot: MatterRepositorySnapshot): Promise<void> {
    this.writes += 1;
    this.snapshot = structuredClone(snapshot);
  }
}

function session(id: string, matterId: string, title = id): ChatSession {
  return {
    id,
    title,
    workspaceId: matterId,
    messages: [{ id: `${id}-message`, role: 'user', content: title, timestamp: 1, model: 'local' }],
    createdAt: 1,
    updatedAt: 2,
  };
}

function task(id: string, matterId: string, result?: unknown): RuntimeTask {
  return {
    id,
    title: id,
    kind: 'agent',
    status: 'completed',
    workspaceId: matterId,
    checkpoint: { workspaceId: matterId, request: { apiKey: 'must-not-export', model: { id: 'model', apiKey: 'also-secret' } } },
    result,
    steps: [],
    createdAt: 1,
    updatedAt: 2,
  };
}

function evidence(id: string, matterId: string, evidencePath: string): EvidenceBundle {
  return {
    id,
    kind: 'research',
    matterId,
    title: id,
    createdAt: 1,
    sources: [{
      id: `${id}-source`,
      dedupeKey: id,
      bundleIds: [id],
      matterId,
      origin: 'document',
      ref: 'S1',
      refs: ['S1'],
      title: '证据',
      anchor: { path: evidencePath },
    }],
    claims: [],
    edges: [],
    coverage: [],
    conflicts: [],
    invalidCitations: [],
    warnings: [],
  };
}

function snapshot(matterId = 'matter-1'): MatterRepositorySnapshot {
  return {
    matterState: {
      matters: [
        { id: matterId, title: '敏感案件', kind: 'case', description: 'secret metadata', status: 'active', createdAt: 1, updatedAt: 2 },
        { id: 'other-matter', title: '其他案件', kind: 'case', description: 'must not export', status: 'active', createdAt: 1, updatedAt: 2 },
      ],
      notes: [
        { id: 'note-1', matterId, content: 'note', createdAt: 1, updatedAt: 2 },
        { id: 'other-note', matterId: 'other-matter', content: 'must not export', createdAt: 1, updatedAt: 2 },
      ],
      todos: [{ id: 'todo-1', matterId, text: 'todo', done: false, createdAt: 1, updatedAt: 2 }],
      activeMatterId: matterId,
    },
    sessions: [session('session-1', matterId), session('other-session', 'other-matter')],
    tasks: [task('task-1', matterId), task('other-task', 'other-matter')],
    evidenceBundles: [],
  };
}

const temporaryRoots: string[] = [];
async function temporaryRoot(): Promise<string> {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-matter-security-'));
  temporaryRoots.push(root);
  return root;
}

async function fixture(initial = snapshot()) {
  const root = await temporaryRoot();
  const storage = new MemoryStorage(initial);
  const service = new MatterSecurityService({
    storage,
    protection: new MatterProtectionManager(path.join(root, 'protection.json')),
    filesRoot: path.join(root, 'managed-files'),
    conflictLogFile: path.join(root, 'conflicts.json'),
  });
  return { root, storage, service };
}

afterEach(async () => {
  await Promise.all(temporaryRoots.splice(0).map((root) => fs.rm(root, { recursive: true, force: true })));
});

describe('matter package authenticated encryption', () => {
  it('round-trips only the selected matter, evidence and selected artifacts without credentials', async () => {
    const initial = snapshot();
    const root = await temporaryRoot();
    const evidencePath = path.join(root, 'evidence.txt');
    const artifactPath = path.join(root, 'artifact.docx');
    const excludedPath = path.join(root, 'excluded.pdf');
    await fs.writeFile(evidencePath, 'evidence-body');
    await fs.writeFile(artifactPath, 'artifact-body');
    await fs.writeFile(excludedPath, 'not-selected');
    initial.evidenceBundles = [evidence('bundle-1', 'matter-1', evidencePath)];
    initial.tasks[0].result = { files: [{ path: artifactPath, name: 'artifact.docx' }, { path: excludedPath, name: 'excluded.pdf' }] };
    const { service } = await fixture(initial);

    const built = await service.export('matter-1', 'correct horse battery', [artifactPath]);
    const unpacked = await unpackMatterPackage(built.bytes, 'correct horse battery');
    const data = unpacked.data as MatterPackageData;
    expect(data.matter.id).toBe('matter-1');
    expect(data.sessions.map((item) => item.id)).toEqual(['session-1']);
    expect(data.tasks.map((item) => item.id)).toEqual(['task-1']);
    expect(data.evidenceBundles.map((item) => item.id)).toEqual(['bundle-1']);
    expect((data.tasks[0].checkpoint as { request: { model?: unknown } }).request.model).toBeUndefined();
    expect(unpacked.manifest.files.map((item) => item.kind).sort()).toEqual(['artifact', 'evidence']);
    expect(Buffer.from(unpacked.files['files/f0001']).toString()).toBe('evidence-body');
    expect(Buffer.from(unpacked.files['files/f0002']).toString()).toBe('artifact-body');
    const serialized = JSON.stringify(unpacked);
    expect(serialized).not.toContain('must-not-export');
    expect(serialized).not.toContain('also-secret');
    expect(serialized).not.toContain('other-matter');
    expect(serialized).not.toContain(excludedPath);
    expect(serialized).not.toContain('other-session');
  });

  it('fails closed for a wrong password and authenticated ciphertext tampering', async () => {
    const { service } = await fixture();
    const built = await service.export('matter-1', 'correct horse battery');
    await expect(unpackMatterPackage(built.bytes, 'wrong password')).rejects.toThrow('口令错误或工作包已损坏');
    const tampered = Buffer.from(built.bytes);
    tampered[tampered.length - 1] ^= 0x80;
    await expect(unpackMatterPackage(tampered, 'correct horse battery')).rejects.toThrow('口令错误或工作包已损坏');
  });

  it('rejects traversal archive paths before encryption or extraction', async () => {
    expect(safeMatterArchivePath('files/../../outside')).toBe(false);
    expect(safeMatterArchivePath('/absolute')).toBe(false);
    expect(safeMatterArchivePath('files\\..\\outside')).toBe(false);
    await expect(packMatterPackage({
      manifest: {
        format: MATTER_PACKAGE_FORMAT,
        version: MATTER_PACKAGE_VERSION,
        createdAt: 1,
        matterId: 'm',
        matterTitle: 'm',
        counts: { sessions: 0, tasks: 0, notes: 0, todos: 0, evidence: 0, files: 1 },
        files: [{ id: '..', archivePath: 'files/../../outside', originalPath: '/tmp/x', name: 'x', kind: 'artifact', size: 1, sha256: '0'.repeat(64) }],
      },
      data: {},
      files: { 'files/../../outside': Buffer.from('x') },
    }, 'correct horse battery')).rejects.toThrow('工作包文件清单无效');
  });
});

describe('matter protection and two-phase merge import', () => {
  it('enforces in-memory unlock state for reads and exports and never persists plaintext passwords', async () => {
    const { service, root } = await fixture();
    await service.setProtection('matter-1', 'correct horse battery');
    expect(service.status('matter-1')).toMatchObject({ protected: true, unlocked: false });
    await expect(service.contents('matter-1')).rejects.toThrow('案件已锁定');
    await expect(service.export('matter-1', 'package password')).rejects.toThrow('案件已锁定');
    await expect(service.unlock('matter-1', 'wrong password')).rejects.toThrow('口令错误');
    await service.unlock('matter-1', 'correct horse battery');
    expect(await service.contents('matter-1')).toMatchObject({ matterId: 'matter-1' });
    service.lock('matter-1');
    await expect(service.contents('matter-1')).rejects.toThrow('案件已锁定');
    await service.removeProtection('matter-1', 'correct horse battery');
    expect(service.status('matter-1')).toMatchObject({ protected: false, unlocked: true });
    const protectionText = await fs.readFile(path.join(root, 'protection.json'), 'utf8');
    expect(protectionText).not.toContain('correct horse battery');
  });

  it('previews without writes, then keeps both conflicting sessions/tasks and remaps files', async () => {
    const sourceRoot = await temporaryRoot();
    const evidencePath = path.join(sourceRoot, 'evidence.txt');
    const artifactPath = path.join(sourceRoot, 'artifact.txt');
    await fs.writeFile(evidencePath, 'evidence-body');
    await fs.writeFile(artifactPath, 'artifact-body');
    const source = snapshot();
    source.evidenceBundles = [evidence('bundle-1', 'matter-1', evidencePath)];
    source.tasks[0].result = { files: [artifactPath] };
    const sourceFixture = await fixture(source);
    const built = await sourceFixture.service.export('matter-1', 'correct horse battery', [artifactPath]);

    const target = snapshot();
    target.matterState.matters[0].title = '本机案件';
    target.sessions[0].title = '本机会话';
    target.tasks[0].title = '本机任务';
    target.evidenceBundles = source.evidenceBundles;
    const targetFixture = await fixture(target);
    const preview = await targetFixture.service.previewImport(built.bytes, 'correct horse battery');
    expect(preview.conflicts.map((item) => item.kind)).toEqual(expect.arrayContaining(['matter', 'session', 'task', 'note', 'todo', 'evidence']));
    expect(targetFixture.storage.writes).toBe(0);
    await expect(fs.stat(path.join(targetFixture.root, 'managed-files'))).rejects.toThrow();

    const result = await targetFixture.service.mergeImport(preview.id);
    const merged = targetFixture.storage.snapshot;
    expect(merged.matterState.matters).toHaveLength(3); // includes the unrelated matter
    expect(merged.sessions).toHaveLength(3); // includes the unrelated session
    expect(merged.tasks).toHaveLength(3); // includes the unrelated task
    expect(merged.sessions.find((item) => item.id === 'session-1')?.title).toBe('本机会话');
    expect(merged.tasks.find((item) => item.id === 'task-1')?.title).toBe('本机任务');
    expect(merged.matterState.matters.find((item) => item.id === 'matter-1')?.title).toBe('本机案件');
    const importedSession = merged.sessions.find((item) => item.id === preview.targetMatterId || item.workspaceId === preview.targetMatterId);
    const importedTask = merged.tasks.find((item) => item.workspaceId === preview.targetMatterId);
    expect(importedSession).toBeDefined();
    expect(importedSession?.id).not.toBe('session-1');
    expect(importedTask).toBeDefined();
    expect(importedTask?.id).not.toBe('task-1');
    const importedArtifact = (importedTask?.result as { files: string[] }).files[0];
    expect(path.resolve(importedArtifact).startsWith(path.resolve(targetFixture.root, 'managed-files') + path.sep)).toBe(true);
    expect(importedArtifact).not.toBe(artifactPath);
    expect(await fs.readFile(importedArtifact, 'utf8')).toBe('artifact-body');
    expect(result.conflicts.length).toBeGreaterThan(0);
    expect(JSON.parse(await fs.readFile(path.join(targetFixture.root, 'conflicts.json'), 'utf8')).records).toHaveLength(1);
  });
  it('keeps entity-specific id maps when a session and task share the same source id', async () => {
    const source = snapshot();
    source.sessions[0].id = 'shared-id';
    source.tasks[0].id = 'shared-id';
    const sourceFixture = await fixture(source);
    const built = await sourceFixture.service.export('matter-1', 'correct horse battery');
    const target = snapshot();
    target.sessions[0].id = 'shared-id';
    target.tasks[0].id = 'shared-id';
    const targetFixture = await fixture(target);
    const preview = await targetFixture.service.previewImport(built.bytes, 'correct horse battery');
    await targetFixture.service.mergeImport(preview.id);
    const merged = targetFixture.storage.snapshot;
    const importedSession = merged.sessions.find((item) => item.workspaceId === preview.targetMatterId)!;
    const importedTask = merged.tasks.find((item) => item.workspaceId === preview.targetMatterId)!;
    expect(importedSession.id).not.toBe(importedTask.id);
    expect(preview.conflicts.find((item) => item.kind === 'session')?.importedId).toBe(importedSession.id);
    expect(preview.conflicts.find((item) => item.kind === 'task')?.importedId).toBe(importedTask.id);
  });
});

describe('matter security IPC registration', () => {
  it('registers all preload-facing channels', () => {
    for (const channel of Object.values(MATTER_SECURITY_CHANNELS)) expect(electronState.handlers.has(channel)).toBe(true);
  });
});
