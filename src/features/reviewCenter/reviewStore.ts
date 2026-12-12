import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import type { EvidenceReviewDecision, ReviewReadReceipt } from './types';

export const REVIEW_CENTER_STORAGE_KEY = 'review-center-decisions-storage';
export const REVIEW_CENTER_STORAGE_VERSION = 1;

export interface ReviewCenterState {
  evidenceDecisions: Record<string, EvidenceReviewDecision>;
  readReceipts: Record<string, ReviewReadReceipt>;
  markEvidenceReviewed: (itemId: string, reason: string, now?: number) => EvidenceReviewDecision;
  markRead: (itemId: string, reason: string, now?: number) => ReviewReadReceipt;
}

function normalizeEvidenceDecisions(value: unknown): Record<string, EvidenceReviewDecision> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, EvidenceReviewDecision> = {};
  for (const [itemId, candidate] of Object.entries(value)) {
    if (!candidate || typeof candidate !== 'object') continue;
    const decision = candidate as Partial<EvidenceReviewDecision>;
    if (decision.status !== 'reviewed' || typeof decision.reason !== 'string') continue;
    result[itemId] = {
      status: 'reviewed',
      actor: 'local-user',
      reason: decision.reason,
      reviewedAt: typeof decision.reviewedAt === 'number' && Number.isFinite(decision.reviewedAt)
        ? decision.reviewedAt
        : 0,
    };
  }
  return result;
}

function normalizeReadReceipts(value: unknown): Record<string, ReviewReadReceipt> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: Record<string, ReviewReadReceipt> = {};
  for (const [itemId, candidate] of Object.entries(value)) {
    if (!candidate || typeof candidate !== 'object') continue;
    const receipt = candidate as Partial<ReviewReadReceipt>;
    if (typeof receipt.readAt !== 'number' || !Number.isFinite(receipt.readAt)) continue;
    result[itemId] = {
      actor: 'local-user',
      readAt: receipt.readAt,
      reason: typeof receipt.reason === 'string' ? receipt.reason : '',
    };
  }
  return result;
}

function normalizePersisted(value: unknown): Pick<ReviewCenterState, 'evidenceDecisions' | 'readReceipts'> {
  const raw = value && typeof value === 'object'
    ? value as { evidenceDecisions?: unknown; readReceipts?: unknown }
    : {};
  return {
    evidenceDecisions: normalizeEvidenceDecisions(raw.evidenceDecisions),
    readReceipts: normalizeReadReceipts(raw.readReceipts),
  };
}

export const useReviewCenterStore = create<ReviewCenterState>()(persist((set) => ({
  evidenceDecisions: {},
  readReceipts: {},
  markEvidenceReviewed: (itemId, reason, now = Date.now()) => {
    if (!itemId || !reason.trim()) throw new Error('人工复核必须填写理由');
    const decision: EvidenceReviewDecision = {
      status: 'reviewed',
      actor: 'local-user',
      reason: reason.trim(),
      reviewedAt: now,
    };
    set((state) => ({
      evidenceDecisions: { ...state.evidenceDecisions, [itemId]: decision },
    }));
    return decision;
  },
  markRead: (itemId, reason, now = Date.now()) => {
    if (!itemId || !reason.trim()) throw new Error('标记已阅读必须填写理由');
    const receipt: ReviewReadReceipt = {
      actor: 'local-user',
      readAt: now,
      reason: reason.trim(),
    };
    set((state) => ({ readReceipts: { ...state.readReceipts, [itemId]: receipt } }));
    return receipt;
  },
}), {
  name: REVIEW_CENTER_STORAGE_KEY,
  version: REVIEW_CENTER_STORAGE_VERSION,
  storage: zustandPersistJson,
  partialize: (state) => ({
    evidenceDecisions: state.evidenceDecisions,
    readReceipts: state.readReceipts,
  }),
  migrate: normalizePersisted,
  merge: (persisted, current) => ({ ...current, ...normalizePersisted(persisted) }),
}));
