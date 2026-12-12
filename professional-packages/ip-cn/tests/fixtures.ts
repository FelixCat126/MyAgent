import type { IpTrademarkInput, IpWorkInput } from '../api';
import type { IpSourceRef, PatentAmendmentVersionInput, PatentClaimChartInput, PatentRestorationInput, TrademarkSign } from '../src/engine/types';

export const source: IpSourceRef = {
  id: 'SOURCE-1',
  quality: 'verified-copy',
  title: '核验副本',
  uri: 'file:///matters/source-1.pdf',
  locator: '第1页第1段',
  excerpt: '一种装置，包括壳体；设置于壳体内的传感器。',
  sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  mimeType: 'application/pdf',
  capturedAt: '2026-01-01T00:00:00Z',
};

export function patentInput(): PatentClaimChartInput {
  return {
    patentId: 'CN-TEST-1',
    claims: [{
      id: 'claim-1', patentId: 'CN-TEST-1', claimNumber: '1', kind: 'independent',
      text: '一种装置，包括壳体；设置于壳体内的传感器。', source, revision: 1,
      confirmation: { status: 'confirmed', subjectRevision: 1, reviewer: '测试复核员', decidedAt: '2026-01-02T00:00:00Z' },
    }],
    selectedClaimId: 'claim-1',
    materials: [{
      id: 'material-1', text: '产品包括设置于壳体内的传感器。另有附加支架。',
      source: { ...source, id: 'SOURCE-2', locator: '说明书第2段', excerpt: '设置于壳体内的传感器。' }, revision: 1,
    }],
    normalization: 'none',
  };
}

export function patentProcedureInput(): PatentClaimChartInput {
  const base = patentInput();
  const independent = base.claims[0];
  const dependentSource = { ...source, id: 'SOURCE-1', locator: '权利要求书第2项', excerpt: '根据权利要求1所述的装置，还包括无线模块。' };
  return {
    ...base,
    claims: [
      { ...independent, text: '一种装置，包括壳体；设置于壳体内的传感器。' },
      {
        id: 'claim-2', patentId: base.patentId, claimNumber: '2', kind: 'dependent',
        text: '根据权利要求1所述的装置，还包括无线模块。', references: ['1'], source: dependentSource, revision: 1,
        confirmation: { status: 'confirmed', subjectRevision: 1, reviewer: 'TEST-ONLY-复核员' },
      },
    ],
    materials: [{
      id: 'material-1',
      text: '一种装置，包括壳体；设置于壳体内的传感器。根据权利要求1所述的装置，还包括无线模块。',
      source: { ...source, id: 'SOURCE-2', locator: '证据文本全文', excerpt: '传感器与无线模块' }, revision: 1,
    }],
    procedure: {
      mode: 'invalidity', caseId: 'TEST-ONLY-INVALIDITY-1', referenceDate: '2022-01-01',
      claimCombinations: [{ id: 'combo-1', citedClaimIds: ['claim-2'], note: '合并权利要求2及其引用的权利要求1特征' }],
      claimConstructions: [{
        id: 'construction-1', term: '传感器', featureIds: ['claim-1:element:1'],
        interpretations: [
          { side: 'invalidity-requester', text: '请求人解释为包括接触式传感器。', sourceRefs: [{ sourceId: 'SOURCE-2', locator: '请求书第2页第3段', excerpt: '包括接触式传感器' }] },
          { side: 'patentee', text: '专利权人解释为不限于接触式传感器。', sourceRefs: [{ sourceId: 'SOURCE-1', locator: '说明书第[0012]段', excerpt: '传感器不限类型' }] },
        ],
      }],
      issues: [{
        id: 'issue-1', title: '权利要求2的无线模块特征', combinationId: 'combo-1', constructionIds: ['construction-1'],
        featureMappings: [{
          id: 'mapping-1', featureId: 'claim-2:element:0', content: '人工录入：证据文字与反证文字分别保留，不作自动认定。',
          evidenceIds: ['evidence-1'], counterEvidenceIds: ['counter-1'],
        }],
      }],
      evidence: [
        {
          id: 'evidence-1', side: 'evidence', title: 'TEST-ONLY 引证文本', content: '公开无线模块的引证内容', decisive: true,
          sourceRefs: [{ sourceId: 'SOURCE-2', locator: '引证文本第2页[0021]', excerpt: '无线模块' }],
          publicationDate: '2020-01-01', availability: { status: 'available', reason: '已核对冻结原件', checkedAt: '2026-01-02T00:00:00Z' },
        },
        {
          id: 'counter-1', side: 'counter-evidence', title: 'TEST-ONLY 反证文本', content: '专利权人提交的反证内容', decisive: false,
          sourceRefs: [{ sourceId: 'SOURCE-2', locator: '反证文本第3页[0030]', excerpt: '不同模块结构' }],
          publicationDate: '2021-06', availability: { status: 'available', reason: '已核对冻结副本' },
        },
      ],
      invalidityGrounds: [{
        id: 'ground-1', issueId: 'issue-1', category: 'novelty', statement: '请求人提出的新颖性理由原文，仅供答复复核。',
        sourceRefs: [{ sourceId: 'SOURCE-2', locator: '无效请求书第4页', excerpt: '新颖性理由' }],
      }],
      responseOpinions: [{
        id: 'opinion-1', issueId: 'issue-1', text: '人工答复意见：双方解释与逐项映射需结合反证复核。',
        sourceRefs: [{ sourceId: 'SOURCE-1', locator: '答复底稿第1段', excerpt: '人工答复意见' }], amendmentIds: ['amendment-1'],
      }],
      amendments: [{
        id: 'amendment-1', claimId: 'claim-2', basisClaimIds: ['claim-1', 'claim-2'],
        amendedText: '根据权利要求1所述的装置，还包括无线模块，所述无线模块设置于壳体内。', reason: '人工提出的限缩方案，未作可修改性判断。',
        sourceRefs: [{ sourceId: 'SOURCE-1', locator: '权利要求1-2及说明书[0012]', excerpt: '修改依据原文' }],
      }],
      proceduralDeadlines: [{
        id: 'deadline-1', title: 'TEST-ONLY 答复期限', dueAt: '2026-12-31', status: 'pending',
        sourceRefs: [{ sourceId: 'SOURCE-1', locator: '通知书首页期限栏', excerpt: '答复期限' }], note: '不读取当前时钟，不推断是否逾期。',
      }],
    },
  };
}

