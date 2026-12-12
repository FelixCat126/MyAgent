import type { LegalMatterContext, LegalParty, LegalSourceRef, MatterFact } from '../legalIntake/types';
import { selectLossScenario } from '../legalPro/calculation';
import type { CaseAnalysis, EvidenceItem, LegalAuthority } from '../legalPro/types';
import { isOfficialAuthoritySource } from '../legalPro/research';
import type { CaseLawMatch, CaseLawSearchResult, ExcludedCase } from '../legalCaseLaw/types';
import type {
  HearingAlternativePosition,
  HearingAmountPlan,
  HearingArtifactSource,
  HearingArtifactStatus,
  HearingBurden,
  HearingContradiction,
  HearingEvidenceStep,
  HearingExaminationPoint,
  HearingFact,
  HearingIssuePlan,
  HearingParty,
  HearingPlan,
  HearingQaIssue,
  HearingRebuttalResponse,
  HearingSide,
  HearingSpeech,
} from './types';

const UNKNOWN = '现有材料未显示，待核实。';
const AMOUNT_CAUTION = '本情景仅为诉讼策略测算，须复核实际发生、因果关系、扣减项目及证据，不代表法院支持金额。';
const DISCLAIMER = '本开庭准备包由确定性规则依据现有材料生成，仅供承办律师内部复核，不构成法律意见或裁判预测；材料记载不等于法庭认定，复核占位不得直接用于出庭定稿。';

type AnalyzedIssue = CaseAnalysis['issues'][number];
type AnalyzedElement = AnalyzedIssue['paths'][number]['elements'][number];

function unique<T>(items: readonly T[]): T[] {
  return [...new Set(items)];
}

function otherSide(side: HearingSide): HearingSide {
  return side === 'claimant' ? 'respondent' : 'claimant';
}

function sideLabel(side: HearingSide): string {
  return side === 'claimant' ? '原告方' : '被告方';
}

function evidenceRef(item: EvidenceItem): LegalSourceRef {
  return {
    documentId: item.id,
    path: item.source.path,
    locator: item.source.ref,
    excerpt: item.source.excerpt,
    ...(item.source.url ? { url: item.source.url } : {}),
  };
}

function refsForEvidenceIds(ids: readonly string[], evidence: readonly EvidenceItem[]): LegalSourceRef[] {
  return ids.flatMap((id) => {
    const item = evidence.find((candidate) => candidate.id === id);
    return item ? [evidenceRef(item)] : [];
  });
}

function validEvidenceIds(ids: readonly string[], evidence: readonly EvidenceItem[]): string[] {
  const known = new Set(evidence.map((item) => item.id));
  return unique(ids.filter((id) => known.has(id)));
}

function factEvidenceIds(fact: MatterFact, evidence: readonly EvidenceItem[]): string[] {
  const sourceIds = new Set(fact.sourceRefs.map((ref) => ref.documentId));
  return evidence.filter((item) => item.factId === fact.id || sourceIds.has(item.id)).map((item) => item.id);
}

function isOcrOrCopy(item: EvidenceItem, matter: LegalMatterContext): boolean {
  const source = matter.sources.find((document) => document.id === item.id || document.path === item.source.path || document.snapshotPaths?.text === item.source.path);
  return item.kind === 'copy' || Boolean(source && (/ocr/i.test(source.extractionKind) || source.ocrPages?.some((page) => page.method === 'ocr') || source.warnings.some((warning) => /OCR|识别/i.test(warning))));
}

function buildParty(side: HearingSide, party: LegalParty | undefined): HearingParty {
  const contractRole = side === 'claimant' ? '买方' : '卖方';
  if (!party || !party.name.value.trim()) {
    return { side, litigationRole: side === 'claimant' ? '原告' : '被告', contractRole, name: UNKNOWN, status: 'missing', sourceRefs: [] };
  }
  return {
    side,
    litigationRole: side === 'claimant' ? '原告' : '被告',
    contractRole,
    name: party.name.value,
    status: party.name.status === 'filled' ? 'sourced' : party.name.status,
    sourceRefs: party.name.sourceRefs,
  };
}

