import type { WebResearchFinding, WebResearchReport, WebResearchSource } from './types';

export function normalizeResearchUrl(raw: string, base?: string): string {
  const url = new URL(raw.trim(), base);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('仅支持不带凭证的 HTTP/HTTPS 页面');
  url.hash = '';
  for (const key of [...url.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$)/i.test(key)) url.searchParams.delete(key);
  return url.href;
}

export function buildResearchQueries(goal: string): string[] {
  const normalized = goal.trim().replace(/\s+/g, ' ');
  if (!normalized) return [];
  const parts = normalized.split(/[；;]\s*/).map((part) => part.trim()).filter((part) => part.length >= 4);
  return [...new Set([normalized, ...parts])].slice(0, 3);
}

function researchTerms(goal: string): string[] {
  const terms = goal.toLowerCase().match(/[a-z0-9][a-z0-9._-]{2,}|[\u3400-\u9fff]{2,}/g) ?? [];
  const expanded = terms.flatMap((term) => {
    if (!/^[\u3400-\u9fff]+$/.test(term) || term.length <= 4) return [term];
    const grams: string[] = [];
    for (let index = 0; index < term.length - 1 && grams.length < 12; index += 1) grams.push(term.slice(index, index + 2));
    return [term, ...grams];
  });
  return [...new Set(expanded)].filter((term) => !['the', 'and', 'for', 'with', '什么', '如何', '以及', '进行', '研究'].includes(term));
}

export function scoreResearchLink(text: string, url: string, goal: string): number {
  const value = `${text} ${url}`.toLowerCase();
  if (/javascript:|mailto:|login|signin|privacy|cookie|careers/i.test(value)) return -1;
  return researchTerms(goal).reduce((score, term) => score + (value.includes(term) ? (term.length > 2 ? 2 : 1) : 0), 0);
}

export function selectFollowUpLinks(source: WebResearchSource, goal: string, visited: ReadonlySet<string>, limit: number): Array<{ text: string; url: string }> {
  const seen = new Set<string>();
  return source.links.flatMap((link) => {
    try {
      const url = normalizeResearchUrl(link.url, source.url);
      if (visited.has(url) || seen.has(url)) return [];
      const score = scoreResearchLink(link.text, url, goal);
      if (score <= 0) return [];
      seen.add(url);
      return [{ text: link.text.trim() || url, url, score }];
    } catch { return []; }
  }).sort((left, right) => right.score - left.score).slice(0, limit).map(({ text, url }) => ({ text, url }));
}

function parseModelJson(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  const source = fenced || trimmed.slice(trimmed.indexOf('{'), trimmed.lastIndexOf('}') + 1);
  if (!source.startsWith('{')) throw new Error('模型未返回研究 JSON');
  return JSON.parse(source);
}

export function normalizeResearchSynthesis(raw: string, sources: readonly WebResearchSource[]): { summary: string; findings: WebResearchFinding[] } {
  const parsed = parseModelJson(raw) as { summary?: unknown; findings?: unknown };
  const allowed = new Set(sources.map((source) => source.ref));
  const findings = (Array.isArray(parsed.findings) ? parsed.findings : []).flatMap((item): WebResearchFinding[] => {
    if (!item || typeof item !== 'object') return [];
    const value = item as Record<string, unknown>;
    if (typeof value.text !== 'string' || !value.text.trim()) return [];
    const refs = (Array.isArray(value.sourceRefs) ? value.sourceRefs : [value.sourceRef])
      .map((ref) => String(ref).replace(/[[\]\s]/g, '').toUpperCase())
      .filter((ref) => allowed.has(ref));
    return refs.length ? [{ text: value.text.trim(), sourceRefs: [...new Set(refs)] }] : [];
  }).slice(0, 30);
  const summary = typeof parsed.summary === 'string' ? parsed.summary.trim() : '';
  if (!summary || !findings.length) throw new Error('模型研究结论缺少有效来源引用');
  return { summary, findings };
}

function sourceSentences(source: WebResearchSource, goal: string): string[] {
  return source.text.split(/(?<=[。！？!?])\s*|\n+/).map((sentence) => sentence.trim()).filter((sentence) => sentence.length >= 20 && sentence.length <= 500)
    .map((sentence) => ({ sentence, score: scoreResearchLink(sentence, '', goal) }))
    .sort((left, right) => right.score - left.score).slice(0, 2).map((item) => item.sentence);
}

export function buildEvidenceOnlySynthesis(goal: string, sources: readonly WebResearchSource[]): { summary: string; findings: WebResearchFinding[] } {
  const findings = sources.flatMap((source) => sourceSentences(source, goal).map((text) => ({ text, sourceRefs: [source.ref] }))).slice(0, 20);
  return {
    summary: `已采集 ${sources.length} 个网页的 URL、DOM 与截图证据。以下为按研究目标筛选的原文摘录，未进行模型推断；请结合来源复核。`,
    findings,
  };
}

export function researchReportToMarkdown(report: WebResearchReport): string {
  const lines = ['# 深度网页研究报告', '', `> 研究目标：${report.goal}`, `> 生成时间：${new Date(report.createdAt).toLocaleString()}`, `> 综合方式：${report.synthesis === 'model' ? `模型综合（${report.modelName || '未命名'}）` : '原文证据摘录'}`, ''];
  if (report.incomplete) lines.push('> **本报告存在访问、截断或综合警告，不能视为完整覆盖。**', '');
  lines.push('## 摘要', '', report.summary, '', '## 结论与引用', '');
  for (const finding of report.findings) lines.push(`- ${finding.text} ${finding.sourceRefs.map((ref) => `[${ref}]`).join(' ')}`);
  lines.push('', '## 来源证据', '');
  for (const source of report.sources) {
    lines.push(`### [${source.ref}] ${source.title || source.url}`, '', `- 最终 URL：${source.url}`, `- 请求 URL：${source.requestedUrl}`, `- 抓取时间：${new Date(source.capturedAt).toLocaleString()}`, `- 内容 SHA-256：${source.contentHash}`, `- DOM 快照：\`${source.domPath}\``, `- 页面截图：\`${source.screenshotPath}\``, `- 正文快照：\`${source.textPath}\``, '', `> ${source.excerpt}`, '');
  }
  if (report.warnings.length) lines.push('## 警告与未覆盖范围', '', ...report.warnings.map((warning) => `- ${warning}`), '');
  lines.push('## 执行轨迹', '');
  for (const step of report.steps) lines.push(`- ${new Date(step.at).toLocaleTimeString()} · ${step.title} · ${step.status}${step.detail ? ` · ${step.detail}` : ''}`);
  return lines.join('\n');
}
