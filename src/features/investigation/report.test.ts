import { describe, expect, it } from 'vitest';
import type { KnowledgeSource } from '../../types/knowledge';
import { buildFallbackInvestigationReport, buildInvestigationQueries, investigationToMarkdown, normalizeInvestigationReport } from './report';

const sources: KnowledgeSource[] = [
  { ref: 'K1', id: 'a', path: '录音/a.txt', text: '2026年4月5日，原告提出设备异常。' },
  { ref: 'K2', id: 'b', path: '录音/b.txt', text: '2025年12月8日，被告回复会检查。' },
];

describe('investigation report', () => {
  it('builds bounded investigation queries', () => {
    expect(buildInvestigationQueries('设备质量异议最早日期')).toContain('质量 事实 日期 原文');
    expect(buildInvestigationQueries('')).toEqual([]);
  });

  it('rejects fabricated source refs and preserves only verifiable conflicts', () => {
    const raw = JSON.stringify({ questions: [{ id: 'q1', question: '最早异议', query: '质量', status: 'answered', facts: [
      { text: '4月5日首次异议', sourceRef: 'K1', support: 'support' },
      { text: '12月8日首次异议', sourceRef: 'K99', support: 'contradict' },
    ] }] });
    const report = normalizeInvestigationReport('最早异议', raw, sources);
    expect(report.questions[0].facts).toHaveLength(1);
    expect(report.uncovered).toEqual([]);
    expect(investigationToMarkdown(report)).toContain('K1');
    expect(investigationToMarkdown(report)).not.toContain('K99');
  });

  it('falls back to a local evidence matrix without a model', () => {
    const report = buildFallbackInvestigationReport('最早异议', sources);
    expect(report.questions[0].facts.length).toBeGreaterThan(0);
    expect(report.questions[0].status).toBe('partial');
  });
});
