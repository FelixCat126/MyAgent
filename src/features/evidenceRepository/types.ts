export type EvidenceArtifactKind =
  | 'runtime-task'
  | 'research'
  | 'evidence-bundle'
  | 'document'
  | 'image'
  | 'audio'
  | 'video'
  | 'export'
  | 'other';

export interface ArtifactSourceMetadata {
  adapter?: 'runtime-task' | 'research' | 'evidence-bundle' | 'manual';
  taskId?: string;
  bundleId?: string;
  sourceId?: string;
  ref?: string;
  uri?: string;
}

/** A logical registration. Multiple registrations can share one physical SHA-256 blob. */
export interface EvidenceArtifact {
  id: string;
  sha256: string;
  size: number;
  mimeType: string;
  /** Lower-case alias retained for clients whose metadata schema uses "mimetype". */
  mimetype: string;
  name: string;
  workspaceId: string;
  kind: EvidenceArtifactKind;
  createdAt: number;
  archivedAt?: number;
  description?: string;
  /** Bounded, plain-text metadata used by local search; never inferred from binary content. */
  text?: string;
  source?: ArtifactSourceMetadata;
}

export interface RegisterEvidenceArtifactInput {
  filePath?: string;
  content?: string | Uint8Array | ArrayBuffer;
  encoding?: 'utf8' | 'base64';
  name: string;
  workspaceId: string;
  kind?: EvidenceArtifactKind;
  mimeType?: string;
  mimetype?: string;
  createdAt?: number;
  description?: string;
  text?: string;
  source?: ArtifactSourceMetadata;
}

export interface EvidenceArtifactQuery {
  workspaceId?: string;
  kind?: EvidenceArtifactKind;
  text?: string;
  from?: number | string;
  to?: number | string;
  includeArchived?: boolean;
  limit?: number;
  offset?: number;
}

export interface EvidenceStorageStats {
  totalArtifacts: number;
  activeArtifacts: number;
  archivedArtifacts: number;
  blobCount: number;
  logicalBytes: number;
  physicalBytes: number;
  deduplicatedBytes: number;
  workspaceCount: number;
  undoRecordCount: number;
  byWorkspace: Array<{ workspaceId: string; artifacts: number; bytes: number }>;
}

export interface EvidenceRetentionPolicy {
  /** Exactly one of olderThanDays or before is required. */
  olderThanDays?: number;
  before?: number | string;
  workspaceId?: string;
  kind?: EvidenceArtifactKind;
  /** Archived-only is the safe default. Active records require an explicit opt-in. */
  includeUnarchived?: boolean;
  limit?: number;
}

export interface EvidenceCleanupPreview {
  id: string;
  createdAt: number;
  expiresAt: number;
  policy: EvidenceRetentionPolicy;
  artifacts: EvidenceArtifact[];
  artifactIds: string[];
  logicalBytes: number;
  blobCount: number;
  consumedByUndoId?: string;
}

export interface EvidenceUndoRecord {
  id: string;
  previewId: string;
  createdAt: number;
  completedAt?: number;
  undoneAt?: number;
  status: 'prepared' | 'completed' | 'undone';
  artifacts: EvidenceArtifact[];
  blobs: Array<{ sha256: string; size: number }>;
}

export interface EvidenceCleanupResult {
  previewId: string;
  undoId: string;
  artifactCount: number;
  logicalBytes: number;
  blobCount: number;
}

export interface EvidenceUndoResult {
  undoId: string;
  restoredArtifacts: number;
  restoredBlobs: number;
}

export interface EvidenceExportResult {
  path: string;
  sha256: string;
  bytes: number;
}

export interface EvidenceImportFailure {
  name: string;
  error: string;
}

export interface EvidenceImportResult {
  artifacts: EvidenceArtifact[];
  failures: EvidenceImportFailure[];
}

export interface EvidenceRepositoryListResult {
  artifacts: EvidenceArtifact[];
  total: number;
}