function buildFact(fact: MatterFact, matter: LegalMatterContext): HearingFact {
  const evidenceIds = factEvidenceIds(fact, matter.evidence);
  const ocrOrCopy = evidenceIds.some((id) => {
    const item = matter.evidence.find((candidate) => candidate.id === id);
    return item ? isOcrOrCopy(item, matter) : false;
  });
  const needsReview = fact.status !== 'reviewed' || ocrOrCopy;
  const prefix = fact.status === 'inferred'
    ? '基于现有材料的分析线索（待核实）'
    : needsReview
      ? '现有材料显示（未经完整复核，待核实）'
      : '材料记载（仍待法庭审查）';
  return {
    id: fact.id,
    text: `${prefix}：${fact.text}`,
    status: fact.status === 'reviewed' && !ocrOrCopy ? 'reviewed-material' : fact.status === 'inferred' ? 'inferred' : 'alleged',
    sourceRefs: fact.sourceRefs,
    evidenceIds,
    ...(needsReview ? { reviewNote: ocrOrCopy ? 'OCR、截图或复印件内容须对照原件或原始载体复核。' : '该事实尚未完成复核，不得省略待核实状态。' } : {}),
  };
}

function strongestPosition(issue: AnalyzedIssue, side: HearingSide): string {
  const base = issue.positions[side].trim() || `${sideLabel(side)}完整主张${UNKNOWN}`;
  const paths = issue.paths.filter((path) => path.party === side).map((path) => {
    const elements = path.elements.map((element) => `${element.title}（${element.status}）`).join('、');
    return `${path.name}：${path.position}${elements ? ` 审查要件：${elements}。` : ''}`;
  });
  return [base, ...paths].join('\n');
}

function burdenSources(element: AnalyzedElement, evidence: readonly EvidenceItem[]): LegalSourceRef[] {
  return refsForEvidenceIds([...element.requiredEvidenceIds, ...element.counterEvidenceIds], evidence);
}

function buildBurdens(issue: AnalyzedIssue, evidence: readonly EvidenceItem[]): HearingBurden[] {
  return issue.paths.flatMap((path) => path.elements.map((element) => ({
    id: `burden-${issue.id}-${path.id}-${element.id}`,
    pathId: path.id,
    elementId: element.id,
    side: path.party,
    holder: element.burdenHolder || '提出该要件主张的一方',
    requirement: `${element.factsToProve.join('；') || element.title}。证明不足的后果须结合请求权基础和全案证据由律师复核。`,
    rule: element.rule,
    factsToProve: element.factsToProve,
    status: element.status,
    evidenceIds: validEvidenceIds(element.requiredEvidenceIds, evidence),
    missingEvidenceIds: unique(element.missingEvidenceIds),
    sourceRefs: burdenSources(element, evidence),
  })));
}

function issueEvidenceIds(issue: AnalyzedIssue, matter: LegalMatterContext): string[] {
  const pathIds = issue.paths.flatMap((path) => path.elements.flatMap((element) => [...element.requiredEvidenceIds, ...element.counterEvidenceIds]));
  const relatedFactIds = new Set(issue.relatedFactIds);
  const relatedIds = matter.evidence.filter((item) => relatedFactIds.has(item.factId)).map((item) => item.id);
  const fallbackIds = !pathIds.length && !relatedIds.length ? matter.evidence.map((item) => item.id) : [];
  return validEvidenceIds([...pathIds, ...relatedIds, ...fallbackIds], matter.evidence);
}

function evidenceUseBy(issue: AnalyzedIssue, evidenceId: string): HearingSide[] {
  const sides = issue.paths.filter((path) => path.elements.some((element) => element.requiredEvidenceIds.includes(evidenceId) || element.counterEvidenceIds.includes(evidenceId))).map((path) => path.party);
  return sides.length ? unique(sides) : ['claimant', 'respondent'];
}

