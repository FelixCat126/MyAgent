import { Document, Footer, Header, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';
import { analysisToMarkdown, buildCaseAnalysis } from './analysis';
import { lossToMarkdown } from './calculation';
import type { DraftInput, DraftIssue, LegalDraft, LegalWorkPackage } from './types';

function sourceRef(index: number, item: DraftInput['evidence'][number]): string {
  return `[证据${index + 1}] ${item.source.ref}，${item.source.path}`;
}

function factsAndPositions(input: DraftInput): string {
  return input.issues.map((issue) => `争议焦点：${issue.question}\n原告方观点：${issue.positions.claimant}\n被告方观点：${issue.positions.respondent}`).join('\n\n');
}

function evidenceText(input: DraftInput): string {
  return input.evidence.map((item, index) => `${sourceRef(index, item)}：${item.source.excerpt}（证明目的：${item.purpose || item.factId}）`).join('\n');
}

function authorityText(input: DraftInput): string {
  return (input.authorities ?? []).map((authority) => `${authority.law}${authority.article}：“${authority.quotedText}”（${authority.sourceUri}，${authority.status}）`).join('\n');
}

function claimsText(input: DraftInput): string {
  if (!input.loss) return '【诉讼请求及金额待核查】';
  return `1. 请求判令被告赔偿各项损失暂计 ${input.loss.total} ${input.loss.currency}（具体构成以所附计算明细为准）；\n2. 请求判令被告承担本案诉讼费用。`;
}

function draftContent(input: DraftInput): { title: string; content: string } {
  const claims = claimsText(input);
  const facts = factsAndPositions(input);
  const evidence = evidenceText(input);
  const authorities = authorityText(input);
  const court = input.court?.trim() || '【管辖法院待核查】';
  switch (input.kind) {
    case 'civil-complaint':
      return {
        title: '民事起诉状',
        content: `民事起诉状\n\n原告：${input.claimant}\n被告：${input.respondent}\n\n诉讼请求：\n${claims}\n\n事实与理由：\n${facts}\n\n法律依据（核查状态随文保留）：\n${authorities || '【待补充官方法律依据】'}\n\n证据及来源：\n${evidence || '【待补充证据】'}\n\n此致\n${court}\n\n具状人：【待签署】\n日期：【待填写】\n\n附：主体、管辖、时效、诉讼请求金额、证据编号及法条均须律师复核。`,
      };
    case 'defense':
      return {
        title: '民事答辩状',
        content: `民事答辩状\n\n答辩人：${input.respondent}\n被答辩人：${input.claimant}\n\n答辩意见：\n${input.issues.map((issue) => `就“${issue.question}”，答辩意见为：${issue.positions.respondent}`).join('\n')}\n\n对原告诉讼请求的意见：\n${claims}\n\n事实与理由：\n${facts}\n\n证据及质证线索：\n${evidence || '【待补充证据】'}\n\n此致\n${court}\n\n答辩人：【待签署】\n日期：【待填写】`,
      };
    case 'agency-statement':
      return {
        title: '代理词',
        content: `代理词\n\n审判长、审判员：\n\n代理人就 ${input.matterName} 一案，依据现有材料发表如下代理意见：\n\n一、双方主张与争议焦点\n${facts}\n\n二、构成要件与证明责任\n${input.issues.flatMap((issue) => issue.paths.flatMap((path) => path.elements.map((element) => `${element.title}：${element.rule}；证明责任：${element.burdenHolder}；待证事实：${element.factsToProve.join('；')}`))).join('\n')}\n\n三、证据与法律依据\n${evidence || '【待补充证据】'}\n${authorities || '【待补充官方法律依据】'}\n\n四、诉讼请求及损失计算\n${claims}\n\n以上意见仅供法庭参考，最终代理意见以承办律师审核签发版本为准。`,
      };
    case 'evidence-list':
      return {
        title: '证据清单',
        content: `证据清单\n\n案件：${input.matterName}\n提交方：【待填写】\n\n${evidence || '【待补充证据】'}\n\n说明：每份证据均应核对原件、形成时间、取得方式、证明目的及证据编号；未经复核材料不得直接作为确定事实依据。`,
      };
    case 'cross-examination':
      return {
        title: '质证意见',
        content: `质证意见\n\n案件：${input.matterName}\n\n${input.evidence.map((item, index) => `${sourceRef(index, item)}\n一、真实性：${item.authenticity ?? '待核查'}；文件哈希：${item.fileHash || '未固定'}；转写版本：${item.transcriptVersion || '不适用或未提供'}。\n二、关联性：${item.support}，证明目的：${item.purpose || item.factId}。\n三、合法性：${item.legality ?? '待核查'}；取得时间：${item.acquiredAt || '未提供'}。\n四、证明力：${item.status === 'verified' ? '已经人工复核，但仍需结合全案证据判断' : '未经复核或存在相反材料，不宜单独作为确定事实依据'}。\n五、原文：${item.source.excerpt}`).join('\n\n') || '【待补充证据】'}\n\n复核要求：对录音及电子数据应同时审查原始载体、形成过程、完整性和转写修订记录。`,
      };
    case 'preservation':
      return {
        title: '证据保全申请书',
        content: `证据保全申请书\n\n申请人：${input.claimant}\n被申请保全证据所在案件：${input.matterName}\n\n申请事项：申请对以下证据采取保全措施：\n${evidence || '【待明确保全对象】'}\n\n事实与理由：\n${facts}\n\n保全必要性及紧迫性：【请结合证据易灭失、难以取得或后续难以复原的具体情况补充】\n\n拟保全方式：【公证保全/诉讼保全/其他，由律师核查】\n\n此致\n${court}\n\n申请人：【待签署】\n日期：【待填写】`,
      };
    case 'investigation':
      return {
        title: '调查取证申请书',
        content: `调查取证申请书\n\n申请人：${input.claimant}\n被申请调查事项所属案件：${input.matterName}\n\n申请调查收集的证据：\n${buildCaseAnalysis(input.issues, input.evidence).gaps.filter((gap) => gap.kind === 'missing-evidence').flatMap((gap) => gap.evidenceIds).join('、') || '【待明确需要调查的证据】'}\n\n拟证明事实：\n${facts}\n\n申请人无法自行取得的理由：【请说明证据由对方、第三方或有关机关掌握，以及自行调取不能的具体原因】\n\n此致\n${court}\n\n申请人：【待签署】\n日期：【待填写】`,
      };
    case 'memo':
      return {
        title: '律师诉前工作底稿',
        content: `${analysisToMarkdown(buildCaseAnalysis(input.issues, input.evidence))}\n\n${input.loss ? lossToMarkdown(input.loss) : '## 损失计算\n\n【待补充损失项目及证据】'}\n\n## 法律依据\n${authorities || '【待补充官方法律依据】'}\n\n## 文书复核清单\n- [ ] 当事人及送达信息已核验\n- [ ] 管辖、时效和程序期限已复核\n- [ ] 每项诉讼请求均有构成要件与证据对应\n- [ ] 相反证据与不利事实已正面分析\n- [ ] 金额计算与证据逐项对应\n- [ ] 承办律师已审核签发`,
      };
  }
}

export function evaluateDraft(input: DraftInput): DraftIssue[] {
  const issues: DraftIssue[] = [];
  if (!input.claimant.trim()) issues.push({ code: 'missing-party', message: '原告/申请人身份信息缺失', severity: 'error' });
  if (!input.respondent.trim()) issues.push({ code: 'missing-party', message: '被告/相对方身份信息缺失', severity: 'error' });
  if (!input.court?.trim()) issues.push({ code: 'missing-court', message: '管辖法院仍为占位符，必须人工核查', severity: 'review' });
  if (input.claimedAmount && input.loss && input.claimedAmount.replace(/[,，\s]/g, '') !== input.loss.total) issues.push({ code: 'amount-mismatch', message: `诉讼请求金额 ${input.claimedAmount} 与计算明细 ${input.loss.total} 不一致`, severity: 'error' });
  for (const warning of input.loss?.warnings ?? []) issues.push({ code: 'unsupported-amount', message: warning, severity: 'review' });
  for (const authority of input.authorities ?? []) {
    if (authority.status === 'invalid') issues.push({ code: 'invalid-authority', message: `${authority.law}${authority.article}：${authority.error || '依据无效或已失效'}`, severity: 'error' });
    else if (authority.status !== 'official-verified') issues.push({ code: 'unverified-authority', message: `${authority.law}${authority.article} 尚未完成官方在线核验`, severity: 'review' });
  }
  for (const item of input.evidence) {
    if (!item.source.path.trim() || !item.source.excerpt.trim()) issues.push({ code: 'missing-evidence-source', message: `${item.id} 缺少来源路径或原文摘录`, severity: 'error' });
    if (item.status !== 'verified') issues.push({ code: 'unverified-fact', message: `${item.id} 尚未人工复核，不能写成确定事实`, severity: 'review' });
  }
  if (!input.evidence.length) issues.push({ code: 'placeholder-review', message: '尚未提供证据，文书只能作为占位草稿', severity: 'review' });
  return issues;
}

export function generateLegalDraft(input: DraftInput): LegalDraft {
  if (!input.matterName.trim()) throw new Error('案件名称不能为空');
  const draft = draftContent(input);
  return { id: `${input.kind}-${input.matterName}`, kind: input.kind, title: draft.title, content: draft.content, issues: evaluateDraft(input) };
}

export function createLegalWorkPackage(input: DraftInput): LegalWorkPackage {
  const draft = generateLegalDraft(input);
  const qa = draft.issues.length ? `\n\n## 导出前 QA\n${draft.issues.map((issue) => `- [${issue.severity === 'error' ? '错误' : '待复核'}] ${issue.message}`).join('\n')}` : '\n\n## 导出前 QA\n未发现当前规则覆盖的错误，仍须承办律师复核。';
  return { draft, json: JSON.stringify({ matterName: input.matterName, kind: input.kind, draft }, null, 2), markdown: `${draft.content}${qa}` };
}

function paragraph(text: string): Paragraph {
  return new Paragraph({ children: [new TextRun({ text: text || ' ', font: 'SimSun', size: 24 })], spacing: { line: 312, after: 120 } });
}

export async function legalDraftToDocxBuffer(input: DraftInput): Promise<Uint8Array> {
  const work = createLegalWorkPackage(input);
  const children: Array<Paragraph | Table> = [new Paragraph({
    heading: HeadingLevel.TITLE,
    children: [new TextRun({ text: work.draft.title, font: 'SimHei', bold: true, size: 36 })],
  })];
  if (input.kind === 'evidence-list' && input.evidence.length) {
    const row = (cells: string[], header = false) => new TableRow({ children: cells.map((cell) => new TableCell({ children: [new Paragraph({ children: [new TextRun({ text: cell, font: 'SimSun', size: 22, bold: header })] })] })) });
    children.push(new Table({
      width: { size: 100, type: WidthType.PERCENTAGE },
      rows: [row(['序号', '证据及来源', '证明目的'], true), ...input.evidence.map((item, index) => row([String(index + 1), `${item.source.excerpt}\n${item.source.ref}，${item.source.path}`, item.purpose || item.factId]))],
    }));
  } else {
    for (const line of work.markdown.split('\n')) children.push(paragraph(line));
  }
  if (input.kind === 'evidence-list' && work.draft.issues.length) for (const line of work.markdown.split('\n').slice(4)) children.push(paragraph(line));
  const document = new Document({
    creator: 'MyAgent LegalPro',
    lastModifiedBy: 'MyAgent LegalPro',
    title: work.draft.title,
    description: '来源约束的法律工作底稿，不构成自动法律意见。',
    styles: { default: { document: { run: { font: 'SimSun', size: 24 }, paragraph: { spacing: { line: 312 } } } } },
    sections: [{
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 } } },
      headers: { default: new Header({ children: [new Paragraph({ children: [new TextRun({ text: `${input.matterName} · 法律工作底稿`, font: 'SimHei', size: 18 })] })] }) },
      footers: { default: new Footer({ children: [new Paragraph({ children: [new TextRun({ text: '事实、证据、法条和金额均须承办律师复核', font: 'SimSun', size: 18 })] })] }) },
      children,
    }],
  });
  return Packer.toBuffer(document);
}
