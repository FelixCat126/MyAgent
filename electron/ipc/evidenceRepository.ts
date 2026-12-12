import { app, dialog, ipcMain } from 'electron';
import path from 'node:path';
import { EVIDENCE_REPOSITORY_IPC_CHANNELS } from '../../src/features/evidenceRepository/api';
import { LocalEvidenceRepository } from '../../src/features/evidenceRepository/LocalEvidenceRepository';
import type { EvidenceArtifact, EvidenceArtifactQuery, EvidenceExportResult, EvidenceRetentionPolicy, RegisterEvidenceArtifactInput } from '../../src/features/evidenceRepository/types';
import type { EvidenceBundleImportShape, EvidenceImportOptions, ResearchReportImportShape, RuntimeTaskImportShape } from '../../src/features/evidenceRepository/imports';
import { assertMatterReadable } from './matterSecurity';

export interface EvidenceRepositoryIpcOptions {
  repository?: LocalEvidenceRepository;
  root?: string;
}

export { EVIDENCE_REPOSITORY_IPC_CHANNELS };

let sharedRepository: LocalEvidenceRepository | undefined;
function defaultRepository(): LocalEvidenceRepository {
  if (!sharedRepository) sharedRepository = new LocalEvidenceRepository(path.join(app.getPath('userData'), 'MyAgent', 'EvidenceRepository'));
  return sharedRepository;
}

export function registerEvidenceArtifactNow(input: RegisterEvidenceArtifactInput): Promise<EvidenceArtifact> {
  return defaultRepository().register(input);
}

/**
 * Registers the complete main-process surface. The default repository is created lazily,
 * after Electron app readiness; tests and embedders can supply an isolated repository.
 */
export function registerEvidenceRepositoryIpc(options: EvidenceRepositoryIpcOptions = {}) {
  let repository: LocalEvidenceRepository | undefined = options.repository;
  const getRepository = (): LocalEvidenceRepository => {
    if (!repository) repository = options.root ? new LocalEvidenceRepository(options.root) : defaultRepository();
    return repository;
  };

  const guard = (workspaceId?: string) => { if (workspaceId) assertMatterReadable(workspaceId); };
  const guardArtifact = async (id: string) => {
    const artifact = await getRepository().get(id);
    if (artifact) guard(artifact.workspaceId);
  };

  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.list, (_event, query?: EvidenceArtifactQuery) => { guard(query?.workspaceId); return getRepository().list(query); });
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.register, (_event, input: RegisterEvidenceArtifactInput) => { guard(input.workspaceId); return getRepository().register(input); });
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.search, (_event, query?: EvidenceArtifactQuery) => { guard(query?.workspaceId); return getRepository().search(query); });
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.stats, () => getRepository().stats());
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.archive, async (_event, input: { id: string; archived?: boolean }) => { await guardArtifact(input.id); return getRepository().archive(input.id, input.archived); });
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.previewCleanup, (_event, policy: EvidenceRetentionPolicy) => { guard(policy.workspaceId); return getRepository().previewCleanup(policy); });
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.cleanup, (_event, previewId: string) => getRepository().cleanup(previewId));
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.undo, (_event, undoId: string) => getRepository().undoCleanup(undoId));
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.export, async (_event, input: { id: string; destinationPath?: string; overwrite?: boolean }): Promise<EvidenceExportResult | { canceled: true }> => {
    const artifact = await getRepository().get(input.id);
    if (artifact) guard(artifact.workspaceId);
    let destinationPath = input.destinationPath;
    if (!destinationPath) {
      const artifact = await getRepository().get(input.id);
      if (!artifact) throw new Error('Artifact not found');
      const selection = await dialog.showSaveDialog({
        title: 'Export evidence artifact',
        defaultPath: path.join(app.getPath('documents'), artifact.name),
      });
      if (selection.canceled || !selection.filePath) return { canceled: true };
      destinationPath = selection.filePath;
    }
    return getRepository().exportArtifact(input.id, destinationPath, input.overwrite ?? Boolean(!input.destinationPath));
  });
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.importRuntime, (_event, input: { tasks: RuntimeTaskImportShape[] } & EvidenceImportOptions) => { guard(input.workspaceId); for (const task of input.tasks) guard(task.workspaceId); return getRepository().importRuntimeTasks(input.tasks, input); });
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.importResearch, (_event, input: { report: ResearchReportImportShape } & EvidenceImportOptions) => { guard(input.workspaceId ?? input.report.workspaceId); return getRepository().importResearch(input.report, input); });
  ipcMain.handle(EVIDENCE_REPOSITORY_IPC_CHANNELS.importBundle, (_event, input: { bundle: EvidenceBundleImportShape } & EvidenceImportOptions) => { guard(input.workspaceId ?? input.bundle.matterId ?? input.bundle.workspaceId); return getRepository().importEvidenceBundle(input.bundle, input); });
  return { getRepository };
}

// Main integration only needs to import this module; preload can bind the channel contract later.
registerEvidenceRepositoryIpc();
