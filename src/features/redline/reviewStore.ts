import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import {
  isReviewStatus,
  type ReviewDecision,
  type ReviewDecisionMap,
  type ReviewDecisionsByReport,
  type ReviewStatus,
} from './types';

export const REDLINE_REVIEW_STORAGE_KEY = 'redline-review-storage';

export interface RedlineReviewState {
  decisions: ReviewDecisionsByReport;
  setDecision: (
    reportId: string,
    changeId: string,
    status: ReviewStatus,
    note?: string,
    now?: number,
  ) => void;
  setNote: (reportId: string, changeId: string, note: string, now?: number) => void;
  clearReport: (reportId: string) => void;
}

export function pendingReviewDecision(): ReviewDecision {
  return { status: 'pending', note: '', updatedAt: 0 };
}

/** Missing and malformed decisions always remain pending; no code path auto-accepts. */
export function getReviewDecision(
  decisions: ReviewDecisionMap | undefined,
  changeId: string,
): ReviewDecision {
  const decision = decisions?.[changeId];
  if (!decision || !isReviewStatus(decision.status)) return pendingReviewDecision();
  return {
    status: decision.status,
    note: typeof decision.note === 'string' ? decision.note : '',
    updatedAt: Number.isFinite(decision.updatedAt) ? decision.updatedAt : 0,
  };
}

function normalizeDecision(value: unknown): ReviewDecision | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const candidate = value as Partial<ReviewDecision>;
  if (!isReviewStatus(candidate.status)) return undefined;
  return {
    status: candidate.status,
    note: typeof candidate.note === 'string' ? candidate.note.slice(0, 50_000) : '',
    updatedAt: typeof candidate.updatedAt === 'number' && Number.isFinite(candidate.updatedAt)
      ? candidate.updatedAt
      : 0,
  };
}

function normalizeDecisionMap(value: unknown): ReviewDecisionMap {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: ReviewDecisionMap = {};
  for (const [changeId, decision] of Object.entries(value)) {
    const normalized = normalizeDecision(decision);
    if (normalized) result[changeId] = normalized;
  }
  return result;
}

function normalizeDecisions(value: unknown): ReviewDecisionsByReport {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const result: ReviewDecisionsByReport = {};
  for (const [reportId, decisions] of Object.entries(value)) {
    result[reportId] = normalizeDecisionMap(decisions);
  }
  return result;
}

export function summarizeReviewDecisions(
  changeIds: readonly string[],
  decisions: ReviewDecisionMap | undefined,
): Record<ReviewStatus, number> {
  const summary: Record<ReviewStatus, number> = { pending: 0, accepted: 0, rejected: 0, note: 0 };
  for (const changeId of changeIds) summary[getReviewDecision(decisions, changeId).status] += 1;
  return summary;
}

export const useRedlineReviewStore = create<RedlineReviewState>()(persist((set) => ({
  decisions: {},
  setDecision: (reportId, changeId, status, note, now = Date.now()) => {
    if (!reportId || !changeId || !isReviewStatus(status)) return;
    set((state) => {
      const report = state.decisions[reportId] || {};
      const previous = getReviewDecision(report, changeId);
      return {
        decisions: {
          ...state.decisions,
          [reportId]: {
            ...report,
            [changeId]: {
              status,
              note: note === undefined ? previous.note : note.slice(0, 50_000),
              updatedAt: now,
            },
          },
        },
      };
    });
  },
  setNote: (reportId, changeId, note, now = Date.now()) => {
    if (!reportId || !changeId) return;
    set((state) => {
      const report = state.decisions[reportId] || {};
      const previous = getReviewDecision(report, changeId);
      return {
        decisions: {
          ...state.decisions,
          [reportId]: {
            ...report,
            [changeId]: { ...previous, note: note.slice(0, 50_000), updatedAt: now },
          },
        },
      };
    });
  },
  clearReport: (reportId) => set((state) => {
    if (!state.decisions[reportId]) return state;
    const decisions = { ...state.decisions };
    delete decisions[reportId];
    return { decisions };
  }),
}), {
  name: REDLINE_REVIEW_STORAGE_KEY,
  version: 1,
  storage: zustandPersistJson,
  partialize: (state) => ({ decisions: state.decisions }),
  migrate: (persisted) => ({
    decisions: normalizeDecisions((persisted as { decisions?: unknown } | undefined)?.decisions),
  }),
  merge: (persisted, current) => ({
    ...current,
    decisions: normalizeDecisions((persisted as { decisions?: unknown } | undefined)?.decisions),
  }),
}));
