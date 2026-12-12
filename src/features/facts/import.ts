import type { EvidenceGraph } from '../evidenceGraph/types';
import { claimSources } from '../evidenceGraph/graph';
import type { CaseFact, FactDate, FactEventType } from './types';

const unknown = (reason: string): FactDate => ({ kind: 'unknown', reason });

function exactDate(value: string): FactDate | undefined {
  const match = value.match(/(20\d{2})年(\d{1,2})月(\d{1,2})日/) ?? value.match(/(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!match) return undefined;
  return { kind: 'exact', value: `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}` };
}

function timestamp(value: number | undefined): FactDate {
  return value && value > 0 ? { kind: 'exact', value: new Date(value).toISOString() } : unknown('来源未提供时间');
}

function eventType(text: string): FactEventType {
  if (/质量异议|质量问题|质量不合格|质量瑕疵/.test(text)) return 'quality-objection';
  if (/付款|支付|货款|价款/.test(text)) return 'payment';
  if (/交付|交货|验收/.test(text)) return 'delivery';
  if (/催告|催促|催款|通知履行/.test(text)) return 'demand';
  return 'other';
}

export function importEvidenceFacts(graph: EvidenceGraph, workspaceId: string, existing: readonly CaseFact[] = []): CaseFact[] {
  const previous = new Map(existing.map((fact) => [fact.id, fact]));
  const imported = graph.claims.flatMap((claim): CaseFact[] => {
    const backlinks = claimSources(graph, claim.id);
    if (!backlinks.length) return [];
    const id = `imported:${workspaceId}:${claim.id}`;
    const old = previous.get(id);
    if (old?.status === 'confirmed') return [old];
    const captured = Math.min(...backlinks.map(({ source }) => source.capturedAt ?? Number.POSITIVE_INFINITY));
    return [{
      id,
      workspaceId,
      eventType: eventType(claim.text),
      ...(claim.topic ? { eventKey: claim.topic } : {}),
      text: claim.text,
      occurredAt: exactDate(claim.text) ?? unknown('声明没有明确发生日期'),
      sourceCreatedAt: unknown('来源创建时间未由证据提供'),
      capturedAt: timestamp(Number.isFinite(captured) ? captured : undefined),
      recordedAt: timestamp(claim.createdAt || (Number.isFinite(captured) ? captured : undefined)),
      sources: backlinks.map(({ source, edge }) => ({
        ref: source.ref,
        ...(source.id ? { sourceId: source.id } : {}),
        ...(edge.bundleId ? { bundleId: edge.bundleId } : {}),
        ...(edge.anchor.url ? { url: edge.anchor.url } : {}),
        ...(edge.anchor.path ? { path: edge.anchor.path } : {}),
        ...(edge.anchor.excerpt ? { excerpt: edge.anchor.excerpt } : {}),
        ...(edge.anchor.line ? { locator: `L${edge.anchor.line}` } : {}),
      })),
      status: 'unconfirmed',
      revision: (old?.revision ?? 0) + 1,
    }];
  });
  const importedIds = new Set(imported.map((fact) => fact.id));
  return [...imported, ...existing.filter((fact) => !importedIds.has(fact.id))].slice(0, 500);
}
