import {
  MAX_CONFLICTS_PER_BUNDLE,
  MAX_COVERAGE_PER_BUNDLE,
  MAX_EDGES_PER_BUNDLE,
  MAX_INVALID_CITATIONS_PER_BUNDLE,
  MAX_SOURCES_PER_BUNDLE,
  MAX_WARNINGS_PER_BUNDLE,
  MAX_CLAIMS_PER_BUNDLE,
  cleanText,
  evidenceId,
  isUsableSourceAnchor,
  normalizeSourceAnchor,
  optionalMatterId,
  sourceDedupeKey,
} from './anchors';
import type {
  ClaimSourceEdge,
  CoverageGap,
  EvidenceBundle,
  EvidenceBundleKind,
  EvidenceClaim,
  EvidenceClaimKind,
  EvidenceConflict,
  EvidenceOrigin,
  EvidenceRelation,
  EvidenceSource,
  InvalidCitation,
  InvalidCitationReason,
  SourceAnchor,
} from './types';

interface SourceRecord {
  source?: EvidenceSource;
  usable: boolean;
}

interface AddSourceInput {
  ref: string;
  origin: EvidenceOrigin;
  title: string;
  anchor: SourceAnchor | null;
  capturedAt?: number;
  contentHash?: string;
  version?: string;
}

interface AddClaimInput {
  id?: string;
  localId: string;
  kind: EvidenceClaimKind;
  text: string;
  topic?: string;
  createdAt?: number;
  occurredAt?: number;
  version?: string;
}

/** Mutable only during normalization; finish() returns JSON-safe immutable-by-convention data. */
export class BundleBuilder {
  readonly sources: EvidenceSource[] = [];
  readonly claims: EvidenceClaim[] = [];
  readonly edges: ClaimSourceEdge[] = [];
  readonly coverage: CoverageGap[] = [];
  readonly conflicts: EvidenceConflict[] = [];
  readonly invalidCitations: InvalidCitation[] = [];
  readonly warnings: string[] = [];
  private readonly refs = new Map<string, SourceRecord>();
  private readonly claimIds = new Set<string>();
  private readonly edgeIds = new Set<string>();
  private readonly invalidKeys = new Set<string>();
  private readonly coverageIds = new Set<string>();
  private readonly conflictIds = new Set<string>();

  constructor(readonly id: string, readonly kind: EvidenceBundleKind, readonly title: string, readonly createdAt: number, readonly matterId?: string) {}

  addWarning(value: unknown): void {
    const warning = cleanText(value, 2000);
    if (warning && this.warnings.length < MAX_WARNINGS_PER_BUNDLE && !this.warnings.includes(warning)) this.warnings.push(warning);
  }

  addSource(input: AddSourceInput): EvidenceSource | undefined {
    const ref = cleanText(input.ref, 200);
    const refKey = ref.toUpperCase();
    if (!ref || this.refs.has(refKey)) return this.refs.get(refKey)?.source;
    if (!input.anchor || this.sources.length >= MAX_SOURCES_PER_BUNDLE) {
      this.refs.set(refKey, { usable: false });
      return undefined;
    }
    const anchor = normalizeSourceAnchor(input.anchor);
    if (!anchor) {
      this.refs.set(refKey, { usable: false });
      return undefined;
    }
    const dedupeKey = sourceDedupeKey(input.origin, anchor, input.contentHash, input.version);
    const source: EvidenceSource = {
      id: evidenceId('source', dedupeKey),
      dedupeKey,
      bundleIds: [this.id],
      ...(optionalMatterId(this.matterId) ? { matterId: this.matterId } : {}),
      origin: input.origin,
      ref,
      refs: [ref],
      title: cleanText(input.title, 1000) || ref,
      anchor,
      ...(input.capturedAt !== undefined && Number.isFinite(input.capturedAt) ? { capturedAt: input.capturedAt } : {}),
      ...(cleanText(input.contentHash, 300) ? { contentHash: cleanText(input.contentHash, 300) } : {}),
      ...(cleanText(input.version, 300) ? { version: cleanText(input.version, 300) } : {}),
    };
    const record = { source, usable: isUsableSourceAnchor(anchor) };
    this.refs.set(refKey, record);
    const existing = this.sources.find((item) => item.id === source.id);
    if (existing) {
      existing.bundleIds = [...new Set([...existing.bundleIds, this.id])];
      existing.refs = [...new Set([...existing.refs, ref])];
    } else {
      this.sources.push(source);
    }
    return source;
  }