function evidenceReviewNotes(issue: AnalyzedIssue, item: EvidenceItem, matter: LegalMatterContext, analysis: CaseAnalysis): string[] {
  const notes = analysis.evidenceIssues.filter((evidenceIssue) => evidenceIssue.evidenceId === item.id).map((evidenceIssue) => evidenceIssue.message);
  if (item.status !== 'verified') notes.push('证据尚未完成人工复核，仅作材料线索，待核实。');
  if (isOcrOrCopy(item, matter)) notes.push('OCR、截图或复印件须核对原件或原始载体，不表述为法庭已经确认的事实。');
  if (issue.paths.some((path) => path.elements.some((element) => element.counterEvidenceIds.includes(item.id)))) notes.push('该材料被列为相反或待复核证据，须正面回应。');
  const document = matter.sources.find((source) => source.id === item.id);
  if (document) notes.push(...document.warnings);
  return unique(notes);
}

function buildEvidenceOrder(issue: AnalyzedIssue, matter: LegalMatterContext, analysis: CaseAnalysis): HearingEvidenceStep[] {
  return issueEvidenceIds(issue, matter).map((evidenceId, index) => {
    const item = matter.evidence.find((candidate) => candidate.id === evidenceId)!;
    const reviewNotes = evidenceReviewNotes(issue, item, matter, analysis);
    return {
      order: index + 1,
      evidenceId,
      factId: item.factId,
      kind: item.kind,
      status: item.status,
      purpose: item.purpose || `围绕待证事实 ${item.factId} 接受审查`,
      presentation: item.status === 'verified'
        ? '先说明证明目的，再出示可定位来源并接受质证；证明力仍由法庭结合全案证据审查。'
        : '仅作为待核实材料说明来源、证明目的和复核缺口，不作确定性事实陈述。',
      useBy: evidenceUseBy(issue, evidenceId),
      reviewNotes,
      sourceRefs: [evidenceRef(item)],
    };
  });
}

function buildCrossExamination(evidenceOrder: readonly HearingEvidenceStep[], matter: LegalMatterContext): HearingExaminationPoint[] {
  return evidenceOrder.map((step) => {
    const item = matter.evidence.find((candidate) => candidate.id === step.evidenceId)!;
    const ocrOrCopy = isOcrOrCopy(item, matter);
    const authenticity = ocrOrCopy
      ? '真实性及完整性待核实；须对照原件、原图或原始载体核查 OCR、复制和截取过程。'
      : item.status === 'verified' && item.authenticity === 'verified'
        ? '已标注人工复核，仍须核对原件、形成过程、完整性及来源同一性。'
        : '真实性待核实；须核对原件、形成过程及是否存在删改。';
    const legality = item.legality === 'review'
      ? '取得方式和合法性待专项复核，未复核前不作确定性表述。'
      : '按现有材料未发现合法性专项提示，仍须核查取得方式、原始载体和提交形式。';
    const probativeValue = `${item.support === 'direct' ? '直接证据线索' : item.support === 'corroborating' ? '印证证据线索' : '关联性较弱线索'}；${item.status === 'verified' ? '证明力仍须结合反证和全案证据判断。' : '未经完整复核，不单独作为确定事实依据。'}`;
    return {
      id: `examine-${step.evidenceId}`,
      evidenceId: step.evidenceId,
      authenticity,
      relevance: `证明目的：${step.purpose}；须说明与争点及待证事实 ${step.factId} 的对应关系。`,
      legality,
      probativeValue,
      questions: unique([
        '该证据的原件或原始载体、形成时间和取得过程能否核对？',
        '摘录是否完整，是否存在影响含义的上下文或相反材料？',
        ocrOrCopy ? 'OCR、截图或复制内容是否与原件逐项一致？' : '证据内容与证明目的之间是否存在其他解释？',
        ...(item.kind === 'recording' ? ['录音哈希、转写版本、说话人及修订记录是否完整？'] : []),
      ]),
      sourceRefs: step.sourceRefs,
    };
  });
}

