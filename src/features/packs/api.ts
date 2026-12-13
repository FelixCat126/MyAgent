import type { FileInfo } from '../../types/message';
import type {
  PackCatalogResponse,
  PackInstallState,
  ProfessionalPackBundleManifest,
  ProfessionalPackOrigin,
} from './types';

export const PROFESSIONAL_PACK_IPC_CHANNELS = {
  catalog: 'professional-packs:catalog',
  states: 'professional-packs:states',
  install: 'professional-packs:install',
  importLocal: 'professional-packs:import-local',
  feedGet: 'professional-packs:feed-get',
  feedSet: 'professional-packs:feed-set',
  update: 'professional-packs:update',
  approveUpdate: 'professional-packs:approve-update',
  rollback: 'professional-packs:rollback',
  setPinned: 'professional-packs:set-pinned',
  active: 'professional-packs:active',
  details: 'professional-packs:details',
  chooseSources: 'professional-packs:choose-sources',
  grantSources: 'professional-packs:grant-sources',
  discoverWorkbooks: 'professional-packs:discover-workbooks',
  draftGet: 'professional-packs:draft-get',
  draftSave: 'professional-packs:draft-save',
  draftClear: 'professional-packs:draft-clear',
  run: 'professional-packs:run',
  review: 'professional-packs:review',
  changed: 'professional-packs:changed',
} as const;

export type PackManagerFailure = { ok: false; error: string };
export type PackCatalogResult = { ok: true; catalog: PackCatalogResponse } | PackManagerFailure;
export type PackStateResult = { ok: true; state: PackInstallState } | PackManagerFailure;
export type PackStatesResult = { ok: true; states: PackInstallState[] } | PackManagerFailure;
export type PackLocalImportResult = { ok: true; canceled: true } | { ok: true; canceled?: false; state: PackInstallState } | PackManagerFailure;
export type PackFeedConfigResult = { ok: true; feedUrl: string } | PackManagerFailure;

export interface PackReleaseRequest {
  packId: string;
  releaseId?: string;
}

export interface PackRollbackRequest {
  packId: string;
  version: string;
  releaseDigest?: string;
}

export interface PackPinRequest {
  packId: string;
  pinned: boolean;
}

export interface ProfessionalPackRunInput {
  requestId: string;
  packId: string;
  executionId: string;
  actionId?: string;
  operation: 'run' | 'revise' | 'review' | 'deliver';
  input: unknown;
  grantIds?: string[];
  workspaceId?: string;
  parentTaskId?: string;
  expectedOrigin?: ProfessionalPackOrigin;
}

export interface ProfessionalPackReviewInput {
  taskId: string;
  reviewId: string;
  reason: string;
  decision?: 'approve' | 'reject';
  reviewer?: string;
  subjectId?: string;
  subjectRevision?: number;
}

export type ProfessionalPackTaskStart = { ok: true; taskId: string } | PackManagerFailure;

export interface ProfessionalPackActiveDetails {
  origin: ProfessionalPackOrigin;
  manifest: ProfessionalPackBundleManifest;
}

export interface ProfessionalPackSourceSelection {
  files: FileInfo[];
  grantIds: string[];
}

export interface ProfessionalPackWorkbookCandidate {
  candidateId: string;
  sourceId: string;
  fileId: string;
  path: string;
  fileName: string;
  discoverySize: number;
  discoverySha256: string;
  sheet: string;
  range: string;
  hasHeader: boolean;
  headerRow: number;
  headers: string[];
  kind: string | null;
  confidence: number;
  mapping: { columns: Record<string, string> };
  missingFields: string[];
  reason: string;
  verification: 'unverified';
  requiresConfirmation: true;
}

export type ProfessionalPackWorkbookRejectionCode = 'unrecognized' | 'ambiguous' | 'missing-fields' | 'duplicate-file';

export interface ProfessionalPackWorkbookRejectedSource {
  rejectionId: string;
  code: ProfessionalPackWorkbookRejectionCode;
  fileId: string;
  path: string;
  fileName: string;
  discoverySize: number;
  discoverySha256: string;
  /** Present for Sheet-level rejections; duplicate-file is file-level. */
  sheet?: string;
  range?: string;
  kind: string | null;
  missingFields: string[];
  duplicateOfFileId?: string;
  reason: string;
}

