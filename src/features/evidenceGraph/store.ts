import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { zustandPersistJson } from '../../utils/zustandFileStorage';
import { MAX_EVIDENCE_BUNDLES, optionalMatterId } from './anchors';
import { buildEvidenceGraph } from './graph';
import { normalizeEvidenceBundleInput } from './normalize';
import type { EvidenceBundle, EvidenceBundleInput, EvidenceGraph, EvidenceRegistrationOptions } from './types';

export const EVIDENCE_STORAGE_KEY = 'evidence-graph-storage';
export const EVIDENCE_STORAGE_VERSION = 2;

export interface EvidenceState {
  bundles: EvidenceBundle[];
  activeMatterId?: string;
  registerEvidenceBundle: (input: EvidenceBundleInput, options?: EvidenceRegistrationOptions) => EvidenceBundle;
  clearBundle: (bundleId: string) => void;
  setActiveMatter: (matterId?: string) => void;
}

interface PersistedEvidenceState {
  bundles: EvidenceBundle[];
  activeMatterId?: string;
}

function legacyBundle(raw: Record<string, unknown>): EvidenceBundleInput {
  const wrapped = raw.bundle && typeof raw.bundle === 'object' ? raw.bundle as Record<string, unknown> : raw;
  const graph = wrapped.graph && typeof wrapped.graph === 'object' ? wrapped.graph as Record<string, unknown> : wrapped;
  const sources = Array.isArray(graph.sources) ? graph.sources.map((value, index) => {
    const source = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    return {
      ...source,
      id: String(source.id ?? `legacy-source-${index}`),
      ref: String(source.ref ?? source.id ?? `S${index + 1}`),
      refs: Array.isArray(source.refs) ? source.refs : [String(source.ref ?? source.id ?? `S${index + 1}`)],
      bundleIds: [String(wrapped.id ?? raw.id ?? 'legacy-evidence')],
      origin: source.origin ?? (source.url ? 'web' : 'document'),
      title: String(source.title ?? source.path ?? source.url ?? source.ref ?? `Source ${index + 1}`),
      anchor: source.anchor ?? {
        path: source.path,
        url: source.url,
        page: source.page,
        line: source.line,
        sheet: source.sheet,
        cell: source.cell,
        start: source.start,
        end: source.end,
        screenshotPath: source.screenshotPath,
        domPath: source.domPath,
        textPath: source.textPath,
        excerpt: source.excerpt,
      },
    };
  }) : [];
  const claims = Array.isArray(graph.claims) ? graph.claims.map((value, index) => {
    const claim = value && typeof value === 'object' ? value as Record<string, unknown> : {};
    return { ...claim, id: String(claim.id ?? `legacy-claim-${index}`), kind: claim.kind ?? 'fact', text: String(claim.text ?? claim.claim ?? claim.content ?? ''), citationStatus: 'missing' };
  }) : [];
  let edges = Array.isArray(graph.edges) ? graph.edges : [];
  if (!edges.length) {
    edges = claims.flatMap((claim, claimIndex) => {
      const rawClaim = (graph.claims as unknown[])[claimIndex] as Record<string, unknown>;
      const refs = Array.isArray(rawClaim.sourceRefs) ? rawClaim.sourceRefs : Array.isArray(rawClaim.sourceIds) ? rawClaim.sourceIds : rawClaim.sourceRef !== undefined ? [rawClaim.sourceRef] : [];
      return refs.map((ref, edgeIndex) => {
        const source = sources.find((candidate, index) => candidate.id === String(ref) || candidate.ref === String(ref) || index === Number(ref));
        return {
          id: `legacy-edge-${claimIndex}-${edgeIndex}`,
          claimId: claim.id,
          sourceId: source?.id ?? String(ref),
          bundleId: String(wrapped.id ?? raw.id ?? 'legacy-evidence'),
          relation: rawClaim.relation ?? rawClaim.support ?? 'support',
          anchor: source?.anchor,
        };
      });
    });
  }
  return {
    ...wrapped,
    id: String(wrapped.id ?? raw.id ?? 'legacy-evidence'),
    kind: wrapped.kind ?? 'investigation',
    title: String(wrapped.title ?? wrapped.goal ?? 'Legacy evidence'),
    createdAt: typeof wrapped.createdAt === 'number' ? wrapped.createdAt : 0,
    matterId: wrapped.matterId ?? raw.matterId,
    sources,
    claims,
    edges,
    coverage: Array.isArray(graph.coverage) ? graph.coverage : Array.isArray(wrapped.uncovered) ? wrapped.uncovered.map((subject, index) => ({ id: `legacy-gap-${index}`, bundleId: String(wrapped.id ?? raw.id ?? 'legacy-evidence'), status: 'missing', subject: String(subject), reason: 'Migrated legacy uncovered item', claimIds: [] })) : [],
    conflicts: Array.isArray(graph.conflicts) ? graph.conflicts : [],
    invalidCitations: Array.isArray(graph.invalidCitations) ? graph.invalidCitations : [],
    warnings: Array.isArray(wrapped.warnings) ? wrapped.warnings : [],
  } as EvidenceBundle;
}