function buildRebuttals(issue: AnalyzedIssue, evidence: readonly EvidenceItem[]): HearingRebuttalResponse[] {
  const counterElements = issue.paths.flatMap((path) => path.elements.filter((element) => element.counterEvidenceIds.length).map((element) => ({ path, element })));
  if (!counterElements.length) {
    return [{
      id: `rebuttal-${issue.id}-general`,
      trigger: `对方可能就“${issue.question}”提出相反事实、证据或证明力异议；具体反证现有材料未显示，待核实。`,
      claimantResponse: '原告方应逐项核对相反材料的真实性、关联性、合法性及证明力，并说明其是否足以动摇本方要件事实；未核实部分仅作待核实说明。',
      respondentResponse: '被告方应完整提出相反材料及其证明目的，同时回应本方要件证据和举证不能风险，不仅以单方否认代替证明。',
      evidenceIds: [],
      sourceRefs: [],
    }];
  }
  return counterElements.map(({ path, element }) => {
    const evidenceIds = validEvidenceIds(element.counterEvidenceIds, evidence);
    return {
      id: `rebuttal-${issue.id}-${path.id}-${element.id}`,
      trigger: `针对“${element.title}”存在相反或待复核材料${evidenceIds.length ? `（${evidenceIds.join('、')}）` : '，具体材料待核实'}。`,
      claimantResponse: `原告方应围绕“${element.title}”说明反证能否动摇合同义务、履行事实、因果关系或金额依据，并以可定位证据回应；未经复核的内容不作确定性陈述。`,
      respondentResponse: `被告方应围绕“${element.title}”完整说明反证的来源和证明目的，并回应本方主张所依据的${path.name}及其他要件证据；反证不足的后果待法庭审查。`,
      evidenceIds,
      sourceRefs: refsForEvidenceIds(evidenceIds, evidence),
    };
  });
}

function answerForJudge(side: HearingSide, burden: HearingBurden): string {
  const evidence = burden.evidenceIds.length
    ? `可提示法庭按顺序查看 ${burden.evidenceIds.join('、')}，逐项说明待证事实、来源和证明力。`
    : '现有材料未显示支持该要件的完整证据，待核实。';
  const missing = burden.missingEvidenceIds.length ? `尚需补充或复核：${burden.missingEvidenceIds.join('、')}。` : '';
  return `${sideLabel(side)}应答：围绕“${burden.elementId}”说明本方意见。${evidence}${missing}对未复核事实和相反材料不作确定性陈述。`;
}

function buildJudgeQuestions(issue: AnalyzedIssue, burdens: readonly HearingBurden[]): HearingQaIssue[] {
  if (!burdens.length) {
    return [{
      id: `qa-${issue.id}-general`,
      question: `法官可能追问：双方对“${issue.question}”各自的请求权基础、证明责任和证据缺口是什么？`,
      claimantAnswer: '原告方应答：现有材料未显示完整要件与证据链，须先明确请求及证明责任，具体事实待核实。',
      respondentAnswer: '被告方应答：现有材料未显示完整抗辩与证据链，须逐项回应原告请求及证明责任，具体事实待核实。',
      evidenceIds: [],
      sourceRefs: [],
      reviewNote: '法官实际提问及庭上回答须由承办律师根据庭审进展调整。',
    }];
  }
  return burdens.map((burden) => ({
    id: `qa-${burden.id}`,
    question: `法官可能追问：${burden.holder}如何证明“${burden.factsToProve.join('、') || burden.elementId}”，证据缺口和相反材料如何解释？`,
    claimantAnswer: answerForJudge('claimant', burden),
    respondentAnswer: answerForJudge('respondent', burden),
    evidenceIds: burden.evidenceIds,
    sourceRefs: burden.sourceRefs,
    reviewNote: '法官实际提问及庭上回答须由承办律师根据庭审进展调整。',
  }));
}

