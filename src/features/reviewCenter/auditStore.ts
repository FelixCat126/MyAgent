import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import type { ReviewAuditEntry, ReviewAuditInput, ReviewAuditSnapshot } from './types';

export const REVIEW_AUDIT_STORAGE_KEY = 'review-center-audit-storage';
export const REVIEW_AUDIT_STORAGE_VERSION = 1;
export const REVIEW_AUDIT_GENESIS = 'REVIEW-CENTER-GENESIS';

export interface ReviewAuditState {
  readonly entries: readonly ReviewAuditEntry[];
  /** The only mutation API. There is intentionally no edit, remove or clear method. */
  appendAudit: (input: ReviewAuditInput, now?: number, id?: string) => ReviewAuditEntry;
}

export type ReviewAuditVerification =
  | { ok: true }
  | { ok: false; index: number; error: string };

function integrityPayload(entry: Omit<ReviewAuditEntry, 'integrity'>): string {
  return JSON.stringify([
    entry.id,
    entry.sequence,
    entry.itemId,
    entry.itemTitle,
    entry.itemType,
    entry.matterId,
    entry.action,
    entry.actor,
    entry.at,
    entry.reason,
    entry.before,
    entry.after,
    entry.outcome,
    entry.error ?? null,
    entry.previousHash,
  ]);
}

/**
 * Detects accidental or out-of-band changes before another record is appended.
 * This is an integrity chain, not a substitute for OS-level access control.
 */
export function reviewAuditDigest(entry: Omit<ReviewAuditEntry, 'integrity'>): string {
  const text = integrityPayload(entry);
  let left = 0x811c9dc5;
  let right = 0x9e3779b9;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    left = Math.imul(left ^ code, 0x01000193) >>> 0;
    right = Math.imul(right ^ code, 0x85ebca6b) >>> 0;
    right = ((right << 13) | (right >>> 19)) >>> 0;
  }
  return `${left.toString(16).padStart(8, '0')}${right.toString(16).padStart(8, '0')}`;
}

function freezeSnapshot(snapshot: ReviewAuditSnapshot): ReviewAuditSnapshot {
  return snapshot && typeof snapshot === 'object' ? Object.freeze(snapshot) : snapshot;
}

function freezeEntry(entry: ReviewAuditEntry): ReviewAuditEntry {
  if (!entry || typeof entry !== 'object') return entry;
  freezeSnapshot(entry.before);
  freezeSnapshot(entry.after);
  return Object.freeze(entry);
}

function freezeEntries(entries: readonly ReviewAuditEntry[]): readonly ReviewAuditEntry[] {
  return Object.freeze(entries.map(freezeEntry));
}

export function verifyReviewAuditLog(entries: readonly ReviewAuditEntry[]): ReviewAuditVerification {
  let previousHash = REVIEW_AUDIT_GENESIS;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index] as ReviewAuditEntry | undefined;
    try {
      if (!entry || typeof entry !== 'object') return { ok: false, index, error: '审计记录格式无效' };
      if (entry.sequence !== index + 1) return { ok: false, index, error: '审计序号不连续' };
      if (!entry.id || entry.actor !== 'local-user' || !Number.isFinite(entry.at)) {
        return { ok: false, index, error: '审计身份或时间无效' };
      }
      if (!entry.before || !entry.after || typeof entry.reason !== 'string') {
        return { ok: false, index, error: '审计前后状态或理由缺失' };
      }
      if (entry.previousHash !== previousHash) return { ok: false, index, error: '审计链前向摘要被修改' };
      const { integrity, ...unsigned } = entry;
      if (!integrity || reviewAuditDigest(unsigned) !== integrity) {
        return { ok: false, index, error: '审计内容完整性校验失败' };
      }
      previousHash = integrity;
    } catch {
      return { ok: false, index, error: '审计记录无法校验' };
    }
  }
  return { ok: true };
}

function auditId(now: number, sequence: number): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  return `review-audit-${now.toString(36)}-${sequence}-${Math.random().toString(36).slice(2, 10)}`;
}

export const useReviewAuditStore = create<ReviewAuditState>()(persist((set, get) => ({
  entries: Object.freeze([]),
  appendAudit: (input, now = Date.now(), id) => {
    if (input.actor !== 'local-user') throw new Error('审计操作者固定为 local-user');
    if (!input.reason.trim()) throw new Error('审计理由不能为空');
    if (!Number.isFinite(now)) throw new Error('审计时间无效');
    const entries = get().entries;
    const verification = verifyReviewAuditLog(entries);
    if (!verification.ok) {
      throw new Error(`审计日志第 ${verification.index + 1} 条校验失败：${verification.error}；已停止追加`);
    }
    const sequence = entries.length + 1;
    const previousHash = entries.at(-1)?.integrity ?? REVIEW_AUDIT_GENESIS;
    const unsigned: Omit<ReviewAuditEntry, 'integrity'> = {
      ...input,
      id: id || auditId(now, sequence),
      reason: input.reason.trim(),
      at: now,
      sequence,
      previousHash,
      before: { ...input.before },
      after: { ...input.after },
    };
    const entry = freezeEntry({ ...unsigned, integrity: reviewAuditDigest(unsigned) });
    set({ entries: freezeEntries([...entries, entry]) });
    return entry;
  },
}), {
  name: REVIEW_AUDIT_STORAGE_KEY,
  version: REVIEW_AUDIT_STORAGE_VERSION,
  storage: zustandPersistJson,
  partialize: (state) => ({ entries: state.entries }),
  migrate: (persisted) => ({
    entries: Array.isArray((persisted as { entries?: unknown } | undefined)?.entries)
      ? (persisted as { entries: ReviewAuditEntry[] }).entries
      : [],
  }),
  merge: (persisted, current) => ({
    ...current,
    entries: freezeEntries(Array.isArray((persisted as { entries?: unknown } | undefined)?.entries)
      ? (persisted as { entries: ReviewAuditEntry[] }).entries
      : []),
  }),
}));
