import type { KnowledgeSource } from '../../types/knowledge';

export interface InvestigationFact {
  text: string;
  sourceRef: string;
  support: 'support' | 'contradict' | 'context';
  excerpt: string;
}

export interface InvestigationQuestion {
  id: string;
  question: string;
  query: string;
  status: 'answered' | 'partial' | 'uncovered';
  facts: InvestigationFact[];
}

export interface InvestigationReport {
  goal: string;
  createdAt: number;
  questions: InvestigationQuestion[];
  sources: KnowledgeSource[];
  uncovered: string[];
  conflicts: InvestigationFact[];
}

const TOPIC_TERMS = ['质量', '设备', '交付', '合同', '违约', '付款', '价格', '日期', '争议', '录音', '维修', '验收', '发票', '违约'];

export function buildInvestigationQueries(goal: string): string[] {
  const normalized = goal.trim().replace(/\s+/g, ' ');
  if (!normalized) return [];
  const queries = [normalized];
  const topics = TOPIC_TERMS.filter((term) => normalized.includes(term)).slice(0, 2);
  for (const topic of topics) queries.push(`${topic} 事实 日期 原文`);
  const dates = normalized.match(/(?:\d{4}[-年]\d{1,2}(?:[-月]\d{1,2}日?)?)/g) ?? [];
  if (dates.length && queries.length < 3) queries.push(`${dates[0]} 前后 事实 经过`);
  if (queries.length < 3) queries.push('双方 陈述 差异 时间 事实');
  return [...new Set(queries)].slice(0, 3);
}

function parseJson(content: string): unknown {
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1];
  const trimmed = content.trim();
  const source = fenced ?? trimmed.slice(trimmed.indexOf('{'), trimmed.lastIndexOf('}') + 1);
  return JSON.parse(source);
}

export function normalizeInvestigationReport(goal: string, raw: unknown, sources: KnowledgeSource[]): InvestigationReport {
  const allowed = new Map(sources.map((source) => [source.ref, source]));
  const parsed = parseJson(String(raw ?? '')) as {
    questions?: Array<Record<string, unknown>>;
    uncovered?: unknown;
  };
  const questions: InvestigationQuestion[] = [];
  for (const [index, item] of (parsed.questions ?? []).entries()) {
    if (!item || typeof item.question !== 'string') continue;
    const facts: InvestigationFact[] = [];
    for (const rawFact of Array.isArray(item.facts) ? item.facts : []) {
      if (!rawFact || typeof rawFact !== 'object') continue;
      const value = rawFact as Record<string, unknown>;
      const ref = String(value.sourceRef ?? '');
      const source = allowed.get(ref);
      if (!source || typeof value.text !== 'string') continue;
      facts.push({
        text: value.text,
        sourceRef: ref,
        support: value.support === 'contradict' ? 'contradict' : value.support === 'context' ? 'context' : 'support',
        excerpt: typeof value.excerpt === 'string' ? value.excerpt : source.text,
      });
    }
    questions.push({
      id: typeof item.id === 'string' ? item.id : `q-${index + 1}`,
      question: item.question,
      query: typeof item.query === 'string' ? item.query : item.question,
      status: facts.length ? (item.status === 'partial' ? 'partial' : 'answered') : 'uncovered',
      facts,
    });
  }
  if (!questions.length) {
    return buildFallbackInvestigationReport(goal, sources);
  }
  const uncovered = questions.filter((question) => question.status === 'uncovered').map((question) => question.question);
  return {
    goal,
    createdAt: Date.now(),
    questions,
    sources,
    uncovered,
    conflicts: questions.flatMap((question) => question.facts.filter((fact) => fact.support === 'contradict')),
  };
}

export function buildFallbackInvestigationReport(goal: string, sources: KnowledgeSource[]): InvestigationReport {
  const facts = sources.flatMap((source) => source.text.split(/(?<=[。！？；!?;])\s*/).filter((line) => line.trim().length > 3).slice(0, 4).map((line): InvestigationFact => ({
    text: line.trim(),
    sourceRef: source.ref,
    support: 'context',
    excerpt: source.text,
  })));
  return {
    goal,
    createdAt: Date.now(),
    questions: facts.length ? [{ id: 'q-1', question: goal, query: goal, status: 'partial', facts }] : [{ id: 'q-1', question: goal, query: goal, status: 'uncovered', facts: [] }],
    sources,
    uncovered: facts.length ? [] : [goal],
    conflicts: [],
  };
}

export function investigationToMarkdown(report: InvestigationReport): string {
  const lines = ['# 证据调查报告', '', `> 调查目标：${report.goal}`, '> 本报告仅整理事实与来源，不构成法律意见。', ''];
  for (const question of report.questions) {
    lines.push(`## ${question.question}`, '', `状态：${question.status}`, '');
    for (const fact of question.facts) {
      lines.push(`- ${fact.text} [${fact.sourceRef}]（${fact.support}）`, `  - 原文：${fact.excerpt}`);
    }
    if (!question.facts.length) lines.push('- 未找到可核实的原文依据');
    lines.push('');
  }
  if (report.conflicts.length) {
    lines.push('## 冲突与差异', '');
    for (const fact of report.conflicts) lines.push(`- ${fact.text} [${fact.sourceRef}]`);
  }
  if (report.uncovered.length) {
    lines.push('## 未覆盖问题', '');
    for (const item of report.uncovered) lines.push(`- ${item}`);
  }
  lines.push('', '## 来源', '');
  for (const source of report.sources) lines.push(`- [${source.ref}] \`${source.path}\``);
  return lines.join('\n');
}