function buildSupplementalMaterials(issue: AnalyzedIssue, burdens: readonly HearingBurden[], evidenceIds: readonly string[], analysis: CaseAnalysis, matter: LegalMatterContext, includeGeneral: boolean): string[] {
  const related = new Set([...evidenceIds, ...burdens.flatMap((burden) => burden.missingEvidenceIds)]);
  const gapMessages = analysis.gaps.filter((gap) => gap.id.includes(issue.id) || gap.evidenceIds.some((id) => related.has(id))).map((gap) => gap.message);
  const burdenMessages = burdens.filter((burden) => burden.missingEvidenceIds.length || burden.status !== 'supported').map((burden) => `【${burden.elementId}】现有材料未显示完整证明，待核实并补充：${burden.factsToProve.join('、') || '对应要件证据'}；当前缺口：${burden.missingEvidenceIds.join('、') || '证明力或反证复核'}。`);
  const general = includeGeneral ? matter.missingItems : [];
  return unique([...gapMessages, ...burdenMessages, ...general, ...(burdens.length ? [] : ['现有材料未显示明确争点要件及对应证据，待当事人陈述并补充材料。'])]);
}

function buildAlternatives(issue: AnalyzedIssue, evidenceIds: readonly string[], sourceRefs: readonly LegalSourceRef[]): HearingAlternativePosition[] {
  return (['claimant', 'respondent'] as const).map((side) => ({
    id: `alternative-${issue.id}-${side}`,
    side,
    trigger: `若“${issue.question}”的主位意见因要件证据不足、反证被采信或金额未获证明而不能维持。`,
    position: side === 'claimant'
      ? '原告方备位：仅就已证明的要件、责任方式和损失范围调整请求；可结合最佳、预期、保守金额情景说明扣减逻辑。未有事实或法律依据的请求不补写，具体处分方案待律师与当事人确认。'
      : '被告方备位：在不放弃主位抗辩的前提下，就责任范围、因果关系、金额扣减、减损及重复受偿逐项提出意见；不认可将损失测算直接视为应付金额，具体方案待律师与当事人确认。',
    evidenceIds: [...evidenceIds],
    sourceRefs: [...sourceRefs],
  }));
}

function buildIssue(issue: AnalyzedIssue, matter: LegalMatterContext, analysis: CaseAnalysis, includeGeneral: boolean): HearingIssuePlan {
  const burdens = buildBurdens(issue, matter.evidence);
  const evidenceOrder = buildEvidenceOrder(issue, matter, analysis);
  const evidenceIds = evidenceOrder.map((step) => step.evidenceId);
  const sourceRefs = evidenceOrder.flatMap((step) => step.sourceRefs);
  const unknowns = unique([
    ...burdens.filter((burden) => burden.status !== 'supported').map((burden) => `${burden.elementId}：现有材料未显示完整证明，待核实。`),
    ...evidenceOrder.filter((step) => step.status !== 'verified').map((step) => `${step.evidenceId}：材料真实性、完整性或证明力待核实。`),
    ...(!issue.relatedFactIds.length ? [`争点相关事实${UNKNOWN}`] : []),
  ]);
  return {
    id: issue.id,
    question: issue.question || `明确争议焦点${UNKNOWN}`,
    strongestPositions: { claimant: strongestPosition(issue, 'claimant'), respondent: strongestPosition(issue, 'respondent') },
    burdens,
    evidenceOrder,
    crossExamination: buildCrossExamination(evidenceOrder, matter),
    rebuttalResponses: buildRebuttals(issue, matter.evidence),
    judgeQuestions: buildJudgeQuestions(issue, burdens),
    supplementalMaterials: buildSupplementalMaterials(issue, burdens, evidenceIds, analysis, matter, includeGeneral),
    alternativePositions: buildAlternatives(issue, evidenceIds, sourceRefs),
    unknowns,
    sourceRefs,
  };
}

function fallbackIssue(matter: LegalMatterContext): AnalyzedIssue {
  return {
    id: 'issue-unidentified',
    question: `现有材料未显示明确争议焦点，待核实双方请求、抗辩及构成要件。`,
    positions: { claimant: '原告方请求、事实及法律依据现有材料未显示，待核实。', respondent: '被告方答辩、事实及法律依据现有材料未显示，待核实。' },
    relatedFactIds: matter.facts.map((fact) => fact.id),
    paths: [],
  };
}

