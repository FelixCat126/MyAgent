import { evidenceId, isUsableSourceAnchor, optionalMatterId } from './anchors';
import type { ClaimSourceEdge, EvidenceBundle, EvidenceConflict, EvidenceGraph, EvidenceSource } from './types';

function mergeSource(current: EvidenceSource, incoming: EvidenceSource): EvidenceSource {
  const matters = [current.matterId, incoming.matterId].filter((value): value is string => Boolean(value));
  return {
    ...current,
    anchor: !isUsableSourceAnchor(current.anchor) && isUsableSourceAnchor(incoming.anchor) ? incoming.anchor : current.anchor,
    bundleIds: [...new Set([...current.bundleIds, ...incoming.bundleIds])],
    refs: [...new Set([...current.refs, ...incoming.refs, incoming.ref])],
    capturedAt: current.capturedAt === undefined ? incoming.capturedAt : incoming.capturedAt === undefined ? current.capturedAt : Math.min(current.capturedAt, incoming.capturedAt),
    matterId: matters.length === 1 ? matters[0] : undefined,
  };
}

/**
 * Build the serializable claim-source graph for one matter, or all matters when
 * matterId is omitted. Sources are deduplicated by canonical URL/path + content
 * hash/version and every edge is checked against the surviving node inventory.
 */
export function buildEvidenceGraph(input: readonly EvidenceBundle[], matterId?: string): EvidenceGraph {
  const scopedMatterId = optionalMatterId(matterId);
  const uniqueBundles = [...new Map(input.map((bundle) => [bundle.id, bundle])).values()]
    .filter((bundle) => !scopedMatterId || bundle.matterId === scopedMatterId);
  const sourcesByKey = new Map<string, EvidenceSource>();
  const claims: EvidenceGraph['claims'] = [];
  const edges: ClaimSourceEdge[] = [];
  const coverage: EvidenceGraph['coverage'] = [];
  const conflicts: EvidenceConflict[] = [];
  const invalidCitations: EvidenceGraph['invalidCitations'] = [];

  for (const bundle of uniqueBundles) {
    for (const source of bundle.sources) {
      const existing = sourcesByKey.get(source.dedupeKey);
      sourcesByKey.set(source.dedupeKey, existing ? mergeSource(existing, source) : { ...source, bundleIds: [...source.bundleIds], refs: [...source.refs] });
    }
    claims.push(...bundle.claims.map((claim) => ({ ...claim, citationStatus: 'missing' as const })));
    edges.push(...bundle.edges.map((edge) => ({ ...edge })));
    coverage.push(...bundle.coverage.map((gap) => ({ ...gap, claimIds: [...gap.claimIds] })));
    conflicts.push(...bundle.conflicts.map((conflict) => ({ ...conflict, claimIds: [...conflict.claimIds], sourceIds: [...conflict.sourceIds] })));
    invalidCitations.push(...bundle.invalidCitations.map((citation) => ({ ...citation })));
  }

  const sources = [...sourcesByKey.values()];
  const sourceIds = new Set(sources.map((source) => source.id));
  const claimsById = new Map(claims.map((claim) => [claim.id, claim]));
  const validEdges = edges.filter((edge) => claimsById.has(edge.claimId) && sourceIds.has(edge.sourceId));
  const validClaimIds = new Set(validEdges.map((edge) => edge.claimId));
  for (const claim of claims) claim.citationStatus = validClaimIds.has(claim.id) ? 'valid' : claim.citationStatus === 'missing' ? 'missing' : 'invalid';

  const conflictMap = new Map<string, EvidenceConflict>();
  for (const conflict of conflicts) {
    const claimIds = conflict.claimIds.filter((id) => claimsById.has(id));
    const sourceIdsForConflict = conflict.sourceIds.filter((id) => sourceIds.has(id));
    conflictMap.set(conflict.id, { ...conflict, claimIds, sourceIds: sourceIdsForConflict });
  }
  for (const claim of claims) {
    const claimEdges = validEdges.filter((edge) => edge.claimId === claim.id);
    const relations = new Set(claimEdges.map((edge) => edge.relation));
    if (!relations.has('support') || !relations.has('contradict')) continue;
    const id = evidenceId('conflict', 'graph', claim.id);
    if (!conflictMap.has(id)) conflictMap.set(id, {
      id,
      bundleId: claim.bundleId,
      ...(claim.matterId ? { matterId: claim.matterId } : {}),
      kind: 'contradiction',
      description: claim.text,
      claimIds: [claim.id],
      sourceIds: [...new Set(claimEdges.map((edge) => edge.sourceId))],
    });
  }

  const validConflicts = [...conflictMap.values()];
  const validClaims = claims.filter((claim) => claim.citationStatus === 'valid').length;
  return {
    ...(scopedMatterId ? { matterId: scopedMatterId } : {}),
    bundleIds: uniqueBundles.map((bundle) => bundle.id),
    sources,
    claims,
    edges: validEdges,
    coverage: coverage.filter((gap) => !scopedMatterId || gap.matterId === scopedMatterId),
    conflicts: validConflicts,
    invalidCitations: invalidCitations.filter((citation) => !scopedMatterId || citation.matterId === scopedMatterId),
    summary: {
      bundles: uniqueBundles.length,
      sources: sources.length,
      claims: claims.length,
      validClaims,
      invalidClaims: claims.length - validClaims,
      edges: validEdges.length,
      coverageGaps: coverage.length,
      conflicts: validConflicts.length,
      invalidCitations: invalidCitations.length,
    },
  };
}

export const buildClaimSourceGraph = buildEvidenceGraph;
export const buildActiveMatterEvidenceGraph = buildEvidenceGraph;

export function claimSources(graph: EvidenceGraph, claimId: string): Array<{ edge: ClaimSourceEdge; source: EvidenceSource }> {
  const sources = new Map(graph.sources.map((source) => [source.id, source]));
  return graph.edges.filter((edge) => edge.claimId === claimId).flatMap((edge) => {
    const source = sources.get(edge.sourceId);
    return source ? [{ edge, source }] : [];
  });
}

export function sourceClaims(graph: EvidenceGraph, sourceId: string): Array<{ edge: ClaimSourceEdge; claim: EvidenceGraph['claims'][number] }> {
  const claims = new Map(graph.claims.map((claim) => [claim.id, claim]));
  return graph.edges.filter((edge) => edge.sourceId === sourceId).flatMap((edge) => {
    const claim = claims.get(edge.claimId);
    return claim ? [{ edge, claim }] : [];
  });
}
