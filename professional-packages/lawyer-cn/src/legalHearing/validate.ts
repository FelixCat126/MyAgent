import { addDecimal, compareDecimal, decimalToString, normalizedDecimal, ZERO_DECIMAL } from '../shared/decimal';
import { isOfficialAuthoritySource } from '../legalPro/research';
import type { HearingFact, HearingIssuePlan, HearingPlan, HearingSide, HearingSpeech, HearingSpeechIssue, HearingValidationIssue } from './types';

const CRIMINAL_ROLE_PATTERN = /辩护人|辩护律师|刑事辩护词/;
const COURT_FINDING_PATTERN = /法院已查明|法院已经查明|经审理查明/;

const normalizedAmount = normalizedDecimal;

function asSpeechList(speeches?: HearingSpeech | readonly HearingSpeech[]): HearingSpeech[] {
  if (!speeches) return [];
  return Array.isArray(speeches) ? [...speeches] : [speeches as HearingSpeech];
}

function expectedRole(side: HearingSide): '原告' | '被告' {
  return side === 'claimant' ? '原告' : '被告';
}

function expectedContractRole(side: HearingSide): '买方' | '卖方' {
  return side === 'claimant' ? '买方' : '卖方';
}

function factNeedsHedge(fact: HearingFact): boolean {
  if (fact.status === 'unknown') return !fact.text.includes('待核实');
  if (fact.status === 'reviewed-material') return !fact.text.includes('材料记载') || !fact.text.includes('法庭审查');
  return !fact.text.includes('待核实') || (!fact.text.includes('现有材料') && !fact.text.includes('分析线索'));
}

function issueEvidenceReferences(issue: HearingIssuePlan | HearingSpeechIssue): string[] {
  return [
    ...issue.evidenceOrder.map((step) => step.evidenceId),
    ...issue.crossExamination.map((point) => point.evidenceId),
    ...issue.burdens.flatMap((burden) => burden.evidenceIds),
    ...issue.rebuttalResponses.flatMap((response) => response.evidenceIds),
    ...issue.judgeQuestions.flatMap((qa) => qa.evidenceIds),
    ...issue.alternativePositions.flatMap((position) => position.evidenceIds),
  ];
}

function mainIssueText(issue: HearingIssuePlan | HearingSpeechIssue): string {
  return JSON.stringify({
    question: issue.question,
    ...('strongestPositions' in issue ? { positions: issue.strongestPositions } : { position: issue.position, opposingPosition: issue.opposingPosition }),
    burdens: issue.burdens.map((burden) => ({ rule: burden.rule, requirement: burden.requirement })),
    rebuttals: issue.rebuttalResponses.map((response) => ({ trigger: response.trigger, claimantResponse: response.claimantResponse, respondentResponse: response.respondentResponse })),
    judgeQuestions: issue.judgeQuestions.map((qa) => ({ question: qa.question, claimantAnswer: qa.claimantAnswer, respondentAnswer: qa.respondentAnswer, reviewNote: qa.reviewNote })),
    alternatives: issue.alternativePositions.map((position) => ({ trigger: position.trigger, position: position.position })),
  });
}