export function patentRestorationRecord(outcome: PatentRestorationInput['outcome'] = 'pending'): PatentRestorationInput {
  return {
    outcome, requestedAt: '2027-01-10', requestDueAt: '2027-01-20',
    ...(outcome === 'pending' ? {} : { outcomeAt: '2027-01-15' }),
    sourceRefs: [{ sourceId: 'SOURCE-1', locator: '恢复权利请求及结果通知书首页', excerpt: '人工提供的恢复程序记录' }],
    receiptReference: `TEST-ONLY-RESTORATION-${outcome.toUpperCase()}`,
    note: '仅记录人工提供的恢复事实，不推断官方受理或实体结果。',
  };
}

export function patentRestorationInput(outcome: PatentRestorationInput['outcome'] = 'pending'): PatentClaimChartInput {
  const input = patentProcedureInput();
  input.procedure!.proceduralDeadlines = [{
    ...input.procedure!.proceduralDeadlines[0], status: 'missed', restoration: patentRestorationRecord(outcome),
  }];
  return input;
}

export function patentAmendmentVersion(id = 'version-a', contentRevision = 1): PatentAmendmentVersionInput {
  const base = patentProcedureInput();
  const independent = base.claims[0];
  const dependent = base.claims[1];
  const confirmation = {
    status: 'confirmed' as const,
    subjectRevision: contentRevision,
    reviewer: 'TEST-ONLY-BASIS-LOCATOR',
    decidedAt: '2026-02-01T00:00:00Z',
    note: '仅人工定位修改依据，不判断可修改性。',
  };
  const basis = (locator: string, excerpt: string) => ({
    sourceRefs: [{ sourceId: 'SOURCE-1', locator, excerpt }], confirmation: { ...confirmation },
  });
  return {
    id,
    title: id === 'version-a' ? 'TEST-ONLY 壳体内限缩版本' : 'TEST-ONLY 备选限缩版本',
    claims: [
      {
        id: independent.id, patentId: independent.patentId, claimNumber: independent.claimNumber,
        kind: independent.kind, text: independent.text, references: [...(independent.references ?? [])], source: independent.source,
      },
      {
        id: dependent.id, patentId: dependent.patentId, claimNumber: dependent.claimNumber, kind: dependent.kind,
        text: id === 'version-a'
          ? '根据权利要求1所述的装置，还包括无线模块；所述无线模块设置于壳体内。'
          : '根据权利要求1所述的装置，还包括无线模块；所述无线模块固定于壳体。',
        references: ['1'], source: dependent.source,
      },
    ],
    featureChanges: [
      {
        id: 'change-modified', claimId: 'claim-2', change: 'modified',
        originalElementId: 'claim-2:element:0', candidateElementId: 'claim-2:element:0',
        basis: basis('权利要求2及说明书[0012]', '无线模块与壳体的原始记载'),
        evidenceIds: ['evidence-1'], counterEvidenceIds: ['counter-1'], note: '人工逐项修改归类。',
      },
      {
        id: 'change-added', claimId: 'claim-2', change: 'added',
        candidateElementId: 'claim-2:element:1',
        basis: basis('说明书[0012]第2句', id === 'version-a' ? '无线模块设置于壳体内' : '无线模块固定于壳体'),
        evidenceIds: ['evidence-1'], counterEvidenceIds: ['counter-1'], note: '新增特征有人工依据定位。',
      },
    ],
    opinionClassifications: [
      { opinionId: 'opinion-1', claimSet: 'original', claimId: 'claim-1', disposition: 'retained', rationale: '人工认为原独立权项相关意见保留。' },
      { opinionId: 'opinion-1', claimSet: 'original', claimId: 'claim-2', disposition: 'revise-required', rationale: '原从属权项修改后需重核该意见。' },
      { opinionId: 'opinion-1', claimSet: 'candidate', claimId: 'claim-1', disposition: 'retained', rationale: '候选独立权项原文未变，人工保留该意见。' },
      { opinionId: 'opinion-1', claimSet: 'candidate', claimId: 'claim-2', disposition: 'revise-required', rationale: '候选从属权项新增内容需重核该意见及反证。' },
    ],
  };
}