function authorityRefs(authority: LegalAuthority, matter: LegalMatterContext): LegalSourceRef[] {
  const document = matter.sources.find((source) => source.sourceUrl === authority.sourceUri || source.id === authority.id);
  return [{
    documentId: document?.id || authority.id,
    path: document?.snapshotPaths?.text || document?.path || authority.sourceUri,
    locator: `${authority.law}${authority.article}`,
    excerpt: authority.quotedText,
    ...(authority.sourceUri ? { url: authority.sourceUri } : {}),
  }];
}

function authorityStatus(authority: LegalAuthority): HearingArtifactStatus {
  if (authority.status === 'invalid' || authority.repealed) return 'invalid';
  if (authority.status === 'unofficial' || !isOfficialAuthoritySource(authority.sourceUri)) return 'unofficial';
  if (authority.status === 'official-verified') return 'verified';
  return 'needs-review';
}

function caseLawRef(match: CaseLawMatch): LegalSourceRef {
  const excerpt = match.ruleCandidates[0] || match.excerpts[0]?.text || match.case.sections.headnotes[0] || '类案原文摘录现有材料未显示，待核实。';
  return { documentId: `case-law-${match.case.id}`, path: match.case.officialUrl, locator: match.excerpts[0]?.section || '裁判规则候选', excerpt, url: match.case.officialUrl };
}

function excludedCaseRef(item: ExcludedCase): LegalSourceRef {
  return { documentId: `excluded-case-law-${item.case.id}`, path: item.case.officialUrl, locator: '排除说明', excerpt: item.reason, url: item.case.officialUrl };
}

function buildSources(matter: LegalMatterContext, analysis: CaseAnalysis, authorities: readonly LegalAuthority[], caseLaw: readonly CaseLawMatch[], excludedCaseLaw: readonly ExcludedCase[]): HearingArtifactSource[] {
  const evidenceSources = matter.evidence.map((item) => ({
    id: `artifact-evidence-${item.id}`,
    kind: 'evidence' as const,
    label: item.purpose || item.id,
    status: item.status === 'verified' && item.authenticity !== 'unverified' && item.kind !== 'copy' ? 'verified' as const : 'needs-review' as const,
    sourceRefs: [evidenceRef(item)],
    evidenceIds: [item.id],
    note: unique([
      `证据状态：${item.status}；类型：${item.kind}；关联性：${item.support}。`,
      ...analysis.evidenceIssues.filter((issue) => issue.evidenceId === item.id).map((issue) => issue.message),
      ...(isOcrOrCopy(item, matter) ? ['OCR、截图或复印件须对照原件或原始载体复核。'] : []),
    ]).join(' '),
  }));
  const authoritySources = authorities.map((authority) => ({
    id: `artifact-authority-${authority.id}`,
    kind: 'authority' as const,
    label: `${authority.law}${authority.article}`,
    status: authorityStatus(authority),
    sourceRefs: authorityRefs(authority, matter),
    evidenceIds: [],
    note: `法条状态：${authority.status}；生效日期：${authority.effectiveDate || UNKNOWN}${authority.repealed ? '；已标注失效' : ''}${authority.error ? `；${authority.error}` : ''}`,
    authority,
  }));
  const caseLawSources = caseLaw.map((match) => ({
    id: `artifact-case-law-${match.case.id}`,
    kind: 'case-law' as const,
    label: match.case.title,
    status: match.case.sourceVerified && match.case.officialUrl ? 'verified' as const : 'needs-review' as const,
    sourceRefs: [caseLawRef(match)],
    evidenceIds: [],
    note: '类案仅作裁判规则检索参考，不是本案证据，不证明本案事实，也不预示本案裁判结果。',
    caseLaw: match,
  }));
  const excludedSources = excludedCaseLaw.map((item) => ({
    id: `artifact-excluded-case-law-${item.case.id}`,
    kind: 'excluded-case-law' as const,
    label: item.case.title,
    status: 'excluded' as const,
    sourceRefs: [excludedCaseRef(item)],
    evidenceIds: [],
    note: `排除原因：${item.reason}。排除类案不得作为本案依据或证据。`,
    excludedCaseLaw: item,
  }));
  return [...evidenceSources, ...authoritySources, ...caseLawSources, ...excludedSources];
}

