export interface ReferenceClaimInput {
  claimLabel: string;
  claimedPmid?: string;
  claimedYear?: string;
  claimedTitleKeywords?: string[];
}

export interface VerifiedReferenceRecord {
  id: string; // e.g. "PMID:12345678"
  title: string;
  year?: string;
  abstractOrSummary?: string;
}

export interface ReferenceAuditInput {
  claims: ReferenceClaimInput[];
  verifiedRecords: VerifiedReferenceRecord[];
}

export interface ReferenceAuditItem {
  claimLabel: string;
  claimedPmid: string | null;
  status: 'verified' | 'year-mismatch' | 'title-mismatch' | 'unverified-missing-id';
  matchedId: string | null;
  detail: string;
}

export interface ReferenceAuditResult {
  totalClaims: number;
  verifiedCount: number;
  issueCount: number;
  items: ReferenceAuditItem[];
  summaryMarkdown: string;
}

function normId(raw?: string): string {
  return String(raw ?? '').replace(/^PMID:\s*/i, '').trim();
}

/**
 * Deterministic citation fact-checker cross-referencing claimed PMIDs/years/titles
 * against real PubMed/Europe PMC records fetched via authoritative_research_search.
 */
export function auditReferencesAgainstMetadata(input: ReferenceAuditInput): ReferenceAuditResult {
  const byId = new Map<string, VerifiedReferenceRecord>();
  for (const rec of input.verifiedRecords ?? []) {
    byId.set(normId(rec.id), rec);
  }

  const items: ReferenceAuditItem[] = (input.claims ?? []).map((claim) => {
    const pmid = normId(claim.claimedPmid);
    if (!pmid || !byId.has(pmid)) {
      return {
        claimLabel: claim.claimLabel,
        claimedPmid: pmid || null,
        status: 'unverified-missing-id',
        matchedId: null,
        detail: pmid ? `在已抓取权威库中未核实到 PMID:${pmid}，警惕错引或幻觉文献编号。` : '缺少可核验的 PMID，无法确认出处真实性。',
      };
    }
    const rec = byId.get(pmid)!;
    if (claim.claimedYear && rec.year && String(claim.claimedYear).trim() !== String(rec.year).trim()) {
      return {
        claimLabel: claim.claimLabel,
        claimedPmid: pmid,
        status: 'year-mismatch',
        matchedId: rec.id,
        detail: `年份不一致：引用宣称 ${claim.claimedYear}，权威记录为 ${rec.year}。`,
      };
    }
    if (claim.claimedTitleKeywords?.length) {
      const hay = `${rec.title} ${rec.abstractOrSummary ?? ''}`.toLowerCase();
      const missing = claim.claimedTitleKeywords.filter((kw) => kw.trim() && !hay.includes(kw.trim().toLowerCase()));
      if (missing.length > claim.claimedTitleKeywords.length / 2) {
        return {
          claimLabel: claim.claimLabel,
          claimedPmid: pmid,
          status: 'title-mismatch',
          matchedId: rec.id,
          detail: `主题关键词偏离（未在权威标题/摘要命中：${missing.join(', ')}）。`,
        };
      }
    }
    return {
      claimLabel: claim.claimLabel,
      claimedPmid: pmid,
      status: 'verified',
      matchedId: rec.id,
      detail: `已匹配权威记录《${rec.title}》${rec.year ? ` (${rec.year})` : ''}`,
    };
  });

  const verifiedCount = items.filter((i) => i.status === 'verified').length;
  const issueCount = items.length - verifiedCount;
  const summaryMarkdown = [
    `### 参考文献逐条核真报告（已核实 ${verifiedCount}/${items.length} 条，异常 ${issueCount} 条）`,
    '',
    '| 引用主张 | 宣称 PMID | 核查状态 | 核查详情 |',
    '|----------|-----------|----------|----------|',
    ...items.map((i) => `| ${i.claimLabel} | ${i.claimedPmid ?? '-'} | ${i.status} | ${i.detail} |`),
  ].join('\n');

  return { totalClaims: items.length, verifiedCount, issueCount, items, summaryMarkdown };
}
