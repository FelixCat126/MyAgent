// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { legalIntakeDemoDocuments } from '../legalIntake/fixtures';
import { synthesizeMatter } from '../legalIntake/matterSynthesis';
import { buildCaseAnalysis, LEGAL_PRO_DEMO_EVIDENCE, LEGAL_PRO_DEMO_ISSUES } from '../legalPro/analysis';
import { buildCaseResearchProfile } from '../legalCaseLaw/caseProfile';
import { CASE_RANKING_FIXTURES } from '../legalCaseLaw/testFixtures';
import { searchCaseLaw } from '../legalCaseLaw/ranker';
import { buildHearingPlan, buildHearingSpeech } from './plan';
import { hearingSourceAppendix, hearingSpeechToMarkdown, hearingStrategyToMarkdown } from './markdown';
import { validateHearingPackage } from './validate';
import type { HearingPlan } from './types';

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function demoMatter() {
  return synthesizeMatter(legalIntakeDemoDocuments(), '设备采购质量争议');
}

function proMatter() {
  const matter = demoMatter();
  matter.issues = clone(LEGAL_PRO_DEMO_ISSUES);
  matter.evidence = clone(LEGAL_PRO_DEMO_EVIDENCE);
  return matter;
}

function demoPlan() {
  const matter = demoMatter();
  return buildHearingPlan(matter, buildCaseAnalysis(matter.issues, matter.evidence));
}

function proPlan() {
  const matter = proMatter();
  return buildHearingPlan(matter, buildCaseAnalysis(matter.issues, matter.evidence));
}

function codes(plan: HearingPlan, speeches?: Parameters<typeof validateHearingPackage>[1]) {
  return validateHearingPackage(plan, speeches).map((issue) => issue.code);
}

describe('deterministic neutral hearing plan and two-sided speeches', () => {
  it('derives claimant and respondent speeches from the same plan without swapping roles or omitting the opponent', () => {
    const plan = proPlan();
    const claimant = buildHearingSpeech(plan, 'claimant');
    const respondent = buildHearingSpeech(plan, 'respondent');
    expect(plan.parties.claimant).toMatchObject({ side: 'claimant', litigationRole: '原告', contractRole: '买方', name: '远山制造有限公司' });
    expect(plan.parties.respondent).toMatchObject({ side: 'respondent', litigationRole: '被告', contractRole: '卖方', name: '华辰设备有限公司' });
    expect(plan.issues[0].strongestPositions.claimant).toContain('买方主张设备不符合合同技术标准');
    expect(plan.issues[0].strongestPositions.respondent).toContain('卖方主张设备经过验收');
    expect(claimant.issues[0].position).toBe(plan.issues[0].strongestPositions.claimant);
    expect(claimant.issues[0].opposingPosition).toBe(plan.issues[0].strongestPositions.respondent);
    expect(respondent.issues[0].position).toBe(plan.issues[0].strongestPositions.respondent);
    expect(respondent.issues[0].opposingPosition).toBe(plan.issues[0].strongestPositions.claimant);
    expect(respondent.issues[0].opposingPosition).toContain('买方主张');
    expect(respondent.issues[0].burdens.some((burden) => burden.side === 'respondent')).toBe(true);
    expect(hearingSpeechToMarkdown(respondent)).toContain('原告方完整观点及本方应对前提');
    for (const output of [hearingStrategyToMarkdown(plan), hearingSpeechToMarkdown(claimant), hearingSpeechToMarkdown(respondent)]) {
      expect(output).not.toMatch(/辩护人|辩护律师|刑事辩护词/);
    }
    expect(validateHearingPackage(plan, [claimant, respondent]).filter((issue) => issue.severity === 'error')).toEqual([]);
  });

  it('is deterministic and keeps every required issue component, burden branch and side-specific alternative', () => {
    const plan = proPlan();
    expect(buildHearingPlan(proMatter(), buildCaseAnalysis(LEGAL_PRO_DEMO_ISSUES, LEGAL_PRO_DEMO_EVIDENCE))).toEqual(plan);
    for (const issue of plan.issues) {
      expect(issue.strongestPositions.claimant).toBeTruthy();
      expect(issue.strongestPositions.respondent).toBeTruthy();
      expect(issue.burdens.length).toBeGreaterThan(0);
      expect(issue.evidenceOrder.length).toBeGreaterThan(0);
      expect(issue.crossExamination.length).toBe(issue.evidenceOrder.length);
      expect(issue.rebuttalResponses.length).toBeGreaterThan(0);
      expect(issue.judgeQuestions.length).toBeGreaterThan(0);
      expect(issue.supplementalMaterials.length).toBeGreaterThan(0);
      expect(issue.alternativePositions.map((position) => position.side)).toEqual(['claimant', 'respondent']);
      expect(issue.burdens.every((burden) => burden.holder && burden.requirement)).toBe(true);
    }
    expect(buildHearingSpeech(plan, 'claimant')).toEqual(buildHearingSpeech(plan, 'claimant'));
    expect(buildHearingSpeech(plan, 'claimant').issues[0].alternativePositions.every((position) => position.side === 'claimant')).toBe(true);
    expect(buildHearingSpeech(plan, 'respondent').issues[0].alternativePositions.every((position) => position.side === 'respondent')).toBe(true);
    expect(hearingStrategyToMarkdown(plan)).toContain('证明责任与要件');
    expect(hearingStrategyToMarkdown(plan)).toContain('备位意见');
  });

  it('retains unknowns and produces only review placeholders for empty materials', () => {
    const matter = synthesizeMatter([], '空材料案件');
    const plan = buildHearingPlan(matter, buildCaseAnalysis(matter.issues, matter.evidence));
    const markdown = hearingStrategyToMarkdown(plan);
    expect(plan.facts).toEqual([]);
    expect(plan.evidence).toEqual([]);
    expect(plan.issues).toHaveLength(1);
    expect(plan.issues[0].question).toContain('现有材料未显示');
    expect(plan.issues[0].evidenceOrder).toEqual([]);
    expect(plan.issues[0].supplementalMaterials.length).toBeGreaterThan(0);
    expect(markdown).toContain('待核实');
    expect(validateHearingPackage(plan, [buildHearingSpeech(plan, 'claimant'), buildHearingSpeech(plan, 'respondent')]).filter((issue) => issue.severity === 'error')).toEqual([]);
    expect(codes(plan)).toContain('placeholder-review');
  });
});

