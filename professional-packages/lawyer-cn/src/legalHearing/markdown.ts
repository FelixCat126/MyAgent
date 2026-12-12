import { isOfficialAuthoritySource } from '../legalPro/research';
import type { HearingArtifactSource, HearingBurden, HearingIssuePlan, HearingPlan, HearingSide, HearingSpeech, HearingSpeechIssue } from './types';

const UNKNOWN = '现有材料未显示，待核实。';

function sideLabel(side: HearingSide): string {
  return side === 'claimant' ? '原告方' : '被告方';
}

function sourceIds(refs: HearingArtifactSource['sourceRefs']): string {
  return refs.length ? refs.map((ref) => ref.documentId).join('、') : '来源待核实';
}

function blockquote(text: string): string[] {
  return text.split(/\r?\n/).map((line) => `> ${line || ' '}`);
}

function statusLabel(status: HearingArtifactSource['status']): string {
  switch (status) {
    case 'verified': return '已按现有记录核验，仍须开庭前复查';
    case 'needs-review': return '待复核';
    case 'unofficial': return '非官方来源，待官方核验';
    case 'invalid': return '无效或已失效，不得援引';
    case 'excluded': return '已排除';
  }
}

function burdenMarkdown(burdens: readonly HearingBurden[]): string[] {
  if (!burdens.length) return ['- 现有材料未显示明确证明责任分配，待核实。'];
  return burdens.flatMap((burden) => [
    `- **${burden.elementId}（${sideLabel(burden.side)}路径）**`,
    `  - 证明责任：${burden.holder}`,
    `  - 待证事实：${burden.factsToProve.join('；') || '现有材料未显示，待核实'}`,
    `  - 规则线索：${burden.rule}（须核对已核验法律依据）`,
    `  - 当前状态：${burden.status}；举证提示：${burden.requirement}`,
    `  - 对应证据：${burden.evidenceIds.join('、') || '现有材料未显示有效证据，待核实'}`,
    `  - 缺口：${burden.missingEvidenceIds.join('、') || '无已识别证据编号缺口；证明力仍须审查'}`,
  ]);
}

function issueEvidenceMarkdown(issue: HearingIssuePlan | HearingSpeechIssue): string[] {
  if (!issue.evidenceOrder.length) return ['- 现有材料未显示可排入顺序的本案证据，待补充。'];
  return issue.evidenceOrder.flatMap((step) => {
    const examination = issue.crossExamination.find((item) => item.evidenceId === step.evidenceId);
    return [
      `- **${step.order}. ${step.evidenceId}**（${step.kind}；${step.status}）`,
      `  - 证明目的：${step.purpose}`,
      `  - 出示方式：${step.presentation}`,
      `  - 复核提示：${step.reviewNotes.join('；') || '仍须核对原件、完整性及证明力'}`,
      `  - 来源：${sourceIds(step.sourceRefs)}`,
      ...(examination ? [
        `  - 质证—真实性：${examination.authenticity}`,
        `  - 质证—关联性：${examination.relevance}`,
        `  - 质证—合法性：${examination.legality}`,
        `  - 质证—证明力：${examination.probativeValue}`,
        ...examination.questions.map((question) => `  - 质证问题：${question}`),
      ] : []),
    ];
  });
}

function verifiedAuthorities(plan: HearingPlan) {
  return plan.authorities.filter((authority) => authority.status === 'official-verified' && !authority.repealed && isOfficialAuthoritySource(authority.sourceUri));
}

function evidenceArtifactMarkdown(source: HearingArtifactSource, index: number): string[] {
  const lines = [`### 证据 ${index + 1}：${source.label}`, '', `- 证据 ID：${source.evidenceIds.join('、') || '待核实'}`, `- 复核状态：${statusLabel(source.status)}`, `- 说明：${source.note}`];
  if (!source.sourceRefs.length) lines.push(`- 证据路径、定位及原文：${UNKNOWN}`);
  for (const ref of source.sourceRefs) {
    lines.push(`- 证据路径：${ref.path || '待核实'}`, `- 定位：${ref.locator || '待核实'}`, `- 来源编号：${ref.documentId}`);
    if (ref.url) lines.push(`- 来源 URL：${ref.url}`);
    lines.push('- 原文：', ...blockquote(ref.excerpt || UNKNOWN));
  }
  return [...lines, ''];
}

