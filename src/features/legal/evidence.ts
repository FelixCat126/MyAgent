export interface LegalFactSource {
  path: string;
  ref?: string;
  excerpt: string;
}

export interface LegalFact {
  id: string;
  date?: string;
  dateText?: string;
  actors: string[];
  text: string;
  source: LegalFactSource;
  verified: boolean;
  order: number;
}

export interface LegalReviewIssue {
  id: string;
  factId: string;
  kind: 'missing-date' | 'missing-actor' | 'missing-source' | 'unverified';
  message: string;
}

export interface DocumentDiffLine {
  kind: 'equal' | 'add' | 'delete';
  text: string;
  oldLine?: number;
  newLine?: number;
}

export interface DocumentDiffResult {
  lines: DocumentDiffLine[];
  added: number;
  deleted: number;
  truncated: boolean;
}

const DATE_RE = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日?|(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/;
const ROLE_RE = /原告|被告|甲方|乙方|买方|卖方|当事人|客户|供应商|律师|法官|证人|员工|法定代表|代理人|项目负责人|经办人/g;
const ORG_RE = /[\u4e00-\u9fa5A-Za-z0-9（）()]{2,30}(?:公司|集团|事务所|医院|学校|银行|法院|环保局|电力公司)/g;

function isoDate(match: RegExpMatchArray): { iso: string; text: string } {
  const year = match[1] ?? match[4];
  const month = match[2] ?? match[5];
  const day = match[3] ?? match[6];
  return { iso: `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`, text: match[0] };
}

function actorsOf(text: string): string[] {
  const actors = new Set<string>();
  for (const match of text.matchAll(ROLE_RE)) actors.add(match[0]);
  for (const match of text.matchAll(ORG_RE)) actors.add(match[0]);
  return [...actors].slice(0, 8);
}

function factSegments(text: string): string[] {
  return text.split(/\r?\n/).flatMap((line) => line.split(/(?<=[。！？；!?;])\s*/))
    .map((part) => part.trim())
    .filter((part) => part.length > 1 && !/^#{1,6}\s/.test(part));
}

/** 本地确定性事实抽取：只整理文本和来源，不作法律判断或真实性背书。 */
export function extractLegalFacts(text: string, source: { path: string; ref?: string }): LegalFact[] {
  let currentDate: { iso: string; text: string } | undefined;
  return factSegments(text).flatMap((segment, order) => {
    const match = segment.match(DATE_RE);
    if (match) currentDate = isoDate(match);
    if (!segment.trim()) return [];
    return [{
      id: `fact-${order + 1}`,
      date: currentDate?.iso,
      dateText: currentDate?.text,
      actors: actorsOf(segment),
      text: segment,
      source: { path: source.path, ref: source.ref, excerpt: segment },
      verified: false,
      order,
    }];
  });
}

export function buildLegalReviewIssues(facts: readonly LegalFact[]): LegalReviewIssue[] {
  const issues: LegalReviewIssue[] = [];
  for (const fact of facts) {
    if (!fact.date) issues.push({ id: `${fact.id}-date`, factId: fact.id, kind: 'missing-date', message: '缺少明确日期，请核对是否需要补充或标注“日期待定”。' });
    if (!fact.actors.length) issues.push({ id: `${fact.id}-actor`, factId: fact.id, kind: 'missing-actor', message: '未识别到主体，请人工补充。' });
    if (!fact.source.path.trim() || !fact.source.excerpt.trim()) issues.push({ id: `${fact.id}-source`, factId: fact.id, kind: 'missing-source', message: '缺少来源路径或原文片段。' });
    if (!fact.verified) issues.push({ id: `${fact.id}-verified`, factId: fact.id, kind: 'unverified', message: '尚未人工复核原文。' });
  }
  return issues;
}

export function sortLegalFacts(facts: readonly LegalFact[]): LegalFact[] {
  return [...facts].sort((a, b) => {
    if (a.date && b.date && a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.date && !b.date) return -1;
    if (!a.date && b.date) return 1;
    return a.order - b.order;
  });
}

export function diffLegalDocuments(oldText: string, newText: string, maxLines = 400): DocumentDiffResult {
  const oldLines = oldText.split(/\r?\n/);
  const newLines = newText.split(/\r?\n/);
  const truncated = oldLines.length > maxLines || newLines.length > maxLines;
  const a = oldLines.slice(0, maxLines);
  const b = newLines.slice(0, maxLines);
  const table = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const lines: DocumentDiffLine[] = [];
  let i = 0; let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      lines.push({ kind: 'equal', text: a[i], oldLine: i + 1, newLine: j + 1 });
      i += 1; j += 1;
    } else if (j < b.length && (i === a.length || table[i][j + 1] >= table[i + 1][j])) {
      lines.push({ kind: 'add', text: b[j], newLine: j + 1 });
      j += 1;
    } else {
      lines.push({ kind: 'delete', text: a[i], oldLine: i + 1 });
      i += 1;
    }
  }
  return { lines, added: lines.filter((line) => line.kind === 'add').length, deleted: lines.filter((line) => line.kind === 'delete').length, truncated };
}

export function legalFactsToMarkdown(facts: readonly LegalFact[], issues: readonly LegalReviewIssue[], diff?: DocumentDiffResult): string {
  const lines = ['# 事实与来源工作底稿', '', '> 本文件由本地规则整理，仅用于事实核查，不构成法律意见或真实性结论。', '', '## 事实时间线', ''];
  for (const fact of sortLegalFacts(facts)) {
    lines.push(`### ${fact.dateText ?? '日期待定'}`, '', `- 主体：${fact.actors.join('、') || '待补充'}`, `- 事实：${fact.text}`, `- 来源：\`${fact.source.path || '待补充'}\`${fact.source.ref ? ` [${fact.source.ref}]` : ''}`, `- 原文：${fact.source.excerpt}`, `- 复核状态：${fact.verified ? '已人工复核' : '待复核'}`, '');
  }
  lines.push('## 待核查清单', '');
  if (!issues.length) lines.push('- 无');
  for (const issue of issues) lines.push(`- [ ] ${issue.message}（${issue.factId}）`);
  if (diff) {
    lines.push('', '## 文档版本差异', '', `- 新增 ${diff.added} 行，删除 ${diff.deleted} 行${diff.truncated ? '（仅比较前 400 行）' : ''}`, '', '```diff');
    for (const line of diff.lines) lines.push(`${line.kind === 'add' ? '+' : line.kind === 'delete' ? '-' : ' '}${line.text}`);
    lines.push('```');
  }
  return lines.join('\n');
}
