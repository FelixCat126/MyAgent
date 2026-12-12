import type { RuntimeTask, TaskStatus } from '../runtime/api';
import { canRetryTask, type TaskArtifact } from '../runtime/executionProtocol';
import {
  hasProfessionalPackDeliveryClassificationMetadata,
  isProfessionalPackPublishedArtifact,
  resolveProfessionalPackDeliveryClassification,
} from './resultProtocol';

export interface ProfessionalPackPendingReview {
  reviewId: string;
  stepId: string;
  fingerprint: string;
}

/** A deliberately narrow view: no prompt, checkpoint, or raw task result enters chat state. */
export interface ProfessionalPackTaskArtifact extends TaskArtifact {
  type: string;
  size: number;
  sha256: string;
  kind?: string;
}

export interface ProfessionalPackPublicationReceiptProjection {
  generationId: string;
  revision?: number;
  artifacts: ProfessionalPackTaskArtifact[];
}

export interface ProfessionalPackTaskProjection {
  taskId: string;
  status: TaskStatus;
  currentStep?: string;
  error?: string;
  artifacts: ProfessionalPackTaskArtifact[];
  pendingReview: ProfessionalPackPendingReview | null;
  deliveryRejected: boolean;
  canRetry: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Chat output is derived only from direct host publication receipts in the
 * pack execution outputs. Plans, sources and arbitrary path-bearing engine
 * results are deliberately not scanned for lookalike artifacts.
 */
export function professionalPackPublicationReceipts(task: RuntimeTask): ProfessionalPackPublicationReceiptProjection[] {
  if (task.status !== 'completed' || !isRecord(task.result) || !isRecord(task.result.outputs)) return [];
  const receipts = new Map<string, ProfessionalPackPublicationReceiptProjection>();
  for (const output of Object.values(task.result.outputs)) {
    if (!isRecord(output) || output.published !== true || output.externalSubmission !== false
      || typeof output.generationId !== 'string' || !output.generationId.trim()
      || !isRecord(output.classification) || !hasProfessionalPackDeliveryClassificationMetadata(output)) continue;
    const publishedArtifacts = output.publicationArtifacts === undefined ? output.artifacts : output.publicationArtifacts;
    if (!Array.isArray(publishedArtifacts) || !publishedArtifacts.length
      || !publishedArtifacts.every(isProfessionalPackPublishedArtifact)) continue;
    try {
      // Absence is a legacy draft elsewhere in the protocol, but is not enough
      // to promote an arbitrary task result into a chat delivery receipt.
      resolveProfessionalPackDeliveryClassification(output);
    } catch {
      continue;
    }
    const artifacts = publishedArtifacts.map((artifact) => ({
      path: artifact.path,
      name: artifact.name,
      type: artifact.type,
      size: artifact.size,
      sha256: artifact.sha256,
      kind: artifact.kind,
    }));
    const revision = typeof output.revision === 'number' && Number.isSafeInteger(output.revision) && output.revision > 0
      ? output.revision : undefined;
    const current = receipts.get(output.generationId);
    receipts.set(output.generationId, {
      generationId: output.generationId,
      ...(revision !== undefined ? { revision } : {}),
      artifacts: [...(current?.artifacts ?? []), ...artifacts],
    });
  }
  return [...receipts.values()];
}

function professionalPackArtifacts(task: RuntimeTask): ProfessionalPackTaskArtifact[] {
  const artifacts = new Map<string, ProfessionalPackTaskArtifact>();
  for (const receipt of professionalPackPublicationReceipts(task)) {
    for (const artifact of receipt.artifacts) {
      if (artifacts.has(artifact.path)) continue;
      const { kind: _kind, ...chatArtifact } = artifact;
      artifacts.set(artifact.path, chatArtifact);
    }
  }
  return [...artifacts.values()];
}

export function professionalPackPendingReview(task: RuntimeTask): ProfessionalPackPendingReview | null {
  const value = task.checkpoint?.pendingReview;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.reviewId !== 'string' || !candidate.reviewId
    || typeof candidate.stepId !== 'string' || !candidate.stepId
    || typeof candidate.fingerprint !== 'string' || !/^[a-f0-9]{64}$/i.test(candidate.fingerprint)) return null;
  return { reviewId: candidate.reviewId, stepId: candidate.stepId, fingerprint: candidate.fingerprint };
}

export function professionalPackDeliveryRejected(task: RuntimeTask): boolean {
  const marker = task.checkpoint?.terminalDeliveryRejection;
  if (marker && typeof marker === 'object' && !Array.isArray(marker)) {
    const value = marker as Record<string, unknown>;
    if (typeof value.reviewId === 'string' && value.reviewId && typeof value.stepId === 'string' && value.stepId) return true;
  }
  // Legacy rejected deliveries have no terminal marker, only the public task error.
  return task.status === 'failed' && typeof task.error === 'string' && task.error.includes('人工驳回交付');
}

/** Project a real RuntimeTask without treating review proposals or failed results as delivery. */
export function projectProfessionalPackTask(task: RuntimeTask): ProfessionalPackTaskProjection {
  const pendingReview = professionalPackPendingReview(task);
  const deliveryRejected = professionalPackDeliveryRejected(task);
  const current = [...task.steps].reverse().find((step) => step.status === 'running')
    ?? (pendingReview ? [...task.steps].reverse().find((step) => step.key === pendingReview.stepId) : undefined)
    ?? task.steps.at(-1);
  return {
    taskId: task.id,
    status: task.status,
    ...(current?.title ? { currentStep: current.title } : {}),
    ...(task.error ? { error: task.error } : {}),
    artifacts: professionalPackArtifacts(task),
    pendingReview,
    deliveryRejected,
    // A review-bound or terminally rejected task must use its explicit professional flow.
    canRetry: !pendingReview && !deliveryRejected && canRetryTask(task),
  };
}