function authorityArtifactMarkdown(source: HearingArtifactSource): string[] {
  const authority = source.authority;
  const lines = [`### ${source.label}`, '', `- 法条状态：${authority?.status || source.status}`, `- 附录处理：${statusLabel(source.status)}`, `- 来源 URI：${authority?.sourceUri || source.sourceRefs[0]?.url || '待核实'}`, `- 生效日期：${authority?.effectiveDate || '待核实'}`, `- 失效标记：${authority?.repealed ? '是，不得作为现行依据' : '现有材料未显示失效标记，仍须复查'}`, `- 说明：${source.note}`, '- 条文原文：', ...blockquote(authority?.quotedText || source.sourceRefs[0]?.excerpt || UNKNOWN)];
  for (const ref of source.sourceRefs) lines.push(`- 文本路径：${ref.path || '待核实'}；定位：${ref.locator || '待核实'}`);
  return [...lines, ''];
}

function caseLawArtifactMarkdown(source: HearingArtifactSource): string[] {
  const match = source.caseLaw;
  if (!match) return [`### ${source.label}`, '', `- ${UNKNOWN}`, ''];
  const differences = [...match.materialDifferences, ...match.unknownFacts, ...match.cautions];
  return [
    `### ${match.case.caseNumber ? `${match.case.caseNumber}：` : ''}${match.case.title}`, '',
    `- 案例 ID：${match.case.id}`,
    `- 案例类型：${match.case.kind}`,
    `- 法院：${match.case.court}`,
    `- 官方 URL：${match.case.officialUrl || '待核实'}`,
    `- 官方来源核验：${match.case.sourceVerified ? '已按检索记录核验，仍须复查' : '待核实'}`,
    `- 用途边界：${source.note}`,
    '- 与本案的差异及未知事实：',
    ...(differences.length ? differences.map((item) => `  - ${item}`) : ['  - 现有材料未显示具体差异点，待律师逐项比对核实；相似不等于相同。']),
    '- 裁判规则候选原文：',
    ...(match.ruleCandidates.length ? match.ruleCandidates.flatMap((rule) => blockquote(rule)) : blockquote(UNKNOWN)),
    '',
  ];
}

function excludedCaseLawMarkdown(source: HearingArtifactSource): string[] {
  const item = source.excludedCaseLaw;
  if (!item) return [`### ${source.label}`, '', `- ${UNKNOWN}`, ''];
  return [
    `### ${item.case.title}`, '',
    `- 案例 ID：${item.case.id}`,
    `- 官方 URL：${item.case.officialUrl || '待核实'}`,
    `- 排除原因及差异点：${item.reason}`,
    `- 相关性分数：${item.score}`,
    '- 处理边界：该案例已排除，不进入本案论证，不作为本案证据。',
    '',
  ];
}

export function hearingSourceAppendix(packageWithSources: Pick<HearingPlan, 'sources'>): string {
  const sources = packageWithSources.sources;
  const evidence = sources.filter((source) => source.kind === 'evidence');
  const authorities = sources.filter((source) => source.kind === 'authority');
  const usableAuthorities = authorities.filter((source) => source.status === 'verified');
  const pendingAuthorities = authorities.filter((source) => source.status !== 'verified');
  const caseLaw = sources.filter((source) => source.kind === 'case-law');
  const excluded = sources.filter((source) => source.kind === 'excluded-case-law');
  return [
    '# 来源附录（内部复核）', '',
    '> 本附录用于回溯证据、法条和类案检索。材料原文不当然等于真实事实；类案不是本案证据，未核验法条不得直接写入定稿援引。', '',
    '## 一、本案证据路径、定位与原文', '',
    ...(evidence.length ? evidence.flatMap(evidenceArtifactMarkdown) : [`本案证据${UNKNOWN}`, '']),
    '## 二、已完成官方核验的法条', '',
    ...(usableAuthorities.length ? usableAuthorities.flatMap(authorityArtifactMarkdown) : ['无已完成官方核验且未标记失效的法条。', '']),
    '## 三、待核验、非官方或失效法条（仅附录保留）', '',
    ...(pendingAuthorities.length ? pendingAuthorities.flatMap(authorityArtifactMarkdown) : ['无另列待核验法条。', '']),
    '## 四、类案检索参考（非本案证据）', '',
    ...(caseLaw.length ? caseLaw.flatMap(caseLawArtifactMarkdown) : ['未纳入类案检索参考。', '']),
    '## 五、排除类案及差异说明', '',
    ...(excluded.length ? excluded.flatMap(excludedCaseLawMarkdown) : ['无另列排除类案。']),
  ].join('\n');
}