function buildAmounts(matter: LegalMatterContext): HearingAmountPlan {
  if (!matter.loss) {
    return { currency: 'CNY', formula: `可核验的损失计算依据${UNKNOWN}`, scenarios: [], warnings: [`损失项目、金额及证据${UNKNOWN}`], evidenceIds: [], sourceRefs: [] };
  }
  const selected = selectLossScenario(matter.loss, matter.lossClaim?.scenarioId);
  const expected = selectLossScenario(matter.loss, 'expected');
  const claimEvidenceIds = matter.lossClaim?.input.items.flatMap((item) => item.evidenceIds) ?? [];
  const amountRefs = matter.lossClaim
    ? refsForEvidenceIds(claimEvidenceIds, matter.evidence)
    : matter.amounts.filter((amount) => amount.kind === 'repair-loss' || amount.kind === 'other').flatMap((amount) => amount.sourceRefs);
  const sourceDocumentIds = unique(amountRefs.map((ref) => ref.documentId));
  const evidenceIds = validEvidenceIds(sourceDocumentIds, matter.evidence);
  const knownRefs = amountRefs.filter((ref) => evidenceIds.includes(ref.documentId));
  return {
    currency: matter.loss.currency,
    formula: matter.loss.formula,
    ...(expected ? { expectedTotal: expected.total } : {}),
    ...(selected ? { selectedScenarioId: selected.id, selectedTotal: selected.total } : {}),
    scenarios: matter.loss.scenarios.map((scenario) => ({ id: scenario.id, name: scenario.name, total: scenario.total, lines: scenario.lines.map((line) => ({ ...line })), evidenceIds: [...evidenceIds], sourceRefs: [...knownRefs], caution: AMOUNT_CAUTION })),
    warnings: unique([...matter.loss.warnings, AMOUNT_CAUTION, `当前金额计划采用${selected?.name ?? '待确认情景'}：${selected?.total ?? '待确认'} ${matter.loss.currency}，与起诉状和交付使用同一选择。`]),
    evidenceIds,
    sourceRefs: knownRefs,
  };
}

function uniqueCaseLaw(result?: CaseLawSearchResult): { included: CaseLawMatch[]; excluded: ExcludedCase[] } {
  if (!result) return { included: [], excluded: [] };
  const excluded = result.excluded;
  const excludedIds = new Set(excluded.map((item) => item.case.id));
  const matches = [...result.guidingCases, ...result.extendedCases].filter((match) => !excludedIds.has(match.case.id));
  return { included: [...new Map(matches.map((match) => [match.case.id, match])).values()], excluded };
}

export function buildHearingPlan(matter: LegalMatterContext, analysis: CaseAnalysis, caseLaw?: CaseLawSearchResult): HearingPlan {
  const analyzedIssues = analysis.issues.length ? analysis.issues : [fallbackIssue(matter)];
  const issues = analyzedIssues.map((issue, index) => buildIssue(issue, matter, analysis, index === 0));
  const selectedCaseLaw = uniqueCaseLaw(caseLaw);
  const authorities = matter.authorities.map((authority) => ({ ...authority }));
  const contradictions: HearingContradiction[] = matter.contradictions.map((contradiction) => ({ ...contradiction, sourceRefs: contradiction.sourceRefs.map((ref) => ({ ...ref })), status: 'unresolved' }));
  return {
    schemaVersion: 1,
    matterId: matter.id,
    title: matter.title,
    causeOfAction: matter.causeOfAction,
    documentStatus: 'internal-working-draft',
    parties: {
      claimant: buildParty('claimant', matter.parties.find((party) => party.id === 'buyer')),
      respondent: buildParty('respondent', matter.parties.find((party) => party.id === 'seller')),
    },
    facts: matter.facts.map((fact) => buildFact(fact, matter)),
    issues,
    evidence: matter.evidence.map((item) => ({ ...item, source: { ...item.source } })),
    authorities,
    caseLaw: selectedCaseLaw.included,
    excludedCaseLaw: selectedCaseLaw.excluded,
    amounts: buildAmounts(matter),
    contradictions,
    missingItems: unique(matter.missingItems),
    warnings: unique([...matter.warnings, '开庭前须复核当事人身份、诉讼请求或答辩意见、证据原件、法条现行有效性及金额口径。']),
    sources: buildSources(matter, analysis, authorities, selectedCaseLaw.included, selectedCaseLaw.excluded),
    disclaimer: DISCLAIMER,
  };
}

