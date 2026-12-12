import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import { createReportBlock, createReportDraft, normalizeReportBlock, normalizeReportDraft } from './model';
import type {
  ReportBlock,
  ReportBlockKind,
  ReportBlockPatch,
  ReportDocumentStyle,
  ReportDraft,
  ReportEvidenceCitation,
  ReportTemplateId,
} from './types';

export const REPORT_STUDIO_STORAGE_KEY = 'report-studio-storage' as const;
export const REPORT_STUDIO_STORAGE_VERSION = 1;

interface PersistedReportStudioState {
  draft: ReportDraft;
}

export interface ReportStudioState extends PersistedReportStudioState {
  setTitle: (title: string) => void;
  applyTemplate: (templateId: ReportTemplateId) => void;
  updateStyle: (patch: Partial<ReportDocumentStyle>) => void;
  addBlock: (kind: ReportBlockKind, at?: number) => ReportBlock;
  updateBlock: (blockId: string, patch: ReportBlockPatch) => ReportBlock | undefined;
  moveBlock: (blockId: string, toIndex: number) => boolean;
  removeBlock: (blockId: string) => boolean;
  insertCitation: (blockId: string, citation: ReportEvidenceCitation) => boolean;
  removeCitation: (blockId: string, citationId: string) => boolean;
  resetDraft: (templateId?: ReportTemplateId) => ReportDraft;
}

function persistedDraft(value: unknown): unknown {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  return raw.draft ?? value;
}

function normalizedPersistedState(value: unknown): PersistedReportStudioState {
  return { draft: normalizeReportDraft(persistedDraft(value)) };
}

export const useReportStudioStore = create<ReportStudioState>()(persist((set, get) => ({
  draft: createReportDraft(),

  setTitle: (title) => set((state) => ({
    draft: { ...state.draft, title: title.slice(0, 5_000), updatedAt: Date.now() },
  })),

  applyTemplate: (templateId) => {
    const current = get().draft;
    const next = createReportDraft(templateId, { id: current.id, now: Date.now() });
    set({ draft: { ...next, createdAt: current.createdAt } });
  },

  updateStyle: (patch) => set((state) => ({
    draft: {
      ...state.draft,
      style: {
        bodyFont: patch.bodyFont === undefined ? state.draft.style.bodyFont : patch.bodyFont.slice(0, 300),
        headingFont: patch.headingFont === undefined ? state.draft.style.headingFont : patch.headingFont.slice(0, 300),
        header: patch.header === undefined ? state.draft.style.header : patch.header.slice(0, 5_000),
        footer: patch.footer === undefined ? state.draft.style.footer : patch.footer.slice(0, 5_000),
      },
      updatedAt: Date.now(),
    },
  })),

  addBlock: (kind, at) => {
    const block = createReportBlock(kind);
    set((state) => {
      const index = at === undefined || !Number.isFinite(at)
        ? state.draft.blocks.length
        : Math.max(0, Math.min(state.draft.blocks.length, Math.floor(at)));
      const blocks = [...state.draft.blocks];
      blocks.splice(index, 0, block);
      return { draft: { ...state.draft, blocks, updatedAt: Date.now() } };
    });
    return block;
  },

  updateBlock: (blockId, patch) => {
    const current = get().draft.blocks.find((block) => block.id === blockId);
    if (!current) return undefined;
    const updated = normalizeReportBlock({
      ...current,
      ...patch,
      id: current.id,
      kind: current.kind,
      citations: current.citations,
    });
    if (!updated) return undefined;
    set((state) => ({
      draft: {
        ...state.draft,
        blocks: state.draft.blocks.map((block) => block.id === blockId ? updated : block),
        updatedAt: Date.now(),
      },
    }));
    return updated;
  },

  moveBlock: (blockId, toIndex) => {
    const blocks = get().draft.blocks;
    const fromIndex = blocks.findIndex((block) => block.id === blockId);
    if (fromIndex < 0 || !Number.isFinite(toIndex)) return false;
    const target = Math.max(0, Math.min(blocks.length - 1, Math.floor(toIndex)));
    if (target === fromIndex) return true;
    const next = [...blocks];
    const [moving] = next.splice(fromIndex, 1);
    if (!moving) return false;
    next.splice(target, 0, moving);
    set((state) => ({ draft: { ...state.draft, blocks: next, updatedAt: Date.now() } }));
    return true;
  },

  removeBlock: (blockId) => {
    if (!get().draft.blocks.some((block) => block.id === blockId)) return false;
    set((state) => ({
      draft: {
        ...state.draft,
        blocks: state.draft.blocks.filter((block) => block.id !== blockId),
        updatedAt: Date.now(),
      },
    }));
    return true;
  },

  insertCitation: (blockId, citation) => {
    const current = get().draft.blocks.find((block) => block.id === blockId);
    if (!current) return false;
    const validated = normalizeReportBlock({ ...current, citations: [citation] })?.citations[0];
    if (!validated) return false;
    set((state) => ({
      draft: {
        ...state.draft,
        blocks: state.draft.blocks.map((block) => block.id === blockId ? {
          ...block,
          citations: [...block.citations.filter((item) => item.claimId !== validated.claimId), validated],
        } : block),
        updatedAt: Date.now(),
      },
    }));
    return true;
  },

  removeCitation: (blockId, citationId) => {
    const current = get().draft.blocks.find((block) => block.id === blockId);
    if (!current?.citations.some((citation) => citation.id === citationId)) return false;
    set((state) => ({
      draft: {
        ...state.draft,
        blocks: state.draft.blocks.map((block) => block.id === blockId ? {
          ...block,
          citations: block.citations.filter((citation) => citation.id !== citationId),
        } : block),
        updatedAt: Date.now(),
      },
    }));
    return true;
  },

  resetDraft: (templateId = get().draft.templateId) => {
    const draft = createReportDraft(templateId);
    set({ draft });
    return draft;
  },
}), {
  name: REPORT_STUDIO_STORAGE_KEY,
  version: REPORT_STUDIO_STORAGE_VERSION,
  storage: zustandPersistJson,
  partialize: (state): PersistedReportStudioState => ({ draft: state.draft }),
  migrate: (persisted) => normalizedPersistedState(persisted),
  merge: (persisted, current) => ({ ...current, ...normalizedPersistedState(persisted) }),
}));