/** Accept v0/v1 flat graphs, report arrays and current bundles without trusting their edges. */
export function normalizePersistedEvidence(value: unknown): PersistedEvidenceState {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const candidates = Array.isArray(raw.bundles) ? raw.bundles : Array.isArray(raw.evidenceBundles) ? raw.evidenceBundles : Array.isArray(raw.reports) ? raw.reports : raw.sources || raw.claims ? [raw] : [];
  const bundles: EvidenceBundle[] = [];
  for (const candidate of candidates) {
    try {
      const object = candidate && typeof candidate === 'object' ? candidate as Record<string, unknown> : undefined;
      const isBundleShape = Boolean(object && !('report' in object) && ('claims' in object || 'edges' in object || 'graph' in object || 'bundle' in object));
      const input = object && isBundleShape ? legacyBundle(object) : candidate as EvidenceBundleInput;
      const bundle = normalizeEvidenceBundleInput(input);
      const existing = bundles.findIndex((item) => item.id === bundle.id);
      if (existing >= 0) bundles[existing] = bundle;
      else bundles.push(bundle);
      if (bundles.length >= MAX_EVIDENCE_BUNDLES) break;
    } catch {
      // A malformed legacy entry must not prevent other evidence from hydrating.
    }
  }
  return { bundles, activeMatterId: optionalMatterId(raw.activeMatterId ?? raw.matterId) };
}

export const useEvidenceStore = create<EvidenceState>()(persist((set, get) => ({
  bundles: [],
  activeMatterId: undefined,
  registerEvidenceBundle: (input, options = {}) => {
    let bundle = normalizeEvidenceBundleInput(input, options);
    const activeMatterId = get().activeMatterId;
    if (!bundle.matterId && activeMatterId && options.matterId === undefined) bundle = normalizeEvidenceBundleInput(input, { ...options, matterId: activeMatterId });
    set((state) => ({ bundles: [bundle, ...state.bundles.filter((item) => item.id !== bundle.id)].slice(0, MAX_EVIDENCE_BUNDLES) }));
    return bundle;
  },
  clearBundle: (bundleId) => set((state) => ({ bundles: state.bundles.filter((bundle) => bundle.id !== bundleId) })),
  setActiveMatter: (matterId) => set({ activeMatterId: optionalMatterId(matterId) }),
}), {
  name: EVIDENCE_STORAGE_KEY,
  version: EVIDENCE_STORAGE_VERSION,
  storage: zustandPersistJson,
  partialize: (state) => ({ bundles: state.bundles, activeMatterId: state.activeMatterId }),
  migrate: (persisted) => normalizePersistedEvidence(persisted),
  merge: (persisted, current) => ({ ...current, ...normalizePersistedEvidence(persisted) }),
}));

/** Imperative integration API for report-producing code outside React. */
export function registerEvidenceBundle(input: EvidenceBundleInput, options: EvidenceRegistrationOptions = {}): EvidenceBundle {
  return useEvidenceStore.getState().registerEvidenceBundle(input, options);
}

export function clearBundle(bundleId: string): void {
  useEvidenceStore.getState().clearBundle(bundleId);
}

export function selectEvidenceBundles(state: Pick<EvidenceState, 'bundles' | 'activeMatterId'>, matterId?: string): EvidenceBundle[] {
  const scope = optionalMatterId(matterId ?? state.activeMatterId);
  return scope ? state.bundles.filter((bundle) => bundle.matterId === scope) : [...state.bundles];
}

export function selectActiveEvidenceGraph(state: Pick<EvidenceState, 'bundles' | 'activeMatterId'>, matterId?: string): EvidenceGraph {
  const scope = optionalMatterId(matterId ?? state.activeMatterId);
  return buildEvidenceGraph(selectEvidenceBundles(state, scope), scope);
}
