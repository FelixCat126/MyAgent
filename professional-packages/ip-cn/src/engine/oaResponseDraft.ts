import { extractTechnicalTokens } from './textTokens';

export type OaRejectionArticle = 'A22.2' | 'A22.3' | 'A26.3' | 'A26.4' | 'A31.1' | 'A2.2' | 'A33';

export interface OaExaminerRejection {
  id: string;
  article: OaRejectionArticle;
  targetClaims: number[];
  citedDocs?: string[];
  examinerReasoning: string;
  proposedArgument: string;
  amendmentAction?: 'none' | 'merge-dependent' | 'narrow-feature' | 'clarify' | 'delete';
  addedFeatureText?: string;
  specificationBasisRef?: string;
}

export interface OaResponseInput {
  applicationNumber: string;
  applicationTitle: string;
  officeActionRound: string;
  originalSpecificationText: string;
  originalClaims: Array<{ claimNumber: number; text: string }>;
  amendedClaims: Array<{ claimNumber: number; text: string }>;
  rejections: OaExaminerRejection[];
}

export interface Article33CheckItem {
  claimNumber: number;
  addedTokens: string[];
  supportedInOriginal: string[];
  unsupportedTokens: string[];
  status: 'compliant' | 'out-of-scope-risk';
  warning?: string;
}

export interface ClaimDiffRow {
  claimNumber: number;
  changeType: 'unchanged' | 'amended' | 'added' | 'deleted';
  beforeText: string;
  afterText: string;
}

export interface OaResponseResult {
  schemaVersion: 1;
  applicationNumber: string;
  applicationTitle: string;
  officeActionRound: string;
  article33Passed: boolean;
  article33Checks: Article33CheckItem[];
  estoppelWarnings: string[];
  claimDiffTable: ClaimDiffRow[];
  opinionStatementMarkdown: string;
  disclaimer: string;
}

const ARTICLE_LABELS: Record<OaRejectionArticle, string> = {
  'A22.2': '《专利法》第22条第2款（新颖性）',
  'A22.3': '《专利法》第22条第3款（创造性）',
  'A26.3': '《专利法》第26条第3款（充分公开）',
  'A26.4': '《专利法》第26条第4款（清楚/简要/以说明书为依据）',
  'A31.1': '《专利法》第31条第1款（单一性）',
  'A2.2': '《专利法》第2条第2款（技术方案客体）',
  'A33': '《专利法》第33条（修改超范围）',
};