  addClaim(input: AddClaimInput): EvidenceClaim {
    const id = cleanText(input.id, 1000) || evidenceId('claim', this.id, input.localId);
    const claim: EvidenceClaim = {
      id,
      bundleId: this.id,
      ...(this.matterId ? { matterId: this.matterId } : {}),
      kind: input.kind,
      text: cleanText(input.text),
      ...(cleanText(input.topic, 2000) ? { topic: cleanText(input.topic, 2000) } : {}),
      ...(input.createdAt !== undefined && Number.isFinite(input.createdAt) ? { createdAt: input.createdAt } : {}),
      ...(input.occurredAt !== undefined && Number.isFinite(input.occurredAt) ? { occurredAt: input.occurredAt } : {}),
      ...(cleanText(input.version, 300) ? { version: cleanText(input.version, 300) } : {}),
      citationStatus: 'missing',
    };
    if (claim.text && this.claims.length < MAX_CLAIMS_PER_BUNDLE && !this.claimIds.has(id)) {
      this.claims.push(claim);
      this.claimIds.add(id);
    }
    return claim;
  }

  link(claim: EvidenceClaim, reference: string, relation: EvidenceRelation, anchor?: SourceAnchor | null): ClaimSourceEdge | undefined {
    const ref = cleanText(reference, 200);
    if (!this.claimIds.has(claim.id)) return undefined;
    if (!ref) {
      this.addInvalid(claim, '', 'missing-ref', 'The claim has no source reference.');
      return undefined;
    }
    const record = this.refs.get(ref.toUpperCase());
    if (!record?.source) {
      this.addInvalid(claim, ref, 'unknown-ref', 'The reference is absent from the captured source inventory.');
      return undefined;
    }
    const normalizedAnchor = normalizeSourceAnchor(anchor ?? record.source.anchor);
    if (!isUsableSourceAnchor(normalizedAnchor)) {
      this.addInvalid(claim, ref, 'invalid-anchor', 'The citation location is missing or invalid.');
      return undefined;
    }
    if (!record.usable) {
      record.source.anchor = normalizedAnchor;
      record.usable = true;
    }
    const id = evidenceId('edge', claim.id, record.source.id, relation, JSON.stringify(normalizedAnchor));
    if (this.edgeIds.has(id) || this.edges.length >= MAX_EDGES_PER_BUNDLE) return this.edges.find((edge) => edge.id === id);
    const edge: ClaimSourceEdge = {
      id,
      claimId: claim.id,
      sourceId: record.source.id,
      bundleId: this.id,
      ...(this.matterId ? { matterId: this.matterId } : {}),
      relation,
      anchor: normalizedAnchor,
    };
    this.edgeIds.add(id);
    this.edges.push(edge);
    claim.citationStatus = 'valid';
    return edge;
  }

  addInvalid(claim: EvidenceClaim | undefined, reference: string, reason: InvalidCitationReason, detail: string): void {
    const claimText = claim?.text || '';
    const key = `${claim?.id ?? ''}|${reference}|${reason}`;
    if (this.invalidKeys.has(key) || this.invalidCitations.length >= MAX_INVALID_CITATIONS_PER_BUNDLE) return;
    this.invalidKeys.add(key);
    if (claim && this.claimIds.has(claim.id)) claim.citationStatus = claim.citationStatus === 'valid' ? 'valid' : reason === 'missing-ref' ? 'missing' : 'invalid';
    this.invalidCitations.push({
      id: evidenceId('invalid', this.id, key),
      bundleId: this.id,
      ...(this.matterId ? { matterId: this.matterId } : {}),
      ...(claim && this.claimIds.has(claim.id) ? { claimId: claim.id } : {}),
      claimText,
      reference: cleanText(reference, 300),
      reason,
      detail: cleanText(detail, 2000),
    });
  }