export interface ProfessionalPackWorkbookDiscoveryResult {
  requestId: string;
  boundary: string;
  candidates: ProfessionalPackWorkbookCandidate[];
  rejectedSources?: ProfessionalPackWorkbookRejectedSource[];
  warnings: string[];
}

export interface ProfessionalPackDiscoverWorkbooksInput {
  packId: string;
  executionId: string;
  files: FileInfo[];
  grantIds: string[];
  expectedOrigin?: ProfessionalPackOrigin;
}

export interface ProfessionalPackChooseSourcesInput {
  packId: string;
  accept: string[];
  multiple: boolean;
  /** Declarative source-control identity; also lets isolated tours bind exact single-file fixtures. */
  controlId?: string;
  /** Historical workspaces bind new source grants to this exact verified origin, never the active release. */
  expectedOrigin?: ProfessionalPackOrigin;
}

export interface ProfessionalPackDraftKey {
  packId: string;
  origin: ProfessionalPackOrigin;
  workspaceId?: string;
  /** Existing task scope, or "new" for a not-yet-created task. */
  taskScope: string;
  viewId: string;
}

export interface ProfessionalPackDraftPayload {
  input: Record<string, unknown>;
  /** Raw JsonControl text, including temporarily invalid JSON. */
  jsonDrafts: Record<string, string>;
}

export interface ProfessionalPackDraftSnapshot {
  key: ProfessionalPackDraftKey;
  payload: ProfessionalPackDraftPayload;
  updatedAt: number;
}

export interface ProfessionalPackDraftSaveInput extends ProfessionalPackDraftKey {
  payload: ProfessionalPackDraftPayload;
}

export interface ProfessionalPackRendererAPI {
  professionalPackCatalog(): Promise<PackCatalogResult>;
  professionalPackStates(): Promise<PackStatesResult>;
  professionalPackInstall(input: PackReleaseRequest): Promise<PackStateResult>;
  /** Main verifies a signed .myagentpack (from native file picker or drag-and-drop) and requires explicit OS confirmation. */
  professionalPackImportLocal(filePath?: string): Promise<PackLocalImportResult>;
  professionalPackFeedGet?(): Promise<PackFeedConfigResult>;
  professionalPackFeedSet?(url: string): Promise<PackFeedConfigResult>;
  professionalPackUpdate(input: PackReleaseRequest): Promise<PackStateResult>;
  professionalPackApproveUpdate(input: PackReleaseRequest): Promise<PackStateResult>;
  professionalPackRollback(input: PackRollbackRequest): Promise<PackStateResult>;
  professionalPackSetPinned(input: PackPinRequest): Promise<PackStateResult>;
  professionalPackActive(packId: string): Promise<ProfessionalPackActiveDetails | null>;
  /** Reads the exact verified installed origin for history; never substitutes the active release. */
  professionalPackDetails(origin: ProfessionalPackOrigin): Promise<ProfessionalPackActiveDetails | null>;
  professionalPackChooseSources(input: ProfessionalPackChooseSourcesInput): Promise<ProfessionalPackSourceSelection>;
  professionalPackGrantSources(input: { packId: string; files: FileInfo[] }): Promise<ProfessionalPackSourceSelection>;
  /** Read-only signed discovery; creates no task, checkpoint or publication. */
  professionalPackDiscoverWorkbooks(input: ProfessionalPackDiscoverWorkbooksInput): Promise<ProfessionalPackWorkbookDiscoveryResult>;
  /** Encrypted view-scoped drafts; no task or source grant is created by these methods. */
  professionalPackDraftGet(key: ProfessionalPackDraftKey): Promise<ProfessionalPackDraftSnapshot | undefined>;
  professionalPackDraftSave(input: ProfessionalPackDraftSaveInput): Promise<{ ok: true; updatedAt: number } | PackManagerFailure>;
  professionalPackDraftClear(key: ProfessionalPackDraftKey): Promise<{ ok: true } | PackManagerFailure>;
  professionalPackRun(input: ProfessionalPackRunInput): Promise<ProfessionalPackTaskStart>;
  professionalPackReview(input: ProfessionalPackReviewInput): Promise<{ ok: true } | PackManagerFailure>;
  onProfessionalPackChanged(callback: () => void): () => void;
}