describe('source boundaries, OCR and rebuttal handling', () => {
  it('keeps OCR and copy materials hedged and turns counter evidence into explicit two-sided responses', () => {
    const demo = demoPlan();
    const invoice = demo.issues[0].evidenceOrder.find((step) => step.evidenceId.includes('invoice'));
    expect(invoice?.kind).toBe('copy');
    expect(invoice?.status).toBe('alleged');
    expect(invoice?.reviewNotes.join('\n')).toContain('OCR');
    expect(demo.facts.filter((fact) => fact.id.includes('invoice')).every((fact) => fact.text.includes('待核实'))).toBe(true);
    expect(hearingStrategyToMarkdown(demo)).not.toContain('法院已查明');

    const pro = proPlan();
    const rebuttal = pro.issues[0].rebuttalResponses.find((response) => response.evidenceIds.includes('evidence-call'));
    expect(rebuttal?.claimantResponse).toContain('原告方');
    expect(rebuttal?.respondentResponse).toContain('被告方');
    expect(pro.issues[0].crossExamination.find((point) => point.evidenceId === 'evidence-acceptance')?.authenticity).toContain('待核实');
    expect(codes(pro)).not.toContain('unverified-fact-asserted');
  });

  it('puts unofficial and pending authorities only in the pending appendix', () => {
    const matter = demoMatter();
    matter.authorities.push(
      {
        id: 'blog-law', law: '网络评论虚构条例', article: '第一条', quotedText: '该条文仅来自非官方网页评论，不能作为定稿依据。', sourceUri: 'https://example.com/comment', effectiveDate: '待核实', kind: 'statute', status: 'unofficial',
      },
      {
        id: 'false-verified-law', law: '误标核验虚构规定', article: '第二条', quotedText: '即使状态被误标为已核验，非官方链接也不能进入正文。', sourceUri: 'https://example.com/not-official', effectiveDate: '待核实', kind: 'statute', status: 'official-verified',
      },
    );
    const plan = buildHearingPlan(matter, buildCaseAnalysis(matter.issues, matter.evidence));
    const strategy = hearingStrategyToMarkdown(plan);
    const [main, appendix] = strategy.split('# 来源附录（内部复核）');
    expect(main).not.toContain('网络评论虚构条例');
    expect(main).not.toContain('误标核验虚构规定');
    expect(main).not.toContain('中华人民共和国民法典第五百七十七条');
    expect(appendix).toContain('网络评论虚构条例');
    expect(appendix).toContain('误标核验虚构规定');
    expect(appendix).toContain('official-pending');
    expect(appendix).toContain('unofficial');
    expect(appendix).toContain('待核验、非官方或失效法条');
    expect(codes(plan)).toContain('unofficial-authority');
    expect(codes(plan)).toContain('unverified-authority');
    expect(codes(plan)).not.toContain('authority-outside-appendix');
  });

  it('renders evidence locations and excludes case law from evidence and excluded cases from included references', () => {
    const matter = demoMatter();
    const analysis = buildCaseAnalysis(matter.issues, matter.evidence);
    const caseLaw = searchCaseLaw(buildCaseResearchProfile(matter), CASE_RANKING_FIXTURES, 'hearing-test-library', 1, matter);
    const plan = buildHearingPlan(matter, analysis, caseLaw);
    const appendix = hearingSourceAppendix(plan);
    expect(plan.caseLaw.length).toBeGreaterThan(0);
    expect(plan.excludedCaseLaw.length).toBeGreaterThan(0);
    expect(plan.caseLaw.some((match) => plan.excludedCaseLaw.some((excluded) => excluded.case.id === match.case.id))).toBe(false);
    expect(plan.sources.filter((source) => source.kind === 'case-law' || source.kind === 'excluded-case-law').every((source) => source.evidenceIds.length === 0)).toBe(true);
    expect(plan.issues.flatMap((issue) => issue.evidenceOrder).some((step) => step.evidenceId.startsWith('case-law-'))).toBe(false);
    expect(appendix).toContain('/fixtures/维修发票.png');
    expect(appendix).toContain('定位：原始材料');
    expect(appendix).toContain('原文：');
    expect(appendix).toContain('https://www.court.gov.cn/test/case');
    expect(appendix).toContain('差异及未知事实');
    expect(appendix).toContain('排除原因及差异点');
    expect(appendix).toContain('非本案证据');
  });
});

