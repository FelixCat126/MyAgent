import type { FileInfo } from '../types';
import type { LossScenario } from '../legalPro/types';

export type LegalDeliveryArtifactKind = 'source-material' | 'work-product' | 'reading-copy' | 'assembly' | 'manifest' | 'archive';

export interface LegalDeliveryArtifact extends FileInfo {
  id: string;
  kind: LegalDeliveryArtifactKind;
  relativePath: string;
  sha256: string;
  pageCount?: number;
  startPage?: number;
  endPage?: number;
}

export type LegalDeliveryMode = 'draft' | 'final';

export interface LegalDeliveryManifest {
  schemaVersion: 1;
  generationId: string;
  matterId?: string;
  sourceTaskId: string;
  lineageId: string;
  revision: number;
  createdAt: number;
  sourceFingerprint: string;
  hearingTaskId?: string;
  generatorVersion: string;
  mode: LegalDeliveryMode;
  testDraft: false;
  readyForFinalDelivery: boolean;
  lossScenarioId?: LossScenario['id'];
  claimedAmount?: string;
  lossCurrency?: string;
  artifacts: LegalDeliveryArtifact[];
  warnings: string[];
}

export interface LegalDeliveryRecord {
  /** Optional only for records written before publication receipts were explicit. */
  published?: true;
  generationId: string;
  sourceTaskId: string;
  lineageId: string;
  revision: number;
  createdAt: number;
  sourceFingerprint: string;
  hearingTaskId?: string;
  /** Optional only for records written before delivery modes existed. */
  mode?: LegalDeliveryMode;
  testDraft?: false;
  readyForFinalDelivery?: boolean;
  directory: string;
  manifestPath: string;
  archive: FileInfo;
  assembly?: FileInfo;
  artifactCount: number;
}

export interface LegalDeliveryResult {
  manifest: LegalDeliveryManifest;
  record: LegalDeliveryRecord;
}

export interface LegalDeliveryRequest {
  taskId: string;
}