export function patentAmendmentVersionsInput(): PatentClaimChartInput {
  const input = patentProcedureInput();
  input.procedure!.amendmentVersions = [patentAmendmentVersion('version-a'), patentAmendmentVersion('version-b')];
  return input;
}

function sign(id: string, text: string, imageSourceId?: string): TrademarkSign {
  const signSource = { ...source, id: `${id}-source` };
  return {
    id,
    text,
    ...(imageSourceId ? {
      image: {
        uri: `file:///matters/${imageSourceId}.png`, mimeType: 'image/png' as const,
        width: 1, height: 1, byteLength: 68,
        sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        source: { ...source, id: imageSourceId, mimeType: 'image/png' },
      },
    } : {}),
    goods: [{
      id: `${id}-goods`, description: '广告宣传；商业管理辅助', classNumber: 35,
      classificationVersion: 'NCL-12-2026', sources: [signSource],
    }],
    sources: [signSource], revision: 1,
    review: { status: 'confirmed', subjectRevision: 1, reviewer: '测试复核员' },
  };
}

export function trademarkInput(): IpTrademarkInput {
  return { left: sign('left', '云 岭Ａ', 'left-image'), right: sign('right', '云岭a', 'right-image') };
}

export function workInput(): IpWorkInput {
  return {
    events: [
      {
        id: 'event-year', workId: 'WORK-1', kind: 'creation-claim', occurredAt: '2024',
        sources: [{ ...source, id: 'MANUSCRIPT', quality: 'ocr', ocr: true }], revision: 1,
        review: { status: 'pending', subjectRevision: 1 },
      },
      {
        id: 'event-month', workId: 'WORK-1', kind: 'fixation', occurredAt: '2024-03',
        capturedAt: '2024-03-02T10:00:00', sources: [{ ...source, id: 'ARCHIVE' }], revision: 1,
        review: { status: 'confirmed', subjectRevision: 1, reviewer: '测试复核员' },
      },
    ],
    options: { workId: 'WORK-1' },
  };
}

/** Return every GFM table separator that a block parser could absorb into adjacent prose/list content. */
export function markdownTableStructureErrors(markdown: string): string[] {
  const lines = markdown.split('\n');
  const errors: string[] = [];
  const separator = /^\|(?:\s*:?-{3,}:?\s*\|)+$/;
  for (let index = 1; index < lines.length; index += 1) {
    if (!separator.test(lines[index])) continue;
    if (!lines[index - 1]?.startsWith('|')) errors.push(`第 ${index + 1} 行分隔线缺少表头`);
    if ((lines[index - 2] ?? '') !== '') errors.push(`第 ${index} 行表头前缺少空行：${lines[index - 1]}`);
    let end = index + 1;
    while (end < lines.length && lines[end].startsWith('|')) end += 1;
    if (end < lines.length && lines[end] !== '') errors.push(`第 ${end + 1} 行表格后缺少空行：${lines[end]}`);
  }
  return errors;
}

/** The delivery block must never become a terminal, source-free page in DOCX/PDF renderers. */
export function workProductMarkStructureErrors(markdown: string): string[] {
  const quality = markdown.indexOf('## 来源质量、OCR 与截断警告');
  const mark = markdown.indexOf('> 成果标记：');
  const sources = markdown.indexOf('## 来源清单');
  const errors: string[] = [];
  if (quality < 0 || mark < 0 || sources < 0) {
    errors.push('来源质量、成果标记或来源清单章节缺失');
  } else if (!(quality < mark && mark < sources)) {
    errors.push('成果标记必须位于来源质量与来源清单之间，不能作为末尾孤立块');
  }
  if (markdown.indexOf('> 成果标记：', mark + 1) >= 0) errors.push('成果标记重复');
  return errors;
}