export function validateHearingPackage(plan: HearingPlan, speeches?: HearingSpeech | readonly HearingSpeech[]): HearingValidationIssue[] {
  const result: HearingValidationIssue[] = [];
  const seen = new Set<string>();
  const add = (issue: HearingValidationIssue) => {
    const key = `${issue.code}|${issue.severity}|${issue.issueId || ''}|${issue.side || ''}|${issue.sourceId || ''}|${issue.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(issue);
    }
  };
  const speechList = asSpeechList(speeches);
  const knownEvidence = new Set(plan.evidence.map((item) => item.id));
  const checkEvidenceIds = (ids: readonly string[], context: string, issueId?: string, side?: HearingSide) => {
    for (const id of new Set(ids)) if (!knownEvidence.has(id)) add({
      code: 'invalid-evidence-id',
      message: `${context}引用了本案证据清单中不存在的证据 ID：${id}`,
      severity: 'error',
      ...(issueId ? { issueId } : {}),
      ...(side ? { side } : {}),
      sourceId: id,
    });
  };

  for (const item of plan.evidence) {
    if (!item.source.path.trim() || !item.source.ref.trim() || !item.source.excerpt.trim()) add({
      code: 'unsourced-fact',
      message: `证据 ${item.id} 缺少可回溯的路径、定位或原文，不能支撑确定事实`,
      severity: 'error',
      sourceId: item.id,
    });
  }
  for (const fact of plan.facts) {
    if (fact.status !== 'unknown' && !fact.sourceRefs.length) add({ code: 'unsourced-fact', message: `事实 ${fact.id} 没有来源，不能写入开庭事实基础`, severity: 'error', sourceId: fact.id });
    if (factNeedsHedge(fact)) add({ code: 'unverified-fact-asserted', message: `事实 ${fact.id} 的材料或复核状态与表述不匹配，未核实内容必须保留待核实限定`, severity: 'error', sourceId: fact.id });
    if (COURT_FINDING_PATTERN.test(fact.text)) add({ code: 'court-finding-asserted', message: `事实 ${fact.id} 将材料内容写成法庭事实认定`, severity: 'error', sourceId: fact.id });
    checkEvidenceIds(fact.evidenceIds, `事实 ${fact.id}`, undefined, undefined);
  }

  for (const issue of plan.issues) {
    checkEvidenceIds(issueEvidenceReferences(issue), `争点 ${issue.id}`, issue.id);
    checkEvidenceIds(issue.burdens.flatMap((burden) => burden.missingEvidenceIds), `争点 ${issue.id} 的待补证据`, issue.id);
    const issueText = mainIssueText(issue);
    if (COURT_FINDING_PATTERN.test(issueText)) add({ code: 'court-finding-asserted', message: `争点 ${issue.id} 含有未经支持的法庭事实认定表述`, severity: 'error', issueId: issue.id });
  }

  for (const contradiction of plan.contradictions) if (contradiction.status === 'unresolved') add({
    code: 'unresolved-contradiction',
    message: `未决矛盾：${contradiction.message}`,
    severity: contradiction.severity === 'error' ? 'error' : 'review',
    sourceId: contradiction.id,
  });

  const mainPackageText = JSON.stringify({
    issues: plan.issues.map((issue) => mainIssueText(issue)),
    speeches: speechList.map((speech) => ({ opening: speech.opening, issues: speech.issues.map((issue) => mainIssueText(issue)), amountStatement: speech.amountStatement, closing: speech.closing })),
  });
  for (const authority of plan.authorities) {
    const label = `${authority.law}${authority.article}`;
    const officialSource = isOfficialAuthoritySource(authority.sourceUri);
    if (!authority.sourceUri.trim()) add({ code: 'unverified-authority', message: `${label} 缺少来源 URI，不能作为已核验依据`, severity: 'error', sourceId: authority.id });
    if (authority.status === 'invalid' || authority.repealed) add({ code: 'invalid-authority', message: `${label} 无效、已失效或已标记废止，不得作为现行依据`, severity: 'error', sourceId: authority.id });
    else if (authority.status === 'unofficial' || !officialSource) add({ code: 'unofficial-authority', message: `${label} 来自非官方来源，只能保留在待核验附录`, severity: 'review', sourceId: authority.id });
    else if (authority.status !== 'official-verified') add({ code: 'unverified-authority', message: `${label} 尚未完成官方在线核验，只能保留在待核验附录`, severity: 'review', sourceId: authority.id });
    if (authority.status !== 'official-verified' || authority.repealed || !officialSource) {
      if (mainPackageText.includes(label) || (authority.quotedText.length >= 12 && mainPackageText.includes(authority.quotedText))) add({
        code: 'authority-outside-appendix',
        message: `${label} 未满足定稿援引条件，却出现在策略或发言正文中`,
        severity: 'error',
        sourceId: authority.id,
      });
    }
  }

  const expectedScenario = plan.amounts.scenarios.find((scenario) => scenario.id === 'expected');
  if (plan.amounts.expectedTotal !== undefined) {
    const expectedTotal = normalizedAmount(plan.amounts.expectedTotal);
    if (!expectedTotal) add({ code: 'amount-invalid', message: `金额总计 ${plan.amounts.expectedTotal} 不是有效数字`, severity: 'error' });
    else if (expectedScenario) {
      const scenarioTotal = normalizedAmount(expectedScenario.total);
      if (scenarioTotal && compareDecimal(expectedTotal, scenarioTotal) !== 0) add({ code: 'amount-mismatch', message: `预期金额总计 ${plan.amounts.expectedTotal} 与预期情景 ${expectedScenario.total} 不一致`, severity: 'error' });
    } else add({ code: 'amount-mismatch', message: '金额计划有预期总额但缺少预期情景', severity: 'error' });
  }
  const selectedScenario = plan.amounts.scenarios.find((scenario) => scenario.id === plan.amounts.selectedScenarioId);
  if (plan.amounts.selectedTotal !== undefined) {
    const selectedTotal = normalizedAmount(plan.amounts.selectedTotal);
    if (!selectedTotal) add({ code: 'amount-invalid', message: `当前金额 ${plan.amounts.selectedTotal} 不是有效数字`, severity: 'error' });
    else if (selectedScenario) {
      const scenarioTotal = normalizedAmount(selectedScenario.total);
      if (scenarioTotal && compareDecimal(selectedTotal, scenarioTotal) !== 0) add({ code: 'amount-mismatch', message: `当前金额 ${plan.amounts.selectedTotal} 与${selectedScenario.name} ${selectedScenario.total} 不一致`, severity: 'error' });
    } else add({ code: 'amount-mismatch', message: '金额计划有当前总额但缺少所选情景', severity: 'error' });
  }
  for (const scenario of plan.amounts.scenarios) {
    const total = normalizedAmount(scenario.total);
    if (!total) add({ code: 'amount-invalid', message: `${scenario.name}合计 ${scenario.total} 不是有效数字`, severity: 'error' });
    let sum = ZERO_DECIMAL;
    let validLines = true;
    for (const line of scenario.lines) {
      const lineAmount = normalizedAmount(line.amount);
      if (!lineAmount) {
        validLines = false;
        add({ code: 'amount-invalid', message: `${scenario.name}中“${line.label}”金额 ${line.amount} 不是有效数字`, severity: 'error' });
      } else sum = addDecimal(sum, lineAmount);
    }
    if (total && validLines && compareDecimal(sum, total) !== 0) add({ code: 'amount-mismatch', message: `${scenario.name}分项合计 ${decimalToString(sum)} 与情景总额 ${scenario.total} 不一致`, severity: 'error' });
    if (!scenario.caution.includes('测算') || !scenario.caution.includes('法院支持金额')) add({ code: 'unsupported-amount', message: `${scenario.name}缺少测算性质及非裁判金额提示`, severity: 'error' });
    if (!scenario.evidenceIds.length) add({ code: 'unsupported-amount', message: `${scenario.name}尚未关联本案金额证据，只能作为待核查估算`, severity: 'review' });
    checkEvidenceIds(scenario.evidenceIds, scenario.name);
  }
  checkEvidenceIds(plan.amounts.evidenceIds, '金额计划');
  for (const warning of plan.amounts.warnings) add({ code: 'unsupported-amount', message: warning, severity: 'review' });

  for (const side of ['claimant', 'respondent'] as const) {
    const party = plan.parties[side];
    if (party.side !== side || party.litigationRole !== expectedRole(side) || (party.contractRole && party.contractRole !== expectedContractRole(side))) add({
      code: 'party-role-conflict',
      message: `${expectedRole(side)}主体的诉讼角色或合同角色发生串位`,
      severity: 'error',
      side,
    });
    if (party.status !== 'missing' && !party.sourceRefs.length) add({ code: 'unsourced-fact', message: `${expectedRole(side)}名称缺少来源引用`, severity: 'error', side });
    if (party.status === 'missing') add({ code: 'placeholder-review', message: `${expectedRole(side)}主体信息待补充`, severity: 'review', side });
  }
  if (plan.parties.claimant.status !== 'missing' && plan.parties.claimant.name === plan.parties.respondent.name) add({ code: 'party-role-conflict', message: '原告与被告名称相同，须核对主体及角色映射', severity: 'error' });

  for (const speech of speechList) {
    const expectedParty = plan.parties[speech.side];
    if (speech.matterId !== plan.matterId || speech.party.side !== speech.side || speech.party.litigationRole !== expectedRole(speech.side) || speech.party.name !== expectedParty.name) add({
      code: 'party-role-conflict',
      message: `${speech.title}的发言方、案件或主体角色与中性计划不一致`,
      severity: 'error',
      side: speech.side,
    });
    if (COURT_FINDING_PATTERN.test(JSON.stringify({ opening: speech.opening, issues: speech.issues, amountStatement: speech.amountStatement, closing: speech.closing }))) add({
      code: 'court-finding-asserted',
      message: `${speech.title}含有未经支持的法庭事实认定表述`,
      severity: 'error',
      side: speech.side,
    });
    if (plan.amounts.scenarios.some((scenario) => speech.amountStatement.includes(scenario.total)) && (!speech.amountStatement.includes('测算') || !speech.amountStatement.includes('法院支持金额'))) add({
      code: 'unsupported-amount',
      message: `${speech.title}引用金额情景但未保留测算和非裁判金额限定`,
      severity: 'error',
      side: speech.side,
    });
    for (const planIssue of plan.issues) if (!speech.issues.some((issue) => issue.issueId === planIssue.id)) add({
      code: 'speech-position-mismatch',
      message: `${speech.title}遗漏中性计划中的争点 ${planIssue.id}，对方观点或回应不完整`,
      severity: 'error',
      issueId: planIssue.id,
      side: speech.side,
    });
    for (const speechIssue of speech.issues) {
      const planIssue = plan.issues.find((issue) => issue.id === speechIssue.issueId);
      if (!planIssue) {
        add({ code: 'speech-position-mismatch', message: `${speech.title}包含中性计划中不存在的争点 ${speechIssue.issueId}`, severity: 'error', issueId: speechIssue.issueId, side: speech.side });
        continue;
      }
      const opposingSide: HearingSide = speech.side === 'claimant' ? 'respondent' : 'claimant';
      if (speechIssue.position !== planIssue.strongestPositions[speech.side] || speechIssue.opposingPosition !== planIssue.strongestPositions[opposingSide]) add({
        code: 'speech-position-mismatch',
        message: `${speech.title}在争点 ${speechIssue.issueId} 中未正确使用本方或对方观点`,
        severity: 'error',
        issueId: speechIssue.issueId,
        side: speech.side,
      });
      if (speechIssue.alternativePositions.some((position) => position.side !== speech.side)) add({
        code: 'party-role-conflict',
        message: `${speech.title}在争点 ${speechIssue.issueId} 中混入他方备位意见`,
        severity: 'error',
        issueId: speechIssue.issueId,
        side: speech.side,
      });
      checkEvidenceIds(issueEvidenceReferences(speechIssue), speech.title, speechIssue.issueId, speech.side);
    }
  }

  if (!plan.evidence.length) add({ code: 'placeholder-review', message: '现有材料未显示本案证据，开庭包只能作为补材工作稿', severity: 'review' });
  if (plan.missingItems.length) add({ code: 'placeholder-review', message: `尚有 ${plan.missingItems.length} 项补材或复核占位，定稿前须处理`, severity: 'review' });
  const roleScanText = JSON.stringify({ parties: plan.parties, facts: plan.facts, issues: plan.issues, speeches: speechList });
  if (CRIMINAL_ROLE_PATTERN.test(roleScanText)) add({ code: 'criminal-role-in-civil-package', message: '民商事开庭包出现不适用的刑事诉讼角色或文书表述', severity: 'error' });
  return result;
}