describe('amount scenarios and package validation', () => {
  it('keeps best, expected and conservative loss scenarios as calculations rather than awarded amounts', () => {
    const plan = demoPlan();
    const claimant = buildHearingSpeech(plan, 'claimant');
    const respondent = buildHearingSpeech(plan, 'respondent');
    expect(plan.amounts.scenarios.map((scenario) => scenario.id)).toEqual(['best', 'expected', 'conservative']);
    expect(plan.amounts.expectedTotal).toBe('5000.00');
    expect(plan.amounts.scenarios.every((scenario) => scenario.caution.includes('不代表法院支持金额'))).toBe(true);
    expect(claimant.amountStatement).toContain('测算');
    expect(respondent.amountStatement).toContain('不认可将测算总额直接视为应付金额');
    expect(hearingSpeechToMarkdown(claimant)).toContain('金额情景意见');
    expect(codes(plan, [claimant, respondent])).not.toContain('amount-mismatch');
  });

  it('detects arithmetic mismatch, unsupported amount wording and stale evidence IDs', () => {
    const plan = demoPlan();
    plan.amounts.scenarios[0].total = '9999.00';
    plan.amounts.scenarios[0].caution = '法院应当全额支持。';
    plan.issues[0].burdens[0].evidenceIds.push('evidence-deleted');
    plan.issues[0].burdens[0].missingEvidenceIds.push('evidence-never-filed');
    const validation = validateHearingPackage(plan);
    expect(validation.some((issue) => issue.code === 'amount-mismatch')).toBe(true);
    expect(validation.some((issue) => issue.code === 'unsupported-amount' && issue.severity === 'error')).toBe(true);
    expect(validation.some((issue) => issue.code === 'invalid-evidence-id' && issue.sourceId === 'evidence-deleted')).toBe(true);
    expect(validation.some((issue) => issue.code === 'invalid-evidence-id' && issue.sourceId === 'evidence-never-filed')).toBe(true);
  });

  it('detects unsourced or overconfident facts and unresolved contradictions while allowing review placeholders', () => {
    const plan = demoPlan();
    plan.facts.push({ id: 'fact-unsourced', text: '被告已经确认全部赔偿责任。', status: 'alleged', sourceRefs: [], evidenceIds: [] });
    plan.contradictions.push({ id: 'contradiction-open', kind: 'amount', severity: 'error', message: '两份金额材料尚未核对一致', sourceRefs: [], status: 'unresolved' });
    const validation = validateHearingPackage(plan);
    expect(validation.some((issue) => issue.code === 'unsourced-fact' && issue.sourceId === 'fact-unsourced')).toBe(true);
    expect(validation.some((issue) => issue.code === 'unverified-fact-asserted' && issue.sourceId === 'fact-unsourced')).toBe(true);
    expect(validation.some((issue) => issue.code === 'unresolved-contradiction' && issue.sourceId === 'contradiction-open')).toBe(true);
    expect(validation.filter((issue) => issue.code === 'placeholder-review').every((issue) => issue.severity === 'review')).toBe(true);
  });

  it('detects role swaps, speech position swaps, criminal terminology and pending law moved into the main text', () => {
    const plan = demoPlan();
    const speech = buildHearingSpeech(plan, 'claimant');
    speech.party = plan.parties.respondent;
    speech.issues[0].position = plan.issues[0].strongestPositions.respondent;
    speech.opening = '辩护人据此提出刑事辩护词。';
    plan.issues[0].strongestPositions.claimant += '\n中华人民共和国民法典第五百七十七条';
    const validation = validateHearingPackage(plan, speech);
    expect(validation.some((issue) => issue.code === 'party-role-conflict')).toBe(true);
    expect(validation.some((issue) => issue.code === 'speech-position-mismatch')).toBe(true);
    expect(validation.some((issue) => issue.code === 'criminal-role-in-civil-package')).toBe(true);
    expect(validation.some((issue) => issue.code === 'authority-outside-appendix')).toBe(true);
  });
});