export function buildHearingSpeech(plan: HearingPlan, side: HearingSide): HearingSpeech {
  const party = plan.parties[side];
  const opposingSide = otherSide(side);
  const selected = plan.amounts.scenarios.find((scenario) => scenario.id === plan.amounts.selectedScenarioId);
  const selectedStatement = selected ? `当前采用${selected.name}：${selected.total} ${plan.amounts.currency}。` : '';
  const amountScenarios = plan.amounts.scenarios.map((scenario) => `${scenario.name} ${scenario.total} ${plan.amounts.currency}`).join('；');
  const amountStatement = plan.amounts.scenarios.length
    ? side === 'claimant'
      ? `原告方金额陈述：${selectedStatement}全部情景为${amountScenarios}。上述金额仅为不同证明情景下的诉讼策略测算，原告方仍须证明实际发生、责任关联及各项扣减，不代表法院支持金额，也不表示已递交。`
      : `被告方金额意见：${selectedStatement}对${amountScenarios}逐项审查实际发生、因果关系、可预见性、减损及扣减依据。上述金额仅为诉讼策略测算，不认可将测算总额直接视为应付金额或法院支持金额。`
    : `现有材料未显示可核验的损失测算，${sideLabel(side)}具体请求或抗辩金额待核实。`;
  return {
    schemaVersion: 1,
    matterId: plan.matterId,
    side,
    title: `${plan.title}·${sideLabel(side)}代理词（内部工作稿）`,
    party,
    documentStatus: 'internal-working-draft',
    opening: side === 'claimant'
      ? `本发言为原告方内部工作稿。原告${party.name}拟围绕下列争点陈述请求及依据；材料记载和金额测算均须接受证据审查，不作裁判结果预设。`
      : `本发言为被告方内部工作稿。被告${party.name}拟围绕下列争点答辩并完整回应原告主张；材料记载和金额测算均须接受证据审查，不作裁判结果预设。`,
    issues: plan.issues.map((issue) => ({
      issueId: issue.id,
      question: issue.question,
      position: issue.strongestPositions[side],
      opposingPosition: issue.strongestPositions[opposingSide],
      burdens: issue.burdens,
      evidenceOrder: issue.evidenceOrder,
      crossExamination: issue.crossExamination,
      rebuttalResponses: issue.rebuttalResponses,
      judgeQuestions: issue.judgeQuestions,
      supplementalMaterials: issue.supplementalMaterials,
      alternativePositions: issue.alternativePositions.filter((position) => position.side === side),
      sourceRefs: issue.sourceRefs,
    })),
    amountStatement,
    closing: side === 'claimant'
      ? '原告方结语：请以经质证的证据、已核验的现行法律依据及法庭调查结果审查本方请求；对未核实事实、证据缺口和备位方案保留复核意见。'
      : '被告方结语：请以经质证的证据、已核验的现行法律依据及法庭调查结果审查原告请求和本方抗辩；对未核实事实、反证缺口和备位方案保留复核意见。',
    reviewNotes: unique([...plan.missingItems, ...plan.contradictions.map((item) => `未决矛盾：${item.message}`), ...plan.warnings, '本稿允许保留复核占位，但出庭定稿前须由承办律师逐项处理。']),
    sources: plan.sources,
    disclaimer: plan.disclaimer,
  };
}
