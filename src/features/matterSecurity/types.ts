export const MATTER_PACKAGE_FORMAT = 'myagent-matter' as const;
export const MATTER_PACKAGE_VERSION = 1 as const;
export const MATTER_PACKAGE_EXTENSION = 'myagent-matter' as const;

export interface MatterProtectionStatus {
  matterId: string;
  protected: boolean;
  /** Unprotected matters are always reported as unlocked. */
  unlocked: boolean;
}

export interface MatterContentCounts {
  sessions: number;
  tasks: number;
  notes: number;
  todos: number;
  evidence: number;
  files: number;
}

export type MatterPackageFileKind = 'evidence' | 'artifact';

export interface MatterArtifactOption {
  path: string;
  name: string;
  kind: MatterPackageFileKind;
}

export interface MatterContents {
  matterId: string;
  counts: MatterContentCounts;
  artifacts: MatterArtifactOption[];
}

export interface MatterPackageFileManifest {
  id: string;
  archivePath: string;
  originalPath: string;
  name: string;
  kind: MatterPackageFileKind;
  size: number;
  sha256: string;
}

/** This manifest is stored inside the authenticated, encrypted archive. */
export interface MatterPackageManifest {
  format: typeof MATTER_PACKAGE_FORMAT;
  version: typeof MATTER_PACKAGE_VERSION;
  createdAt: number;
  matterId: string;
  matterTitle: string;
  counts: MatterContentCounts;
  files: MatterPackageFileManifest[];
}

export type MatterConflictKind = 'matter' | 'session' | 'task' | 'note' | 'todo' | 'evidence' | 'file';

export interface MatterImportConflict {
  id: string;
  kind: MatterConflictKind;
  sourceId: string;
  existingId?: string;
  importedId: string;
  resolution: 'keep-both';
  detail: string;
}

export interface MatterImportPreview {
  id: string;
  createdAt: number;
  sourceMatter: { id: string; title: string };
  targetMatterId: string;
  counts: MatterContentCounts;
  files: Array<{ name: string; kind: MatterPackageFileKind; size: number }>;
  conflicts: MatterImportConflict[];
  warnings: string[];
}

export interface MatterExportResult {
  path: string | null;
  bytes?: number;
  counts?: MatterContentCounts;
}

export interface MatterImportResult {
  matterId: string;
  counts: MatterContentCounts;
  conflicts: MatterImportConflict[];
  /** Existing renderer stores must rehydrate before the imported records are used. */
  restartRequired: true;
}

export interface MatterPasswordInput {
  matterId: string;
  password: string;
}

export interface MatterExportInput extends MatterPasswordInput {
  /** Only paths returned by matterSecurityGetContents are accepted. */
  artifactPaths?: string[];
  /** Isolated release-tour only; production always uses the save dialog. */
  outputPath?: string;
}

export interface MatterPreviewInput {
  password: string;
  /** Optional for embedding/tests. The normal UI uses the main-process file picker. */
  bytes?: Uint8Array;
}

/** Preload method names intentionally mirror these methods one-to-one. */
export interface MatterSecurityAPI {
  matterSecurityGetStatus(matterId: string): Promise<MatterProtectionStatus>;
  matterSecurityGetContents(matterId: string): Promise<MatterContents>;
  matterSecuritySetProtection(input: MatterPasswordInput): Promise<MatterProtectionStatus>;
  matterSecurityRemoveProtection(input: MatterPasswordInput): Promise<MatterProtectionStatus>;
  matterSecurityLock(matterId: string): Promise<MatterProtectionStatus>;
  matterSecurityUnlock(input: MatterPasswordInput): Promise<MatterProtectionStatus>;
  matterSecurityExport(input: MatterExportInput): Promise<MatterExportResult>;
  matterSecurityPreviewImport(input: MatterPreviewInput): Promise<MatterImportPreview | null>;
  matterSecurityMergeImport(input: { previewId: string }): Promise<MatterImportResult>;
}