export function hearingStrategyToMarkdown(plan: HearingPlan): string {
  const lines: string[] = [
    `# ${plan.title}：开庭准备与诉辩策略`, '',
    `> ${plan.disclaimer}`, '',
    '- 文档性质：内部工作稿',
    '- 生成方式：确定性规则，无模型生成',
    '- 使用边界：双方视角均由本中性计划派生；开庭前须由承办律师复核。', '',
    '## 一、案件与双方角色', '',
    `- 原告（${plan.parties.claimant.contractRole || '合同角色待核实'}）：${plan.parties.claimant.name}；来源状态：${plan.parties.claimant.status}`,
    `- 被告（${plan.parties.respondent.contractRole || '合同角色待核实'}）：${plan.parties.respondent.name}；来源状态：${plan.parties.respondent.status}`, '',
    '## 二、材料事实与复核边界', '',
    '> 以下仅为材料整理，不是法庭事实认定。', '',
    ...(plan.facts.length ? plan.facts.flatMap((fact) => [`- **${fact.id}**：${fact.text}`, `  - 来源：${sourceIds(fact.sourceRefs)}${fact.reviewNote ? `；${fact.reviewNote}` : ''}`]) : [`事实材料${UNKNOWN}`]), '',
  ];
  plan.issues.forEach((issue, index) => {
    lines.push(`## 三.${index + 1} 争点：${issue.question}`, '', '### 双方最强观点', '', `- 原告方：${issue.strongestPositions.claimant}`, `- 被告方：${issue.strongestPositions.respondent}`, '', '### 证明责任与要件', '', ...burdenMarkdown(issue.burdens), '', '### 证据顺序与质证要点', '', ...issueEvidenceMarkdown(issue), '', '### 反证回应', '');
    for (const response of issue.rebuttalResponses) lines.push(`- 触发情形：${response.trigger}`, `  - 原告方回应：${response.claimantResponse}`, `  - 被告方回应：${response.respondentResponse}`, `  - 反证编号：${response.evidenceIds.join('、') || '具体反证材料待核实'}`);
    lines.push('', '### 法官追问与双方应答', '');
    for (const qa of issue.judgeQuestions) lines.push(`- ${qa.question}`, `  - ${qa.claimantAnswer}`, `  - ${qa.respondentAnswer}`, `  - 复核提示：${qa.reviewNote}`);
    lines.push('', '### 补材清单', '', ...issue.supplementalMaterials.map((item) => `- [ ] ${item}`), '', '### 备位意见', '');
    for (const alternative of issue.alternativePositions) lines.push(`- ${sideLabel(alternative.side)}触发条件：${alternative.trigger}`, `  - ${alternative.position}`);
    if (issue.unknowns.length) lines.push('', '### 未知与待核实事项', '', ...issue.unknowns.map((item) => `- ${item}`));
    lines.push('', '---', '');
  });
  lines.push('## 四、金额情景（不是裁判金额）', '', `- 计算口径：${plan.amounts.formula}`);
  if (plan.amounts.selectedTotal) lines.push(`- 当前采用：${plan.amounts.scenarios.find((scenario) => scenario.id === plan.amounts.selectedScenarioId)?.name ?? plan.amounts.selectedScenarioId}，暂计 ${plan.amounts.selectedTotal} ${plan.amounts.currency}；与起诉状及交付一致，不代表法院支持或已递交。`);
  if (!plan.amounts.scenarios.length) lines.push(`- 可核验金额情景${UNKNOWN}`);
  for (const scenario of plan.amounts.scenarios) {
    lines.push('', `### ${scenario.name}`, '', `- 测算合计：${scenario.total} ${plan.amounts.currency}`, `- 边界：${scenario.caution}`, `- 对应证据：${scenario.evidenceIds.join('、') || '金额证据待核实'}`);
    for (const line of scenario.lines) lines.push(`- ${line.label}：${line.formula} = ${line.amount} ${plan.amounts.currency}`);
  }
  if (plan.amounts.warnings.length) lines.push('', ...plan.amounts.warnings.map((warning) => `- 复核：${warning}`));
  lines.push('', '## 五、未决矛盾与复核占位', '');
  if (plan.contradictions.length) for (const contradiction of plan.contradictions) lines.push(`- [${contradiction.status === 'resolved' ? '已处理' : '未决'}] ${contradiction.message}${contradiction.resolution ? `；处理：${contradiction.resolution}` : ''}`);
  else lines.push('- 现有材料未列矛盾项，不代表事实已完成法庭审查。');
  for (const item of plan.missingItems) lines.push(`- [ ] ${item}`);
  for (const warning of plan.warnings) lines.push(`- [ ] ${warning}`);
  lines.push('', '## 六、定稿可援引的已核验法律依据', '');
  const authorities = verifiedAuthorities(plan);
  if (authorities.length) for (const authority of authorities) lines.push(`- ${authority.law}${authority.article}（${authority.sourceUri}；开庭前仍须复查现行有效性）`);
  else lines.push('- 无已完成官方核验且未标记失效的法条；待核验内容仅列来源附录。');
  return `${lines.join('\n')}\n\n${hearingSourceAppendix(plan)}`;
}

