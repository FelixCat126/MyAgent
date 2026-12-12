import type { CaseAnalysis, CaseIssue, ClaimPath, ElementAssessment, ElementSupport, EvidenceGap, EvidenceIssue, EvidenceItem, LegalElement, PathAssessment } from './types';

export function evaluateEvidenceItem(item: EvidenceItem): EvidenceIssue[] {
  const issues: EvidenceIssue[] = [];
  if (!item.source.path.trim() || !item.source.excerpt.trim()) issues.push({ code: 'missing-source', message: '证据缺少可定位的原始路径或原文摘录', evidenceId: item.id });
  if (item.status !== 'verified') issues.push({ code: 'unverified-source', message: '证据尚未经人工复核，不能作为稳定事实依据', evidenceId: item.id });
  if (item.kind === 'copy') issues.push({ code: 'copy-requires-original', message: '复印件或截图需要与原件、原始载体或形成过程相互印证', evidenceId: item.id });
  if (item.support === 'weak') issues.push({ code: 'weak-relevance', message: '关联性较弱，需补充直接证据或其他证据印证', evidenceId: item.id });
  if (item.legality === 'review') issues.push({ code: 'legality-review', message: '证据取得方式及合法性需要专项复核', evidenceId: item.id });
  if (item.kind === 'recording') {
    if (!item.fileHash) issues.push({ code: 'recording-hash-missing', message: '录音缺少原始文件哈希，无法固定原始版本', evidenceId: item.id });
    if (!item.transcriptVersion) issues.push({ code: 'recording-version-missing', message: '录音转写缺少版本标识，无法确认引用的是哪一版', evidenceId: item.id });
    if (item.speakerConfidence !== undefined && item.speakerConfidence < 0.8) issues.push({ code: 'speaker-confidence-low', message: '说话人识别置信度较低，需要人工听音复核', evidenceId: item.id });
    if (!item.editHistory?.length) issues.push({ code: 'edit-history-missing', message: '录音转写缺少人工修订记录，需保留修订痕迹', evidenceId: item.id });
  }
  return issues;
}

function usableEvidence(item: EvidenceItem): boolean {
  return Boolean(item.source.path.trim() && item.source.excerpt.trim() && item.status === 'verified' && item.support !== 'weak');
}

function assessElement(element: LegalElement, evidence: readonly EvidenceItem[]): ElementAssessment {
  const supportingEvidenceIds = evidence.filter((item) => element.requiredEvidenceIds.includes(item.id) && usableEvidence(item)).map((item) => item.id);
  const missingEvidenceIds = element.requiredEvidenceIds.filter((id) => !supportingEvidenceIds.includes(id));
  const counterEvidenceIds = [...new Set(element.counterEvidenceIds ?? [])];
  let status: ElementSupport;
  if (!element.requiredEvidenceIds.length) status = 'unsupported';
  else if (counterEvidenceIds.length) status = 'needs-review';
  else if (!supportingEvidenceIds.length) status = 'unsupported';
  else if (missingEvidenceIds.length) status = 'partially-supported';
  else status = 'supported';
  const explanation = status === 'supported'
    ? '所需证据均已具备并经复核；仍需结合对方抗辩审查证明力。'
    : status === 'partially-supported'
      ? '已有部分证据，但仍有要件证据缺口或相反材料，不能视为完整证明。'
      : status === 'needs-review'
        ? '存在相反证据或未经复核材料，需要律师判断证明力及举证不能后果。'
        : '缺少能够支持该要件的合格证据，当前不能形成稳定事实基础。';
  return { ...element, status, supportingEvidenceIds, missingEvidenceIds, counterEvidenceIds, explanation };
}

const statusRank: Record<ElementSupport, number> = { supported: 0, 'partially-supported': 1, 'needs-review': 2, unsupported: 3 };

function assessPath(path: ClaimPath, evidence: readonly EvidenceItem[]): PathAssessment {
  const elements = path.elements.map((element) => assessElement(element, evidence));
  const status = elements.reduce<ElementSupport>((worst, element) => statusRank[element.status] > statusRank[worst] ? element.status : worst, 'supported');
  return { ...path, elements, status };
}

export function buildCaseAnalysis(issues: readonly CaseIssue[], evidence: readonly EvidenceItem[]): CaseAnalysis {
  const evidenceIssues = evidence.flatMap(evaluateEvidenceItem);
  const analyzedIssues = issues.map((issue) => ({ ...issue, paths: issue.paths.map((path) => assessPath(path, evidence)) }));
  const gaps: EvidenceGap[] = [];
  for (const issue of analyzedIssues) {
    for (const path of issue.paths) {
      for (const element of path.elements) {
        if (element.status === 'unsupported' || element.status === 'partially-supported') {
          gaps.push({
            id: `gap-${issue.id}-${path.id}-${element.id}`,
            kind: 'missing-evidence',
            message: `【${issue.question}】${element.title}：缺少 ${element.missingEvidenceIds.join('、') || '有效证据'}；请向当事人补充合同附件、原始凭证、沟通记录或其他可核验材料。`,
            evidenceIds: element.missingEvidenceIds,
          });
        }
        if (element.counterEvidenceIds.length) {
          gaps.push({
            id: `rebuttal-${issue.id}-${path.id}-${element.id}`,
            kind: 'rebuttal',
            message: `【${issue.question}】${element.title}：存在相反或未经复核证据，需在请求和答辩中正面回应。`,
            evidenceIds: element.counterEvidenceIds,
          });
        }
      }
    }
  }
  for (const item of evidenceIssues) {
    gaps.push({
      id: `source-${item.evidenceId}-${item.code}`,
      kind: item.code.startsWith('recording') || item.code === 'edit-history-missing' ? 'recording' : 'source-verification',
      message: `${item.evidenceId}：${item.message}。`,
      evidenceIds: [item.evidenceId],
    });
  }
  return {
    issues: analyzedIssues,
    evidenceIssues,
    gaps: [...new Map(gaps.map((gap) => [gap.id, gap])).values()],
    disclaimer: '本结果仅按所供材料和确定性规则形成，不构成法律意见或裁判预测；构成要件、证明责任和证据能力须由律师复核。',
  };
}

