// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { LocalEvidenceRepository } from '../../src/features/evidenceRepository/LocalEvidenceRepository';
import { EVIDENCE_REPOSITORY_IPC_CHANNELS } from '../../src/features/evidenceRepository/api';

const state = vi.hoisted(() => ({
  userData: '',
  documents: '',
  handlers: new Map<string, (...args: any[]) => any>(),
  saveDialog: vi.fn(),
}));
vi.mock('electron', () => ({
  app: { getPath: (name: string) => name === 'documents' ? state.documents : state.userData },
  dialog: { showSaveDialog: state.saveDialog },
  ipcMain: { handle: (channel: string, handler: (...args: any[]) => any) => state.handlers.set(channel, handler), on: vi.fn(), removeListener: vi.fn() },
}));
import { registerEvidenceRepositoryIpc } from './evidenceRepository';

let root = '';
let repository: LocalEvidenceRepository;
const invoke = (channel: string, payload?: unknown) => state.handlers.get(channel)!({}, payload);

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'myagent-evidence-repository-'));
  state.userData = root;
  state.documents = root;
  state.handlers.clear();
  state.saveDialog.mockReset();
  repository = new LocalEvidenceRepository(path.join(root, 'repository'));
  await repository.whenReady();
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

describe('LocalEvidenceRepository', () => {
  it('serializes concurrent registrations, verifies SHA-256 and deduplicates physical content across workspaces', async () => {
    const input = { content: 'same evidence', name: 'proof.txt', workspaceId: 'matter-a', kind: 'document' as const, mimeType: 'text/plain', createdAt: 10 };
    const concurrent = await Promise.all(Array.from({ length: 8 }, () => repository.register(input)));
    expect(new Set(concurrent.map((item) => item.id)).size).toBe(1);
    expect(concurrent[0].sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(concurrent[0].mimetype).toBe('text/plain');

    const otherName = await repository.register({ ...input, name: 'alias.txt', workspaceId: 'matter-b' });
    expect(otherName.id).not.toBe(concurrent[0].id);
    const stats = await repository.stats();
    expect(stats).toMatchObject({ totalArtifacts: 2, blobCount: 1, physicalBytes: 13, logicalBytes: 26, deduplicatedBytes: 13, workspaceCount: 2 });
    expect(await repository.search({ workspaceId: 'matter-b', text: 'alias' })).toHaveLength(1);
    expect(await repository.search({ workspaceId: 'matter-a', text: 'alias' })).toHaveLength(0);
    expect(await repository.search({ kind: 'document', from: '1970-01-01', to: '1970-01-01', text: 'same evidence' })).toHaveLength(2);
  });

  it('enforces safe names, regular files and the configured size ceiling', async () => {
    const limited = new LocalEvidenceRepository(path.join(root, 'limited'), { maxBytes: 4 });
    await expect(limited.register({ content: '12345', name: 'large.txt', workspaceId: 'a' })).rejects.toThrow('limit');
    await expect(limited.register({ content: 'ok', name: '../escape', workspaceId: 'a' })).rejects.toThrow('safe file name');
    await expect(limited.register({ filePath: root, name: 'directory', workspaceId: 'a' })).rejects.toThrow('regular');
    await expect(limited.register({ content: 'ok', name: 'ok.txt', workspaceId: '' })).rejects.toThrow('workspaceId');
  });

  it('rebuilds from manifests, quarantines a corrupt index and isolates corrupt manifests', async () => {
    const kept = await repository.register({ content: 'kept', name: 'kept.txt', workspaceId: 'matter', createdAt: 1 });
    const damaged = await repository.register({ content: 'damaged', name: 'damaged.txt', workspaceId: 'matter', createdAt: 2 });
    const repositoryRoot = path.join(root, 'repository');
    await fs.writeFile(path.join(repositoryRoot, 'index.json'), '{broken');
    await fs.writeFile(path.join(repositoryRoot, 'manifests', `${damaged.id}.json`), '{also broken');

    const recovered = new LocalEvidenceRepository(repositoryRoot);
    await recovered.whenReady();
    expect((await recovered.list()).map((item) => item.id)).toEqual([kept.id]);
    const quarantine = await fs.readdir(path.join(repositoryRoot, 'quarantine'));
    expect(quarantine.length).toBeGreaterThanOrEqual(2);
    const rebuiltIndex = JSON.parse(await fs.readFile(path.join(repositoryRoot, 'index.json'), 'utf8'));
    expect(rebuiltIndex.artifacts).toHaveLength(1);
  });

  it('requires a preview for cleanup and restores both content and metadata on undo', async () => {
    const active = await repository.register({ content: 'active', name: 'active.txt', workspaceId: 'matter', createdAt: 1 });
    const archived = await repository.register({ content: 'archived', name: 'archived.txt', workspaceId: 'matter', createdAt: 2 });
    await repository.archive(archived.id);
    const recent = await repository.register({ content: 'recent', name: 'recent.txt', workspaceId: 'matter', createdAt: Date.now() });
    await expect(repository.cleanup('not-a-preview')).rejects.toThrow();

    const preview = await repository.previewCleanup({ olderThanDays: 1 });
    expect(preview.artifactIds).toEqual([archived.id]);
    expect(preview.artifactIds).not.toContain(active.id);
    expect(preview.artifactIds).not.toContain(recent.id);
    const cleanup = await repository.cleanup(preview.id);
    expect(cleanup.artifactCount).toBe(1);
    expect((await repository.list()).map((item) => item.id)).toEqual(expect.arrayContaining([active.id, recent.id]));
    await expect(repository.exportArtifact(archived.id, path.join(root, 'should-not-exist.txt'))).rejects.toThrow('not found');
    await expect(repository.cleanup(preview.id)).rejects.toThrow('consumed');

    expect(await repository.undoCleanup(cleanup.undoId)).toEqual({ undoId: cleanup.undoId, restoredArtifacts: 1, restoredBlobs: 1 });
    const restored = await repository.get(archived.id);
    expect(restored?.archivedAt).toBeDefined();
    const exported = await repository.exportArtifact(archived.id, path.join(root, 'export.txt'));
    expect(await fs.readFile(exported.path, 'utf8')).toBe('archived');
    await expect(repository.undoCleanup(cleanup.undoId)).rejects.toThrow('completed cleanup');
  });

  it('retains a shared blob when only one logical registration is cleaned', async () => {
    const first = await repository.register({ content: 'shared', name: 'first.txt', workspaceId: 'a', createdAt: 1 });
    const second = await repository.register({ content: 'shared', name: 'second.txt', workspaceId: 'b', createdAt: 1 });
    await repository.archive(first.id);
    const preview = await repository.previewCleanup({ before: 10 });
    const cleaned = await repository.cleanup(preview.id);
    expect(cleaned.blobCount).toBe(0);
    const exported = await repository.exportArtifact(second.id, path.join(root, 'shared.txt'));
    expect(await fs.readFile(exported.path, 'utf8')).toBe('shared');
    expect((await repository.undoCleanup(cleaned.undoId)).restoredBlobs).toBe(0);
  });

  it('adapts runtime, research and evidence bundles without duplicate logical or physical registrations', async () => {
    const capture = path.join(root, 'capture.txt');
    await fs.writeFile(capture, 'captured body');
    const task = { id: 'task-1', kind: 'research', status: 'completed', title: '质量调查', workspaceId: 'matter', result: { finding: '质量异议' }, createdAt: 1, updatedAt: 2 };
    expect((await repository.importRuntimeTasks([task])).artifacts).toHaveLength(1);
    expect((await repository.importRuntimeTasks([task])).artifacts).toHaveLength(1);
    const report = { id: 'report-1', workspaceId: 'matter', createdAt: 3, goal: '质量调查', summary: '正文', sources: [{ ref: 'W1', textPath: capture, capturedAt: 3 }] };
    expect((await repository.importResearch(report)).artifacts).toHaveLength(2);
    expect((await repository.importResearch(report)).artifacts).toHaveLength(2);
    const bundle = { id: 'bundle-1', matterId: 'matter', createdAt: 4, sources: [{ id: 'S1', ref: 'E1', anchor: { path: capture } }] };
    expect((await repository.importEvidenceBundle(bundle)).artifacts).toHaveLength(2);

    const stats = await repository.stats();
    expect(stats.totalArtifacts).toBe(5);
    expect(stats.blobCount).toBe(4);
    expect(await repository.search({ text: '质量异议' })).toHaveLength(1);
  });
});

describe('evidence repository IPC', () => {
  it('exposes list/register/search/stats/archive/preview-cleanup/cleanup/undo/export', async () => {
    registerEvidenceRepositoryIpc({ repository });
    const artifact = await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.register, { content: 'IPC evidence', name: 'ipc.txt', workspaceId: 'ipc', createdAt: 1 });
    expect((await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.list, { workspaceId: 'ipc' }))[0].id).toBe(artifact.id);
    expect((await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.search, { text: 'IPC evidence' }))).toHaveLength(1);
    expect((await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.stats)).totalArtifacts).toBe(1);
    expect((await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.archive, { id: artifact.id })).archivedAt).toBeDefined();
    expect(await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.list, { includeArchived: false })).toHaveLength(0);
    const preview = await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.previewCleanup, { before: 10 });
    const cleaned = await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.cleanup, preview.id);
    expect(await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.list, {})).toHaveLength(0);
    await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.undo, cleaned.undoId);
    const destination = path.join(root, 'ipc-export.txt');
    await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.export, { id: artifact.id, destinationPath: destination });
    expect(await fs.readFile(destination, 'utf8')).toBe('IPC evidence');
  });

  it('uses the save dialog for export and returns an explicit cancellation', async () => {
    registerEvidenceRepositoryIpc({ repository });
    const artifact = await repository.register({ content: 'dialog', name: 'dialog.txt', workspaceId: 'ipc' });
    state.saveDialog.mockResolvedValue({ canceled: true });
    expect(await invoke(EVIDENCE_REPOSITORY_IPC_CHANNELS.export, { id: artifact.id })).toEqual({ canceled: true });
    expect(state.saveDialog).toHaveBeenCalledWith(expect.objectContaining({ defaultPath: path.join(root, 'dialog.txt') }));
  });
});
