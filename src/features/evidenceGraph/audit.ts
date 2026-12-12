import { formatSourceAnchor, isUsableSourceAnchor } from './anchors';
import { claimSources } from './graph';
import type { EvidenceGraph } from './types';

function md(value: unknown): string {
  return String(value ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ').trim();
}

function code(value: unknown): string {
  return `\`${String(value ?? '').replace(/`/g, "'")}\``;
}

/** A deterministic review report; it audits backlinks, not the truth of a claim. */
export function evidenceAuditToMarkdown(graph: EvidenceGraph): string {
  const lines = [
    '# Evidence graph audit',
    '',
    `- Matter: ${graph.matterId ? code(graph.matterId) : 'All matters (including unscoped evidence)'}`,
    `- Bundles: ${graph.summary.bundles}`,
    `- Sources (deduplicated): ${graph.summary.sources}`,
    `- Claims: ${graph.summary.claims} (${graph.summary.validClaims} with valid backlinks, ${graph.summary.invalidClaims} without)`,
    `- Claim-source edges: ${graph.summary.edges}`,
    `- Coverage gaps: ${graph.summary.coverageGaps}`,
    `- Conflicts: ${graph.summary.conflicts}`,
    `- Invalid citations: ${graph.summary.invalidCitations}`,
    '',
    '> A valid backlink means that a captured source and usable location exist. It does not establish that the source is truthful or that it semantically proves the claim.',
    '',
    '## Claims and source backlinks',
    '',
  ];
  if (!graph.claims.length) lines.push('No claims in this scope.', '');
  const sources = new Map(graph.sources.map((source) => [source.id, source]));
  for (const claim of graph.claims) {
    lines.push(`### [${claim.citationStatus}] ${md(claim.text) || claim.id}`, '');
    lines.push(`- Claim id: ${code(claim.id)}`);
    lines.push(`- Bundle: ${code(claim.bundleId)}; kind: ${claim.kind}${claim.version ? `; version: ${md(claim.version)}` : ''}`);
    if (claim.occurredAt !== undefined) lines.push(`- Occurred at: ${new Date(claim.occurredAt).toISOString()}`);
    const backlinks = claimSources(graph, claim.id);
    if (!backlinks.length) lines.push('- **No valid source backlink; this claim is not verified.**');
    for (const { edge, source } of backlinks) {
      lines.push(`- ${edge.relation} → [${md(source.refs.join(', '))}] ${md(source.title)}: ${code(formatSourceAnchor(edge.anchor))}`);
    }
    lines.push('');
  }

  lines.push('## Coverage gaps', '');
  if (!graph.coverage.length) lines.push('No recorded coverage gaps.', '');
  for (const gap of graph.coverage) {
    lines.push(`- **${gap.status}** ${md(gap.subject)} — ${md(gap.reason)} (bundle ${code(gap.bundleId)})`);
  }

  lines.push('', '## Conflicts and version changes', '');
  if (!graph.conflicts.length) lines.push('No recorded conflicts.', '');
  for (const conflict of graph.conflicts) {
    lines.push(`- **${conflict.kind}** ${md(conflict.description)}`);
    lines.push(`  - Claims: ${conflict.claimIds.map(code).join(', ') || 'none surviving validation'}`);
    lines.push(`  - Sources: ${conflict.sourceIds.map((id) => {
      const source = sources.get(id);
      return source ? `${code(formatSourceAnchor(source.anchor))}` : code(id);
    }).join(', ') || 'none surviving validation'}`);
  }

  lines.push('', '## Invalid and rejected citations', '');
  if (!graph.invalidCitations.length) lines.push('No invalid citations in this scope.', '');
  for (const citation of graph.invalidCitations) {
    lines.push(`- **${citation.reason}** ${citation.reference ? code(citation.reference) : '(missing ref)'} — ${md(citation.detail)}`);
    if (citation.claimText) lines.push(`  - Claim: ${md(citation.claimText)}`);
  }

  lines.push('', '## Source inventory', '');
  if (!graph.sources.length) lines.push('No sources in this scope.', '');
  for (const source of graph.sources) {
    lines.push(`### [${md(source.refs.join(', '))}] ${md(source.title)}`, '');
    lines.push(`- Origin: ${source.origin}; anchor: ${isUsableSourceAnchor(source.anchor) ? 'usable' : 'unusable'}`);
    lines.push(`- Location: ${code(formatSourceAnchor(source.anchor))}`);
    lines.push(`- Bundles: ${source.bundleIds.map(code).join(', ')}`);
    if (source.capturedAt !== undefined) lines.push(`- Captured at: ${new Date(source.capturedAt).toISOString()}`);
    if (source.contentHash) lines.push(`- Content hash: ${code(source.contentHash)}`);
    if (source.version) lines.push(`- Version: ${md(source.version)}`);
    lines.push('');
  }
  return lines.join('\n');
}

export const buildEvidenceAuditMarkdown = evidenceAuditToMarkdown;
export const exportEvidenceAuditMarkdown = evidenceAuditToMarkdown;