export function analysisToMarkdown(analysis: CaseAnalysis): string {
  const lines = ['# 争议焦点与证据链分析', '', `> ${analysis.disclaimer}`, ''];
  for (const issue of analysis.issues) {
    lines.push(`## ${issue.question}`, '', `- 原告主张：${issue.positions.claimant}`, `- 被告主张：${issue.positions.respondent}`, '');
    for (const path of issue.paths) {
      lines.push(`### ${path.name}（${path.status}）`, '', path.position, '');
      for (const element of path.elements) {
        lines.push(`#### ${element.title}`, '', `- 法律依据：${element.rule}`, `- 证明责任：${element.burdenHolder}`, `- 待证事实：${element.factsToProve.join('；')}`, `- 支持状态：${element.status}`, `- 说明：${element.explanation}`, `- 支持证据：${element.supportingEvidenceIds.join('、') || '无'}`, `- 缺失证据：${element.missingEvidenceIds.join('、') || '无'}`, `- 相反/待复核证据：${element.counterEvidenceIds.join('、') || '无'}`, '');
      }
    }
  }
  if (analysis.gaps.length) {
    lines.push('## 补材与复核清单', '');
    for (const gap of analysis.gaps) lines.push(`- ${gap.message}`);
  }
  return lines.join('\n');
}

export const LEGAL_PRO_DEMO_ISSUES: CaseIssue[] = [{
  id: 'issue-quality',
  question: '设备质量异议是否成立，买方能否要求维修、减价或解除合同？',
  positions: {
    claimant: '买方主张设备不符合合同技术标准，要求维修、减价并赔偿合理维权费用。',
    respondent: '卖方主张设备经过验收，买方使用不当且未及时提出异议。',
  },
  relatedFactIds: ['fact-contract', 'fact-quality-objection', 'fact-repair'],
  paths: [{
    id: 'quality-remedies',
    name: '质量救济路径',
    party: 'claimant',
    position: '依据合同质量条款及实际修复情况，审查维修、减价与解除的条件。',
    elements: [{
      id: 'quality-proof',
      title: '质量不符合约定及有效异议',
      rule: '以合同技术标准、验收记录和有效质量异议材料为依据，不直接推定法院认定。',
      burdenHolder: '主张质量异议的一方',
      factsToProve: ['合同约定的技术标准', '设备实际质量状况', '买方在合理期间内提出异议'],
      requiredEvidenceIds: ['evidence-contract', 'evidence-call'],
    }],
  }, {
    id: 'seller-performance',
    name: '卖方继续履行与使用抗辩',
    party: 'respondent',
    position: '卖方主张已完成交付验收，买方使用方式导致故障。',
    elements: [{
      id: 'acceptance-proof',
      title: '验收完成与故障归因',
      rule: '需要交付验收材料及故障归因证据，单方陈述不足以排除质量责任。',
      burdenHolder: '提出验收及使用抗辩的一方',
      factsToProve: ['交付及验收事实', '故障系不当使用而非设备质量问题'],
      requiredEvidenceIds: ['evidence-acceptance'],
      counterEvidenceIds: ['evidence-call'],
    }],
  }],
}];

export const LEGAL_PRO_DEMO_EVIDENCE: EvidenceItem[] = [
  {
    id: 'evidence-contract', factId: 'fact-contract', kind: 'original', status: 'verified', support: 'direct',
    source: { path: 'matters/设备采购/采购合同.pdf', ref: '第4页第2条、第7页第9条', excerpt: '设备应符合额定功率及连续运行技术标准，异议应在交付后合理期间内提出。' },
    formedAt: '2026-03-01', acquiredAt: '2026-03-01', purpose: '证明技术标准与异议约定', fileHash: 'contract-sha256-demo', authenticity: 'verified', legality: 'clear',
  },
  {
    id: 'evidence-call', factId: 'fact-quality-objection', kind: 'recording', status: 'verified', support: 'direct',
    source: { path: 'matters/设备采购/录音16.m4a', ref: '00:03:18-00:04:02', excerpt: '买方于2026年4月5日明确提出设备存在连续停机及无法达到约定功率的问题。' },
    formedAt: '2026-04-05', acquiredAt: '2026-04-06', purpose: '证明首次质量异议日期及内容', fileHash: 'recording16-sha256-demo', transcriptVersion: '转写v3-人工复核版', speakerConfidence: 0.92,
    editHistory: [{ at: '2026-04-06T10:00:00Z', author: 'local-user', note: '复核说话人和质量异议原文' }],
  },
  {
    id: 'evidence-acceptance', factId: 'fact-repair', kind: 'copy', status: 'alleged', support: 'weak',
    source: { path: 'matters/设备采购/验收单截图.jpg', ref: '截图第1张', excerpt: '验收单仅显示设备到场，未见性能测试记录。' },
    formedAt: '2026-03-20', acquiredAt: '2026-03-21', purpose: '卖方主张验收完成', authenticity: 'unverified', legality: 'review',
  },
];
