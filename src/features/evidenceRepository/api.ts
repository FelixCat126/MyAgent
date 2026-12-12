import type {
  EvidenceArtifact,
  EvidenceArtifactQuery,
  EvidenceCleanupPreview,
  EvidenceCleanupResult,
  EvidenceExportResult,
  EvidenceImportResult,
  EvidenceRetentionPolicy,
  EvidenceStorageStats,
  EvidenceUndoResult,
  RegisterEvidenceArtifactInput,
} from './types';
import type {
  EvidenceBundleImportShape,
  EvidenceImportOptions,
  ResearchReportImportShape,
  RuntimeTaskImportShape,
} from './imports';

export const EVIDENCE_REPOSITORY_IPC_CHANNELS = {
  list: 'evidence-repository:list',
  register: 'evidence-repository:register',
  search: 'evidence-repository:search',
  stats: 'evidence-repository:stats',
  archive: 'evidence-repository:archive',
  previewCleanup: 'evidence-repository:preview-cleanup',
  cleanup: 'evidence-repository:cleanup',
  undo: 'evidence-repository:undo',
  export: 'evidence-repository:export',
  importRuntime: 'evidence-repository:import-runtime',
  importResearch: 'evidence-repository:import-research',
  importBundle: 'evidence-repository:import-bundle',
} as const;

/** Preload-facing contract. No shared ElectronAPI file is required by this feature. */
export interface EvidenceRepositoryAPI {
  evidenceRepositoryList(query?: EvidenceArtifactQuery): Promise<EvidenceArtifact[]>;
  evidenceRepositoryRegister(input: RegisterEvidenceArtifactInput): Promise<EvidenceArtifact>;
  evidenceRepositorySearch(query?: EvidenceArtifactQuery): Promise<EvidenceArtifact[]>;
  evidenceRepositoryStats(): Promise<EvidenceStorageStats>;
  evidenceRepositoryArchive(input: { id: string; archived?: boolean }): Promise<EvidenceArtifact>;
  evidenceRepositoryPreviewCleanup(policy: EvidenceRetentionPolicy): Promise<EvidenceCleanupPreview>;
  evidenceRepositoryCleanup(previewId: string): Promise<EvidenceCleanupResult>;
  evidenceRepositoryUndoCleanup(undoId: string): Promise<EvidenceUndoResult>;
  evidenceRepositoryExport(input: { id: string; destinationPath?: string; overwrite?: boolean }): Promise<EvidenceExportResult | { canceled: true }>;
  evidenceRepositoryImportRuntime(input: { tasks: RuntimeTaskImportShape[] } & EvidenceImportOptions): Promise<EvidenceImportResult>;
  evidenceRepositoryImportResearch(input: { report: ResearchReportImportShape } & EvidenceImportOptions): Promise<EvidenceImportResult>;
  evidenceRepositoryImportEvidenceBundle(input: { bundle: EvidenceBundleImportShape } & EvidenceImportOptions): Promise<EvidenceImportResult>;
}