  addCoverage(input: Omit<CoverageGap, 'id' | 'bundleId' | 'matterId' | 'claimIds'> & { claimIds?: string[] }): CoverageGap | undefined {
    const subject = cleanText(input.subject, 2000);
    const reason = cleanText(input.reason, 2000);
    if (!subject || this.coverage.length >= MAX_COVERAGE_PER_BUNDLE) return undefined;
    const claimIds = (input.claimIds ?? []).filter((id) => this.claimIds.has(id));
    const id = evidenceId('coverage', this.id, input.status, subject, reason);
    if (this.coverageIds.has(id)) return this.coverage.find((gap) => gap.id === id);
    const gap: CoverageGap = {
      id,
      bundleId: this.id,
      ...(this.matterId ? { matterId: this.matterId } : {}),
      status: input.status,
      subject,
      reason: reason || 'Coverage requires review.',
      claimIds,
    };
    this.coverageIds.add(id);
    this.coverage.push(gap);
    return gap;
  }

  addConflict(input: Omit<EvidenceConflict, 'id' | 'bundleId' | 'matterId'>): EvidenceConflict | undefined {
    if (this.conflicts.length >= MAX_CONFLICTS_PER_BUNDLE) return undefined;
    const claimIds = [...new Set(input.claimIds)].filter((id) => this.claimIds.has(id));
    const sourceIds = [...new Set(input.sourceIds)].filter((id) => this.sources.some((source) => source.id === id));
    const id = evidenceId('conflict', this.id, input.kind, input.description, claimIds.join(','), sourceIds.join(','));
    if (this.conflictIds.has(id)) return this.conflicts.find((conflict) => conflict.id === id);
    const conflict: EvidenceConflict = {
      id,
      bundleId: this.id,
      ...(this.matterId ? { matterId: this.matterId } : {}),
      kind: input.kind,
      description: cleanText(input.description, 3000),
      claimIds,
      sourceIds,
    };
    this.conflictIds.add(id);
    this.conflicts.push(conflict);
    return conflict;
  }

  finish(): EvidenceBundle {
    const linkedClaimIds = new Set(this.edges.map((edge) => edge.claimId));
    for (const claim of this.claims) {
      if (!linkedClaimIds.has(claim.id) && claim.citationStatus === 'valid') claim.citationStatus = 'invalid';
      if (!linkedClaimIds.has(claim.id) && !this.invalidCitations.some((item) => item.claimId === claim.id)) {
        this.addInvalid(claim, '', 'missing-ref', 'No valid source edge remains after verification.');
      }
      if (!linkedClaimIds.has(claim.id)) {
        this.addCoverage({ status: 'missing', subject: claim.topic || claim.text, reason: 'Claim has no usable source backlink.', claimIds: [claim.id] });
      }
    }
    for (const claim of this.claims) {
      const relations = new Set(this.edges.filter((edge) => edge.claimId === claim.id).map((edge) => edge.relation));
      if (relations.has('support') && relations.has('contradict')) {
        const edges = this.edges.filter((edge) => edge.claimId === claim.id);
        this.addConflict({ kind: 'contradiction', description: claim.text, claimIds: [claim.id], sourceIds: edges.map((edge) => edge.sourceId) });
      }
    }
    return {
      id: this.id,
      kind: this.kind,
      ...(this.matterId ? { matterId: this.matterId } : {}),
      title: cleanText(this.title, 2000) || this.id,
      createdAt: Number.isFinite(this.createdAt) ? this.createdAt : 0,
      sources: this.sources,
      claims: this.claims,
      edges: this.edges,
      coverage: this.coverage,
      conflicts: this.conflicts,
      invalidCitations: this.invalidCitations,
      warnings: this.warnings,
    };
  }
}