function speechResponseFor(side: HearingSide, response: HearingSpeechIssue['rebuttalResponses'][number]): string {
  return side === 'claimant' ? response.claimantResponse : response.respondentResponse;
}

export function hearingSpeechToMarkdown(speech: HearingSpeech): string {
  const opposing = speech.side === 'claimant' ? '被告方' : '原告方';
  const lines: string[] = [
    `# ${speech.title}`, '',
    `> ${speech.disclaimer}`, '',
    `- 本方：${speech.party.litigationRole}${speech.party.contractRole ? `（${speech.party.contractRole}）` : ''} ${speech.party.name}`,
    `- 视角：${sideLabel(speech.side)}；由中性开庭计划派生`,
    '- 文档性质：内部工作稿，复核占位不得直接用于出庭定稿。', '',
    '## 开庭陈述', '',
    speech.opening, '',
  ];
  speech.issues.forEach((issue, index) => {
    lines.push(`## 争点 ${index + 1}：${issue.question}`, '', `### 本方观点`, '', issue.position, '', `### ${opposing}完整观点及本方应对前提`, '', issue.opposingPosition, '', '### 证明责任', '', ...burdenMarkdown(issue.burdens), '', '### 举证顺序与质证要点', '', ...issueEvidenceMarkdown(issue), '', '### 反证与本方回应', '');
    for (const response of issue.rebuttalResponses) lines.push(`- 反证或异议：${response.trigger}`, `  - 本方回应：${speechResponseFor(speech.side, response)}`, `  - 反证编号：${response.evidenceIds.join('、') || '具体反证材料待核实'}`);
    lines.push('', '### 法官追问与本方应答', '');
    for (const qa of issue.judgeQuestions) lines.push(`- ${qa.question}`, `  - ${speech.side === 'claimant' ? qa.claimantAnswer : qa.respondentAnswer}`, `  - 复核提示：${qa.reviewNote}`);
    lines.push('', '### 本方备位意见', '');
    for (const alternative of issue.alternativePositions) lines.push(`- 触发条件：${alternative.trigger}`, `- ${alternative.position}`);
    lines.push('', '### 本方庭前补材', '', ...issue.supplementalMaterials.map((item) => `- [ ] ${item}`), '');
  });
  lines.push('## 金额情景意见', '', speech.amountStatement, '', '## 结语', '', speech.closing, '', '## 庭前复核提示', '', ...speech.reviewNotes.map((note) => `- [ ] ${note}`));
  return `${lines.join('\n')}\n\n${hearingSourceAppendix(speech)}`;
}