export function generateOaResponse(input: OaResponseInput): OaResponseResult {
  if (!String(input.applicationNumber ?? '').trim()) {
    throw new Error('OA 答复必须提供专利申请号（applicationNumber）');
  }
  if (!Array.isArray(input.rejections) || input.rejections.length === 0) {
    throw new Error('OA 答复必须提供至少 1 项审查意见驳回要点（rejections）');
  }

  const originalCorpus = [
    input.originalSpecificationText ?? '',
    ...input.originalClaims.map((c) => c.text),
  ].join('\n');

  // 1. Build claim diff table
  const origMap = new Map(input.originalClaims.map((c) => [c.claimNumber, c.text]));
  const amendMap = new Map(input.amendedClaims.map((c) => [c.claimNumber, c.text]));
  const allNumbers = Array.from(new Set([...origMap.keys(), ...amendMap.keys()])).sort((a, b) => a - b);

  const claimDiffTable: ClaimDiffRow[] = allNumbers.map((num) => {
    const beforeText = origMap.get(num) ?? '';
    const afterText = amendMap.get(num) ?? '';
    let changeType: ClaimDiffRow['changeType'] = 'unchanged';
    if (!beforeText && afterText) changeType = 'added';
    else if (beforeText && !afterText) changeType = 'deleted';
    else if (beforeText.trim() !== afterText.trim()) changeType = 'amended';
    return { claimNumber: num, changeType, beforeText, afterText };
  });

  // 2. Article 33 Out-of-Scope Check on newly added tokens in amended/added claims
  const article33Checks: Article33CheckItem[] = [];
  for (const row of claimDiffTable) {
    if (row.changeType !== 'amended' && row.changeType !== 'added') continue;
    const beforeTokens = new Set(extractTechnicalTokens(row.beforeText));
    const afterTokens = extractTechnicalTokens(row.afterText);
    const addedTokens = afterTokens.filter((t) => !beforeTokens.has(t));
    const supportedInOriginal: string[] = [];
    const unsupportedTokens: string[] = [];
    for (const tok of addedTokens) {
      if (originalCorpus.includes(tok)) supportedInOriginal.push(tok);
      else unsupportedTokens.push(tok);
    }
    const status: Article33CheckItem['status'] = unsupportedTokens.length > 0 ? 'out-of-scope-risk' : 'compliant';
    article33Checks.push({
      claimNumber: row.claimNumber,
      addedTokens,
      supportedInOriginal,
      unsupportedTokens,
      status,
      ...(status === 'out-of-scope-risk'
        ? { warning: `《专利法》第33条超范围预警：权利要求 ${row.claimNumber} 新增技术特征【${unsupportedTokens.join('、')}】在原说明书及原权利要求书中未检索到明确记载，请核对原文或改用原申请文件记载的上位/原词表述。` }
        : {}),
    });
  }

  // Also check explicit addedFeatureText in rejections
  for (const rej of input.rejections) {
    if (!rej.addedFeatureText?.trim()) continue;
    const tokens = extractTechnicalTokens(rej.addedFeatureText);
    const unsupported = tokens.filter((t) => !originalCorpus.includes(t));
    if (unsupported.length > 0) {
      const targetNo = rej.targetClaims[0] ?? 1;
      if (!article33Checks.some((c) => c.claimNumber === targetNo && c.status === 'out-of-scope-risk')) {
        article33Checks.push({
          claimNumber: targetNo,
          addedTokens: tokens,
          supportedInOriginal: tokens.filter((t) => originalCorpus.includes(t)),
          unsupportedTokens: unsupported,
          status: 'out-of-scope-risk',
          warning: `《专利法》第33条超范围预警：针对驳回点 ${rej.id} 拟补充的特征【${unsupported.join('、')}】未见于原说明书/原权利要求书。`,
        });
      }
    }
  }

  const article33Passed = article33Checks.every((c) => c.status === 'compliant');

  // 3. Prosecution History Estoppel warnings (禁止反悔原则)
  const estoppelWarnings: string[] = [];
  for (const rej of input.rejections) {
    if (
      (rej.article === 'A22.2' || rej.article === 'A22.3')
      && (rej.amendmentAction === 'merge-dependent' || rej.amendmentAction === 'narrow-feature' || rej.amendmentAction === 'delete')
    ) {
      estoppelWarnings.push(
        `【禁止反悔原则提示】针对权利要求 ${rej.targetClaims.join('、')} 的 ${ARTICLE_LABELS[rej.article]} 采取了限缩性修改（${rej.amendmentAction}）。依据《最高法专利侵权解释（一）》第6条，未来侵权诉讼中对本次限缩所放弃的技术方案原则上不得再主张等同侵权，请确认修改幅度为克服驳回所需的最小限缩。`,
      );
    }
  }

  // 4. Render formal CNIPA 意见陈述书 Markdown
  const lines: string[] = [
    `# 意见陈述书（${input.officeActionRound}答复草稿）`,
    '',
    `- **申请号**：${input.applicationNumber}`,
    `- **发明/实用新型名称**：${input.applicationTitle}`,
    `- **《专利法》第33条修改超范围自检**：${article33Passed ? '通过（新增修改特征均已在原申请文件中找到文字记载）' : '存在超范围风险（提交前必须修正）'}`,
    '',
    '尊敬的审查员：',
    '',
    `针对国家知识产权局于本次发出的${input.officeActionRound}，申请人认真研究了审查意见及对比文件，对权利要求书进行了如下修改并陈述意见：`,
    '',
    '## 一、修改说明及《专利法》第33条合规依据',
  ];

  const modifiedRows = claimDiffTable.filter((r) => r.changeType !== 'unchanged');
  if (modifiedRows.length === 0) {
    lines.push('本次答复未对权利要求书作实质性修改，仅针对审查意见陈述争辩理由。');
  } else {
    for (const row of modifiedRows) {
      const a33 = article33Checks.find((c) => c.claimNumber === row.claimNumber);
      lines.push(`- 权利要求 ${row.claimNumber}（${row.changeType}）：${a33?.status === 'compliant' ? '修改依据来源于原说明书及原权利要求书，符合《专利法》第33条规定。' : a33?.warning ?? '请补充原说明书页/段号依据。'}`);
    }
  }

  lines.push('', '## 二、逐条意见陈述');
  input.rejections.forEach((rej, idx) => {
    lines.push(
      '',
      `### （${idx + 1}）关于权利要求 ${rej.targetClaims.join('、')} 的 ${ARTICLE_LABELS[rej.article]}`,
      `- **审查员意见摘要**：${rej.examinerReasoning}`,
      ...(rej.citedDocs && rej.citedDocs.length > 0 ? [`- **涉及对比文件**：${rej.citedDocs.join('、')}`] : []),
      ...(rej.specificationBasisRef ? [`- **修改依据定位**：${rej.specificationBasisRef}`] : []),
      `- **申请人陈述理由**：${rej.proposedArgument}`,
    );
  });

  if (estoppelWarnings.length > 0) {
    lines.push('', '## 三、禁止反悔原则与保护范围风控提示（内部审阅，提交前删除）');
    for (const w of estoppelWarnings) lines.push(`- ${w}`);
  }

  lines.push('', '## 四、权利要求修改对照表', '| 权项 | 变更类型 | 修改前 | 修改后 |', '|------|----------|--------|--------|');
  for (const r of claimDiffTable) {
    lines.push(`| ${r.claimNumber} | ${r.changeType} | ${r.beforeText || '-'} | ${r.afterText || '（已删除）'} |`);
  }

  lines.push(
    '',
    '综上所述，修改后的权利要求书具备新颖性、创造性且符合《专利法》及其实施细则的全部规定，恳请审查员在修改文本的基础上早日授予专利权。',
  );

  return {
    schemaVersion: 1,
    applicationNumber: input.applicationNumber,
    applicationTitle: input.applicationTitle,
    officeActionRound: input.officeActionRound,
    article33Passed,
    article33Checks,
    estoppelWarnings,
    claimDiffTable,
    opinionStatementMarkdown: lines.join('\n'),
    disclaimer: '本意见陈述书与第33条超范围自检草稿仅供专利代理师与申请人内部复核定稿，不构成正式法律意见或授权保证。',
  };
}
