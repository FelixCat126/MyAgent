import type { PackUiControl, PackWorkspaceDeclaration } from './pack-contract';

const qualityOptions = [
  { value: 'original', label: '原件（用户确认）' },
  { value: 'verified-copy', label: '已核验副本' },
  { value: 'unverified-copy', label: '未核验副本' },
  { value: 'ocr', label: 'OCR 文本来源' },
  { value: 'manual', label: '人工整理来源' },
  { value: 'unknown', label: '质量未确认' },
];

const reviewOptions = [
  { value: 'pending', label: '待人工复核' },
  { value: 'confirmed', label: '人工确认' },
  { value: 'rejected', label: '人工拒绝' },
];

const kindOptions = [
  { value: 'patent', label: '专利权利要求来源对照' },
  { value: 'trademark', label: '商标文字、商品与真实图样元数据' },
  { value: 'work', label: '作品证据来源时间线' },
];

function sourceFields(idPrefix: string, pathPrefix = 'source'): PackUiControl[] {
  const path = (field: string): string => pathPrefix ? `${pathPrefix}.${field}` : field;
  return [
    { kind: 'text', id: `${idPrefix}-source-id`, label: '来源 ID', path: path('id'), required: true },
    { kind: 'select', id: `${idPrefix}-source-quality`, label: '来源质量', path: path('quality'), required: true, options: qualityOptions },
    { kind: 'text', id: `${idPrefix}-source-title`, label: '来源标题', path: path('title') },
    { kind: 'text', id: `${idPrefix}-source-uri`, label: '来源 URI（宿主冻结后填充）', path: path('uri') },
    { kind: 'text', id: `${idPrefix}-source-locator`, label: '可人工核对的定位', path: path('locator'), required: true },
    { kind: 'textarea', id: `${idPrefix}-source-excerpt`, label: '原文摘录', path: path('excerpt'), required: true },
    { kind: 'text', id: `${idPrefix}-source-sha`, label: '真实文件 SHA-256（宿主计算）', path: path('sha256') },
    { kind: 'text', id: `${idPrefix}-source-mime`, label: 'MIME（宿主校验）', path: path('mimeType') },
    { kind: 'text', id: `${idPrefix}-source-captured`, label: '采集时间（显式 ISO 时间）', path: path('capturedAt') },
    { kind: 'checkbox', id: `${idPrefix}-source-ocr`, label: '包含 OCR，需对照原件', path: path('ocr') },
    { kind: 'checkbox', id: `${idPrefix}-source-truncated`, label: '材料可能截断或不完整', path: path('truncated') },
  ];
}

function decisionFields(idPrefix: string, pathPrefix: string): PackUiControl[] {
  return [
    { kind: 'select', id: `${idPrefix}-status`, label: '复核状态', path: `${pathPrefix}.status`, required: true, options: reviewOptions },
    { kind: 'number', id: `${idPrefix}-revision`, label: '决定对应的主体修订号', path: `${pathPrefix}.subjectRevision`, required: true },
    { kind: 'text', id: `${idPrefix}-reviewer`, label: '复核人（不自动填写）', path: `${pathPrefix}.reviewer` },
    { kind: 'text', id: `${idPrefix}-decided-at`, label: '复核时间（显式 ISO 时间）', path: `${pathPrefix}.decidedAt` },
    { kind: 'textarea', id: `${idPrefix}-note`, label: '复核说明（不填写自动法律结论）', path: `${pathPrefix}.note` },
  ];
}

function sourceLocatorFields(idPrefix: string, pathPrefix = ''): PackUiControl[] {
  const path = (field: string): string => pathPrefix ? `${pathPrefix}.${field}` : field;
  return [
    { kind: 'text', id: `${idPrefix}-source-id`, label: '冻结来源 sourceId', path: path('sourceId'), required: true },
    { kind: 'text', id: `${idPrefix}-locator`, label: '页/段/权利要求/段落定位', path: path('locator'), required: true },
    { kind: 'textarea', id: `${idPrefix}-excerpt`, label: '来源原文摘录', path: path('excerpt'), required: true },
  ];
}

function stringArray(id: string, label: string, path: string): PackUiControl {
  return {
    kind: 'array', id, label, path, minItems: 0,
    itemFields: [{ kind: 'text', id: `${id}-value`, label: `${label}值`, path: '$', required: true }],
  };
}

function sourceLocatorArray(id: string, path = 'sourceRefs'): PackUiControl {
  return { kind: 'array', id, label: '来源 sourceRefs（sourceId + locator；SHA-256 由冻结来源解析）', path, minItems: 1, itemFields: sourceLocatorFields(id) };
}

function trademarkControls(side: 'left' | 'right'): PackUiControl[] {
  const label = side === 'left' ? '左侧' : '右侧';
  const signPath = `engineRequest.input.${side}`;
  return [
    { kind: 'text', id: `${side}-sign-id`, label: `${label}商标标识 ID`, path: `${signPath}.id`, required: true },
    { kind: 'textarea', id: `${side}-sign-text`, label: `${label}文字原文（图形商标可留空）`, path: `${signPath}.text` },
    {
      kind: 'array', id: `${side}-sign-sources`, label: `${label}商标结构化来源`, path: `${signPath}.sources`, minItems: 1,
      itemFields: sourceFields(`${side}-sign-source`, ''),
    },
    {
      kind: 'source-picker', id: `${side}-image-source`, label: `${label}真实 PNG/JPEG 图样`,
      path: `imageMaterialFiles.${side}`, accept: ['png', 'jpg', 'jpeg'], multiple: false,
    },
    ...sourceFields(`${side}-image`, `${signPath}.image.source`),
    { kind: 'number', id: `${side}-sign-revision`, label: `${label}主体修订号`, path: `${signPath}.revision`, required: true },
    ...decisionFields(`${side}-sign-review`, `${signPath}.review`),
    {
      kind: 'array', id: `${side}-goods`, label: `${label}商品/服务（分类版本不得自动补齐）`, path: `${signPath}.goods`, minItems: 0,
      itemFields: [
        { kind: 'text', id: `${side}-goods-id`, label: '项目 ID', path: 'id', required: true },
        { kind: 'textarea', id: `${side}-goods-description`, label: '商品/服务原始描述', path: 'description', required: true },
        { kind: 'number', id: `${side}-goods-class`, label: '类别（1–45）', path: 'classNumber', required: true },
        { kind: 'text', id: `${side}-goods-version`, label: '分类版本（人工填写）', path: 'classificationVersion', required: true },
        { kind: 'text', id: `${side}-goods-subclass`, label: '类似群（可选）', path: 'subclass' },
        {
          kind: 'array', id: `${side}-goods-sources`, label: '商品/服务来源', path: 'sources', minItems: 1,
          itemFields: sourceFields(`${side}-goods-source`, ''),
        },
      ],
    },
  ];
}

function amendmentVersionControls(): PackUiControl {
  return {
    kind: 'array', id: 'procedure-amendment-versions', label: '多版本候选完整权项集（逐版本独立重建）',
    path: 'engineRequest.input.procedure.amendmentVersions', minItems: 0,
    itemFields: [
      { kind: 'text', id: 'amendment-version-id', label: '候选版本 ID', path: 'id', required: true },
      { kind: 'text', id: 'amendment-version-title', label: '候选版本名称', path: 'title', required: true },
      {
        kind: 'array', id: 'amendment-version-claims', label: '该版本完整候选权项集（未修改项也必须完整提供）', path: 'claims', minItems: 1,
        itemFields: [
          { kind: 'text', id: 'amendment-candidate-claim-id', label: '候选权项 ID', path: 'id', required: true },
          { kind: 'text', id: 'amendment-candidate-patent-id', label: '所属专利 ID', path: 'patentId', required: true },
          { kind: 'text', id: 'amendment-candidate-claim-number', label: '候选权项编号', path: 'claimNumber', required: true },
          {
            kind: 'select', id: 'amendment-candidate-claim-kind', label: '候选权项类型', path: 'kind', required: true,
            options: [
              { value: 'independent', label: '独立权利要求' }, { value: 'dependent', label: '从属权利要求' },
              { value: 'unknown', label: '类型未知（失败关闭）' },
            ],
          },
          { kind: 'textarea', id: 'amendment-candidate-claim-text', label: '候选权项完整原文', path: 'text', required: true },
          stringArray('amendment-candidate-references', '显式引用权项编号', 'references'),
          ...sourceFields('amendment-candidate-source'),
        ],
      },
      {
        kind: 'array', id: 'amendment-feature-changes', label: '原/新特征逐项增删改及证据/反证', path: 'featureChanges', minItems: 0,
        itemFields: [
          { kind: 'text', id: 'amendment-feature-change-id', label: '特征修改 ID', path: 'id', required: true },
          { kind: 'text', id: 'amendment-feature-change-claim', label: '所属权项 ID', path: 'claimId', required: true },
          {
            kind: 'select', id: 'amendment-feature-change-kind', label: '修改类型', path: 'change', required: true,
            options: [{ value: 'added', label: '新增' }, { value: 'deleted', label: '删除' }, { value: 'modified', label: '修改' }],
          },
          { kind: 'text', id: 'amendment-original-element', label: '原候选要素 ID（新增不留）', path: 'originalElementId' },
          { kind: 'text', id: 'amendment-candidate-element', label: '候选要素 ID（删除不留）', path: 'candidateElementId' },
          stringArray('amendment-change-evidence', '证据 ID', 'evidenceIds'),
          stringArray('amendment-change-counter-evidence', '反证 ID', 'counterEvidenceIds'),
          { kind: 'textarea', id: 'amendment-feature-change-note', label: '人工修改说明', path: 'note' },
          sourceLocatorArray('amendment-feature-basis-sources', 'basis.sourceRefs'),
          ...decisionFields('amendment-feature-basis-confirmation', 'basis.confirmation'),
        ],
      },
      {
        kind: 'array', id: 'amendment-opinion-classifications', label: '每项答复意见 × 每项原/新权项完整分类', path: 'opinionClassifications', minItems: 1,
        itemFields: [
          { kind: 'text', id: 'amendment-opinion-id', label: '答复意见 ID', path: 'opinionId', required: true },
          {
            kind: 'select', id: 'amendment-opinion-claim-set', label: '原/候选权项集', path: 'claimSet', required: true,
            options: [{ value: 'original', label: '原权项集' }, { value: 'candidate', label: '该版本候选权项集' }],
          },
          { kind: 'text', id: 'amendment-opinion-claim', label: '权项 ID', path: 'claimId', required: true },
          {
            kind: 'select', id: 'amendment-opinion-disposition', label: '人工答复归类', path: 'disposition', required: true,
            options: [
              { value: 'retained', label: '保留' }, { value: 'revise-required', label: '需修订' },
              { value: 'withdrawn', label: '撤回' }, { value: 'not-applicable', label: '不适用' },
            ],
          },
          { kind: 'textarea', id: 'amendment-opinion-rationale', label: '人工归类理由（非自动法律结论）', path: 'rationale', required: true },
        ],
      },
    ],
  };
}

export const IP_CN_WORKSPACE: PackWorkspaceDeclaration = {
  schemaVersion: 1,
  views: [
    {
      id: 'sources', label: '来源与工作流',
      description: '结构化文本与真实文件分开提交；宿主冻结真实字节、计算哈希并补全来源元数据，选择 DOCX/PDF 不代表已自动解析。',
      controls: [
        { kind: 'text', id: 'request-id', label: '来源冻结请求 ID', path: 'requestId', required: true },
        { kind: 'number', id: 'engine-schema-version', label: '引擎协议 schemaVersion（固定 1）', path: 'engineRequest.schemaVersion', required: true },
        {
          kind: 'select', id: 'engine-operation', label: '引擎操作（启动选 run，修订选 revise）', path: 'engineRequest.operation', required: true,
          options: [{ value: 'run', label: 'run（新核查）' }, { value: 'revise', label: 'revise（完整快照修订）' }],
        },
        {
          kind: 'select', id: 'workflow-kind', label: '知识产权工作流', path: 'engineRequest.kind', required: true, options: kindOptions,
        },
        { kind: 'number', id: 'engine-expected-revision', label: 'revise 的 expectedRevision（启动时留空）', path: 'engineRequest.expectedRevision' },
        {
          kind: 'source-picker', id: 'material-files', label: '真实来源文件', path: 'materialFiles', multiple: true,
          accept: ['docx', 'pdf', 'txt', 'md', 'png', 'jpg', 'jpeg'],
        },
        {
          kind: 'array', id: 'source-inventory', label: '来源登记与质量', path: 'sources', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'inventory-source-id', label: '来源 ID（供结构化字段引用）', path: 'sourceId', required: true },
            { kind: 'text', id: 'inventory-path', label: '授权文件路径（选择后自动带入）', path: 'path', required: true },
            { kind: 'text', id: 'inventory-name', label: '文件名称', path: 'name' },
            { kind: 'text', id: 'inventory-mime', label: '文件 MIME', path: 'mimeType' },
            { kind: 'select', id: 'inventory-quality', label: '来源质量', path: 'quality', required: true, options: qualityOptions },
            { kind: 'text', id: 'inventory-locator', label: '统一定位说明', path: 'locator' },
            { kind: 'text', id: 'inventory-captured', label: '采集时间（显式提供）', path: 'capturedAt' },
            { kind: 'checkbox', id: 'inventory-ocr', label: '包含 OCR', path: 'ocr' },
            { kind: 'checkbox', id: 'inventory-truncated', label: '可能截断', path: 'truncated' },
          ],
        },
      ],
    },
    {
      id: 'patent', label: '专利工作流',
      description: '保留完整权利要求和引用关系；只有用户显式选择且当前修订确认的独立权利要求才生成候选分段。未定位不等于未具备。',
      controls: [
        { kind: 'text', id: 'patent-id', label: '专利标识/申请号', path: 'engineRequest.input.patentId', required: true },
        { kind: 'text', id: 'patent-selected-claim', label: '明确选择的独立权利要求 ID', path: 'engineRequest.input.selectedClaimId', required: true },
        {
          kind: 'select', id: 'patent-normalization', label: '定位规则', path: 'engineRequest.input.normalization', required: true,
          options: [
            { value: 'none', label: '仅逐字定位（默认）' },
            { value: 'nfkc-whitespace', label: '明确启用 NFKC 与空白规范化后逐字定位' },
          ],
        },
        {
          kind: 'array', id: 'patent-claims', label: '权利要求完整原文', path: 'engineRequest.input.claims', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'claim-id', label: '权利要求 ID', path: 'id', required: true },
            { kind: 'text', id: 'claim-patent-id', label: '所属专利 ID', path: 'patentId', required: true },
            { kind: 'text', id: 'claim-number', label: '权利要求编号', path: 'claimNumber', required: true },
            {
              kind: 'select', id: 'claim-kind', label: '权利要求类型', path: 'kind', required: true,
              options: [
                { value: 'independent', label: '独立权利要求' },
                { value: 'dependent', label: '从属权利要求' },
                { value: 'unknown', label: '类型未确认' },
              ],
            },
            { kind: 'textarea', id: 'claim-text', label: '完整原文（不自动从 DOCX/PDF 提取）', path: 'text', required: true },
            {
              kind: 'array', id: 'claim-references', label: '显式引用的权利要求编号', path: 'references', minItems: 0,
              itemFields: [{ kind: 'text', id: 'claim-reference-value', label: '引用编号', path: '$', required: true }],
            },
            ...sourceFields('claim'),
            { kind: 'number', id: 'claim-revision', label: '权利要求修订号', path: 'revision', required: true },
            ...decisionFields('claim-confirmation', 'confirmation'),
          ],
        },
        {
          kind: 'array', id: 'patent-materials', label: '结构化对照材料', path: 'engineRequest.input.materials', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'material-id', label: '材料 ID', path: 'id', required: true },
            { kind: 'textarea', id: 'material-text', label: '用于定位的结构化原文', path: 'text', required: true },
            ...sourceFields('material'),
            { kind: 'number', id: 'material-revision', label: '材料修订号', path: 'revision', required: true },
          ],
        },
      ],
    },
    {
      id: 'patent-procedure', label: '无效与审查意见答复底稿',
      description: '人工录入无效理由、双方解释、逐项映射、证据/反证、答复意见、修改与期限；多版本候选必须提供完整权项、逐项依据和意见归类，引擎只组合和核对，不自动形成法律结论。',
      controls: [
        {
          kind: 'select', id: 'procedure-mode', label: '程序类型', path: 'engineRequest.input.procedure.mode', required: true,
          options: [{ value: 'invalidity', label: '专利无效答复工作底稿' }, { value: 'office-action', label: '审查意见答复工作底稿' }],
        },
        { kind: 'text', id: 'procedure-case-id', label: '案件/程序标识', path: 'engineRequest.input.procedure.caseId', required: true },
        { kind: 'text', id: 'procedure-reference-date', label: '公开日期比较边界（不自动认定优先权）', path: 'engineRequest.input.procedure.referenceDate', required: true },
        {
          kind: 'array', id: 'procedure-combinations', label: '引用权利要求技术特征组合', path: 'engineRequest.input.procedure.claimCombinations', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'procedure-combination-id', label: '组合 ID', path: 'id', required: true },
            stringArray('procedure-combination-claims', '引用权利要求 ID', 'citedClaimIds'),
            { kind: 'textarea', id: 'procedure-combination-note', label: '组合说明', path: 'note' },
          ],
        },
        {
          kind: 'array', id: 'procedure-constructions', label: '双方权利要求解释', path: 'engineRequest.input.procedure.claimConstructions', minItems: 0,
          itemFields: [
            { kind: 'text', id: 'procedure-construction-id', label: '解释 ID', path: 'id', required: true },
            { kind: 'text', id: 'procedure-construction-term', label: '术语/特征', path: 'term', required: true },
            stringArray('procedure-construction-features', '来源要素或组合特征 ID', 'featureIds'),
            {
              kind: 'array', id: 'procedure-interpretations', label: '双方解释原文', path: 'interpretations', minItems: 2,
              itemFields: [
                {
                  kind: 'select', id: 'procedure-interpretation-side', label: '解释方', path: 'side', required: true,
                  options: [
                    { value: 'invalidity-requester', label: '无效请求人' }, { value: 'patentee', label: '专利权人' },
                    { value: 'applicant', label: '申请人' }, { value: 'examiner', label: '审查意见一方' }, { value: 'other', label: '其他明确一方' },
                  ],
                },
                { kind: 'textarea', id: 'procedure-interpretation-text', label: '该方解释原文', path: 'text', required: true },
                sourceLocatorArray('procedure-interpretation-sources'),
              ],
            },
          ],
        },
        {
          kind: 'array', id: 'procedure-evidence', label: '证据与反证', path: 'engineRequest.input.procedure.evidence', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'procedure-evidence-id', label: '证据 ID', path: 'id', required: true },
            {
              kind: 'select', id: 'procedure-evidence-side', label: '证据方向', path: 'side', required: true,
              options: [{ value: 'evidence', label: '证据' }, { value: 'counter-evidence', label: '反证' }],
            },
            { kind: 'text', id: 'procedure-evidence-title', label: '标题', path: 'title', required: true },
            { kind: 'textarea', id: 'procedure-evidence-content', label: '证据内容原文/人工整理', path: 'content', required: true },
            { kind: 'checkbox', id: 'procedure-evidence-decisive', label: '决定性证据（未获得/未复核阻止 final）', path: 'decisive' },
            { kind: 'text', id: 'procedure-evidence-publication', label: '公开日期原文（保留年月日精度/时区）', path: 'publicationDate' },
            {
              kind: 'select', id: 'procedure-evidence-availability', label: '可获得性', path: 'availability.status', required: true,
              options: [
                { value: 'available', label: '已获得并核对' }, { value: 'unavailable', label: '不可获得' },
                { value: 'pending', label: '调取中/pending' }, { value: 'unknown', label: '未知/unknown' },
              ],
            },
            { kind: 'textarea', id: 'procedure-evidence-availability-reason', label: '可获得性核查原因', path: 'availability.reason', required: true },
            { kind: 'text', id: 'procedure-evidence-checked-at', label: '核查时间（显式 ISO）', path: 'availability.checkedAt' },
            sourceLocatorArray('procedure-evidence-sources'),
          ],
        },
        {
          kind: 'array', id: 'procedure-issues', label: '争点逐项特征/内容映射', path: 'engineRequest.input.procedure.issues', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'procedure-issue-id', label: '争点 ID', path: 'id', required: true },
            { kind: 'text', id: 'procedure-issue-title', label: '争点标题', path: 'title', required: true },
            { kind: 'text', id: 'procedure-issue-combination', label: '特征组合 ID', path: 'combinationId', required: true },
            stringArray('procedure-issue-constructions', '权利要求解释 ID', 'constructionIds'),
            {
              kind: 'array', id: 'procedure-feature-mappings', label: '逐项内容映射', path: 'featureMappings', minItems: 1,
              itemFields: [
                { kind: 'text', id: 'procedure-mapping-id', label: '映射 ID', path: 'id', required: true },
                { kind: 'text', id: 'procedure-mapping-feature', label: '来源要素/组合特征 ID', path: 'featureId', required: true },
                { kind: 'textarea', id: 'procedure-mapping-content', label: '人工内容陈述（非自动结论）', path: 'content', required: true },
                stringArray('procedure-mapping-evidence', '证据 ID', 'evidenceIds'),
                stringArray('procedure-mapping-counter-evidence', '反证 ID', 'counterEvidenceIds'),
              ],
            },
          ],
        },
        {
          kind: 'array', id: 'procedure-grounds', label: '人工无效理由', path: 'engineRequest.input.procedure.invalidityGrounds', minItems: 0,
          itemFields: [
            { kind: 'text', id: 'procedure-ground-id', label: '理由 ID', path: 'id', required: true },
            { kind: 'text', id: 'procedure-ground-issue', label: '关联争点 ID', path: 'issueId', required: true },
            {
              kind: 'select', id: 'procedure-ground-category', label: '人工选择的理由类别', path: 'category', required: true,
              options: ['novelty', 'inventiveness', 'enablement', 'support', 'clarity', 'added-matter', 'other'].map((value) => ({ value, label: value })),
            },
            { kind: 'textarea', id: 'procedure-ground-statement', label: '理由原文（引擎不评价成立与否）', path: 'statement', required: true },
            sourceLocatorArray('procedure-ground-sources'),
          ],
        },
        {
          kind: 'array', id: 'procedure-opinions', label: '人工答复意见', path: 'engineRequest.input.procedure.responseOpinions', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'procedure-opinion-id', label: '意见 ID', path: 'id', required: true },
            { kind: 'text', id: 'procedure-opinion-issue', label: '关联争点 ID', path: 'issueId', required: true },
            { kind: 'textarea', id: 'procedure-opinion-text', label: '律师/用户答复意见原文', path: 'text', required: true },
            stringArray('procedure-opinion-amendments', '修改方案 ID', 'amendmentIds'),
            sourceLocatorArray('procedure-opinion-sources'),
          ],
        },
        {
          kind: 'array', id: 'procedure-amendments', label: '人工修改方案', path: 'engineRequest.input.procedure.amendments', minItems: 0,
          itemFields: [
            { kind: 'text', id: 'procedure-amendment-id', label: '修改方案 ID', path: 'id', required: true },
            { kind: 'text', id: 'procedure-amendment-claim', label: '目标权利要求 ID', path: 'claimId', required: true },
            stringArray('procedure-amendment-basis', '依据权利要求 ID', 'basisClaimIds'),
            { kind: 'textarea', id: 'procedure-amendment-text', label: '修改后原文', path: 'amendedText', required: true },
            { kind: 'textarea', id: 'procedure-amendment-reason', label: '人工修改理由（非自动可修改性结论）', path: 'reason', required: true },
            sourceLocatorArray('procedure-amendment-sources'),
          ],
        },
        amendmentVersionControls(),
        {
          kind: 'array', id: 'procedure-deadlines', label: '程序期限', path: 'engineRequest.input.procedure.proceduralDeadlines', minItems: 0,
          itemFields: [
            { kind: 'text', id: 'procedure-deadline-id', label: '期限 ID', path: 'id', required: true },
            { kind: 'text', id: 'procedure-deadline-title', label: '期限名称', path: 'title', required: true },
            { kind: 'text', id: 'procedure-deadline-date', label: '截止日期原文', path: 'dueAt', required: true },
            {
              kind: 'select', id: 'procedure-deadline-status', label: '人工期限状态', path: 'status', required: true,
              options: ['pending', 'completed', 'missed', 'unknown'].map((value) => ({ value, label: value })),
            },
            { kind: 'textarea', id: 'procedure-deadline-note', label: '期限说明', path: 'note' },
            sourceLocatorArray('procedure-deadline-sources'),
            {
              kind: 'select', id: 'procedure-restoration-outcome', label: '恢复 outcome（仅在 missed 期限需要记录时填写）', path: 'restoration.outcome',
              options: [
                { value: 'pending', label: '已申请/待结果 pending' }, { value: 'granted', label: '人工记录已获准 granted' },
                { value: 'rejected', label: '人工记录已驳回 rejected' },
              ],
            },
            { kind: 'text', id: 'procedure-restoration-requested-at', label: '恢复申请日 requestedAt（显式日期）', path: 'restoration.requestedAt' },
            { kind: 'text', id: 'procedure-restoration-request-due-at', label: '恢复申请截止 requestDueAt（人工可选；不自动算两个月）', path: 'restoration.requestDueAt' },
            { kind: 'text', id: 'procedure-restoration-outcome-at', label: '恢复结果日 outcomeAt（granted 必须可排序）', path: 'restoration.outcomeAt' },
            sourceLocatorArray('procedure-restoration-sources', 'restoration.sourceRefs'),
            { kind: 'text', id: 'procedure-restoration-receipt', label: '恢复回执引用（可选，不代表官方受理推断）', path: 'restoration.receiptReference' },
            { kind: 'textarea', id: 'procedure-restoration-note', label: '恢复说明（可选；不改写原 missed）', path: 'restoration.note' },
          ],
        },
      ],
    },
    {
      id: 'trademark', label: '商标工作流',
      description: '图样只由宿主读取真实 PNG/JPEG 字节、解码尺寸并计算元数据；本包不生成图样内容、近似或混淆判断。',
      controls: [...trademarkControls('left'), ...trademarkControls('right')],
    },
    {
      id: 'work', label: '作品工作流',
      description: '保留发生、抓取和记录时间的原文精度；无时区时间、未知日期、无来源事件和冲突均不得擅自补齐或删除。',
      controls: [
        { kind: 'text', id: 'work-id', label: '作品标识', path: 'engineRequest.input.options.workId', required: true },
        {
          kind: 'array', id: 'work-events', label: '作品证据事件', path: 'engineRequest.input.events', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'event-id', label: '事件 ID', path: 'id', required: true },
            { kind: 'text', id: 'event-work-id', label: '事件所属作品 ID', path: 'workId', required: true },
            {
              kind: 'select', id: 'event-kind', label: '事件类型（不自动补全）', path: 'kind', required: true,
              options: [
                { value: 'creation-claim', label: '创作时间主张' }, { value: 'fixation', label: '固定/存证' },
                { value: 'publication', label: '发表/公开' }, { value: 'registration', label: '登记' },
                { value: 'license', label: '许可记录' }, { value: 'capture', label: '捕获/取证' },
                { value: 'record', label: '其他记录' },
              ],
            },
            { kind: 'text', id: 'event-occurred', label: '发生时间原文', path: 'occurredAt' },
            { kind: 'text', id: 'event-captured', label: '抓取时间原文（可选）', path: 'capturedAt' },
            { kind: 'text', id: 'event-recorded', label: '记录时间原文（可选）', path: 'recordedAt' },
            { kind: 'text', id: 'event-assertion', label: '并列主张键（可选）', path: 'assertionKey' },
            { kind: 'textarea', id: 'event-description', label: '事件说明', path: 'description' },
            { kind: 'number', id: 'event-revision', label: '事件修订号', path: 'revision', required: true },
            ...decisionFields('event-review', 'review'),
            {
              kind: 'array', id: 'event-sources', label: '事件来源（无来源事件也保留）', path: 'sources', minItems: 0,
              itemFields: sourceFields('event-source', ''),
            },
          ],
        },
      ],
    },
    {
      id: 'preflight-results', label: '商标真实材料预检结果',
      description: '只显示比较状态、聚合计数、真实图样元数据、问题码与固定边界；不显示原文、规范化文字、路径、报告或成果。',
      controls: [
        { kind: 'qa', id: 'preflight-text', label: '文字比较状态', path: 'output.text.status' },
        { kind: 'qa', id: 'preflight-goods', label: '商品/服务比较状态与聚合计数', path: 'output.goods' },
        { kind: 'qa', id: 'preflight-images', label: '左右真实图样 MIME/尺寸/字节/SHA-256', path: 'output.images' },
        { kind: 'qa', id: 'preflight-issues', label: '静态问题与来源警告码', path: 'output.issues' },
        { kind: 'qa', id: 'preflight-quality', label: '来源质量聚合状态', path: 'output.sourceQuality' },
        { kind: 'qa', id: 'preflight-boundary', label: '无图像相似度/混淆/法律结论及无状态成果边界', path: 'output.boundary' },
      ],
    },
    {
      id: 'results', label: '结果与来源 QA',
      description: 'located/unlocated、same/different、同类交集和最早有来源主张均只是确定性材料状态，不是法律评价。',
      controls: [
        { kind: 'qa', id: 'result-qa', label: '结构化 QA、来源警告与待复核数', path: 'output.qa' },
        {
          kind: 'result-table', id: 'result-sources', label: '合并后来源清单', path: 'output.qa.sources',
          columns: [
            { key: 'result-source-id', label: '来源 ID', path: 'id' }, { key: 'result-source-quality', label: '质量', path: 'quality' },
            { key: 'result-source-locator', label: '定位', path: 'locator' }, { key: 'result-source-sha', label: 'SHA-256', path: 'sha256' },
          ],
        },
        {
          kind: 'result-table', id: 'result-patent-rows', label: '专利候选定位行', path: 'output.result.rows',
          columns: [
            { key: 'patent-row-element', label: '候选要素', path: 'element.text' }, { key: 'patent-row-material', label: '材料', path: 'materialId' },
            { key: 'patent-row-status', label: '状态', path: 'status' }, { key: 'patent-row-basis', label: '定位依据', path: 'basis' },
            { key: 'patent-row-review', label: '复核状态', path: 'review.status' },
          ],
        },
        {
          kind: 'result-table', id: 'result-procedure-review', label: '当前人工 adopt/not-adopt 事项', path: 'output.result.procedure.reviewItems',
          columns: [
            { key: 'procedure-review-id', label: '事项', path: 'id' }, { key: 'procedure-review-type', label: '类型', path: 'subjectType' },
            { key: 'procedure-review-status', label: '当前状态', path: 'status' }, { key: 'procedure-review-revision', label: '内容修订', path: 'revision' },
            { key: 'procedure-review-fingerprint', label: 'fingerprint', path: 'fingerprint' },
            { key: 'procedure-review-reviewer', label: '复核人', path: 'decision.reviewer' }, { key: 'procedure-review-reason', label: '理由', path: 'decision.reason' },
          ],
        },
        {
          kind: 'result-table', id: 'result-procedure-evidence', label: '证据/反证公开日期与可获得性', path: 'output.result.procedure.evidence',
          columns: [
            { key: 'procedure-evidence-result-id', label: 'ID', path: 'id' }, { key: 'procedure-evidence-result-side', label: '方向', path: 'side' },
            { key: 'procedure-evidence-result-date', label: '公开日期', path: 'resolvedPublicationDate.date.raw' },
            { key: 'procedure-evidence-result-relation', label: '相对参考日期', path: 'relationToReferenceDate' },
            { key: 'procedure-evidence-result-availability', label: '可获得性', path: 'availability.status' },
          ],
        },
        {
          kind: 'result-table', id: 'result-amendment-versions', label: '候选完整权项版本、DAG 与依据覆盖', path: 'output.result.procedure.amendmentVersions',
          columns: [
            { key: 'amendment-version-result-id', label: '版本', path: 'id' }, { key: 'amendment-version-result-title', label: '名称', path: 'title' },
            { key: 'amendment-version-result-revision', label: '内容修订', path: 'revision' },
            { key: 'amendment-version-result-valid', label: '结构有效', path: 'valid' },
            { key: 'amendment-version-result-dag', label: '候选 DAG 拓扑', path: 'candidateDag.topologicalOrder' },
            { key: 'amendment-version-result-basis', label: '缺失依据', path: 'basisCoverage.missingChangeIds' },
          ],
        },
        { kind: 'qa', id: 'result-amendment-response-impacts', label: '各版本逐项答复影响重算（意见 × 原/新权项）', path: 'output.result.procedure.amendmentVersions' },
        {
          kind: 'result-table', id: 'result-procedure-deadlines', label: '原期限与权利恢复（恢复不改写原 missed）', path: 'output.result.procedure.proceduralDeadlines',
          columns: [
            { key: 'procedure-deadline-result-id', label: '期限', path: 'id' }, { key: 'procedure-deadline-result-status', label: '原状态', path: 'status' },
            { key: 'procedure-deadline-result-due', label: '原截止日', path: 'resolvedDueAt.date.raw' },
            { key: 'procedure-deadline-result-closure', label: '答复关闭', path: 'responseClosureStatus' },
            { key: 'procedure-restoration-result-outcome', label: '恢复 outcome', path: 'restoration.outcome' },
            { key: 'procedure-restoration-result-requested', label: '申请日', path: 'restoration.resolvedRequestedAt.date.raw' },
            { key: 'procedure-restoration-result-due', label: '人工申请截止', path: 'restoration.resolvedRequestDueAt.date.raw' },
            { key: 'procedure-restoration-result-outcome-at', label: '结果日', path: 'restoration.resolvedOutcomeAt.date.raw' },
            { key: 'procedure-restoration-result-receipt', label: '恢复回执', path: 'restoration.receiptReference' },
          ],
        },
        {
          kind: 'result-table', id: 'result-current-qa', label: '当前未解决 QA（pending/rejected/revise-required）', path: 'output.qa.currentUnresolvedIssues',
          columns: [
            { key: 'current-qa-id', label: 'ID', path: 'id' }, { key: 'current-qa-code', label: '代码', path: 'code' },
            { key: 'current-qa-status', label: '状态', path: 'status' }, { key: 'current-qa-revision', label: '内容修订', path: 'revision' },
            { key: 'current-qa-fingerprint', label: 'fingerprint', path: 'fingerprint' },
          ],
        },
        { kind: 'qa', id: 'result-final-gates', label: '当前 final 交付门禁', path: 'output.qa.currentReview' },
        { kind: 'qa', id: 'result-current-response-delivery', label: '当前精确答复送达状态（历史回执不自动沿用）', path: 'output.result.procedure.currentResponseDelivery' },
        {
          kind: 'result-table', id: 'result-response-deliveries', label: '不可变答复送达回执历史', path: 'output.result.procedure.responseDeliveries',
          columns: [
            { key: 'response-receipt-id', label: '回执', path: 'id' }, { key: 'response-receipt-revision', label: '内容修订', path: 'contentRevision' },
            { key: 'response-receipt-generation', label: 'generation', path: 'generationId' },
            { key: 'response-receipt-fingerprint', label: 'responseFingerprint', path: 'responseFingerprint' },
            { key: 'response-receipt-version', label: '采用版本', path: 'adoptedAmendmentVersionId' },
            { key: 'response-receipt-deadlines', label: '明确关闭期限', path: 'closesDeadlineIds' },
          ],
        },
        {
          kind: 'result-table', id: 'result-subsequent-notices', label: '后续通知与新答复周期', path: 'output.result.procedure.subsequentNotices',
          columns: [
            { key: 'subsequent-notice-id', label: '通知', path: 'id' }, { key: 'subsequent-notice-title', label: '标题', path: 'title' },
            { key: 'subsequent-notice-revision', label: '开启内容修订', path: 'contentRevision' },
            { key: 'subsequent-notice-received', label: '接收时间', path: 'receivedAt' },
          ],
        },
        { kind: 'qa', id: 'result-workbook', label: '纯工作簿行列投影（计划不是 XLSX 文件）', path: 'output.workbook' },
        {
          kind: 'result-table', id: 'result-trademark-rows', label: '商标商品/服务比较行', path: 'output.result.goodsRows',
          columns: [
            { key: 'trademark-row-kind', label: '确定性结果', path: 'kind' }, { key: 'trademark-row-class', label: '类别', path: 'classNumber' },
            { key: 'trademark-row-version', label: '分类版本', path: 'classificationVersion' },
            { key: 'trademark-row-left', label: '左侧描述', path: 'leftDescription' }, { key: 'trademark-row-right', label: '右侧描述', path: 'rightDescription' },
          ],
        },
        {
          kind: 'result-table', id: 'result-work-rows', label: '作品来源事件时间线', path: 'output.result.entries',
          columns: [
            { key: 'work-row-id', label: '事件', path: 'event.id' }, { key: 'work-row-kind', label: '类型', path: 'event.kind' },
            { key: 'work-row-date', label: '原始日期与精度', path: 'occurredAt.date.raw' }, { key: 'work-row-orderable', label: '可排序', path: 'occurredAt.orderable' },
            { key: 'work-row-review', label: '复核状态', path: 'event.review.status' },
          ],
        },
        { kind: 'qa', id: 'result-report', label: '确定性 Markdown 核查报告', path: 'output.report.content' },
      ],
    },
    {
      id: 'review', label: '人工复核',
      description: '复核决定必须指向当前主体/内容修订；专利程序决定另需 fingerprint、reviewer 和 reason。修订后旧决定仅保留历史，不自动批准新指纹。',
      controls: [
        { kind: 'review-list', id: 'review-current', label: '当前决定与未解决 QA', path: 'output.qa.currentUnresolvedIssues' },
        { kind: 'number', id: 'review-schema-version', label: '复核协议 schemaVersion（固定 1）', path: 'schemaVersion', required: true },
        { kind: 'select', id: 'review-kind', label: '当前核查类型', path: 'kind', required: true, options: kindOptions },
        { kind: 'number', id: 'review-expected-revision', label: '基于的 lineage expectedRevision', path: 'expectedRevision', required: true },
        {
          kind: 'json', id: 'review-decisions', label: '当前复核 decisions（旧主体映射 + patentProcedure 指纹决定）', path: 'decisions', required: true,
          placeholder: '专利程序决定需包含 targetType、targetId、fingerprint、revision、decision、reviewer、reason',
        },
      ],
    },
    {
      id: 'manual-locations', label: '人工定位修订',
      description: '人工定位只记录原文摘录、来源 locator 和当前 claim/material 修订确认；不表示技术特征已经具备，更不形成侵权结论。',
      controls: [
        {
          kind: 'array', id: 'manual-location-list', label: '带当前修订确认的人工定位', path: 'engineRequest.input.manualLocations', minItems: 0,
          itemFields: [
            { kind: 'text', id: 'manual-element-id', label: '候选要素 ID', path: 'elementId', required: true },
            { kind: 'text', id: 'manual-material-id', label: '对照材料 ID', path: 'materialId', required: true },
            { kind: 'number', id: 'manual-claim-revision', label: '权利要求修订号', path: 'claimRevision', required: true },
            { kind: 'number', id: 'manual-material-revision', label: '材料修订号', path: 'materialRevision', required: true },
            { kind: 'textarea', id: 'manual-excerpt', label: '与材料原文完全一致的摘录', path: 'excerpt', required: true },
            ...sourceFields('manual'),
            ...decisionFields('manual-confirmation', 'confirmation'),
          ],
        },
      ],
    },
    {
      id: 'response-delivery', label: '专利答复送达证据',
      description: '只登记用户/宿主提供的外部送达证据，精确绑定 response fingerprint、内容 revision、generation 与采用版本；本地发布回执不适用。',
      controls: [
        { kind: 'number', id: 'response-review-schema', label: '复核协议 schemaVersion（固定 1）', path: 'schemaVersion', required: true },
        { kind: 'select', id: 'response-review-kind', label: '当前类型（patent）', path: 'kind', required: true, options: [{ value: 'patent', label: '专利答复' }] },
        { kind: 'number', id: 'response-review-revision', label: '当前 lineage expectedRevision', path: 'expectedRevision', required: true },
        {
          kind: 'json', id: 'response-delivery-receipt', label: '外部答复送达回执（不含 artifacts/published）', path: 'responseDelivery', required: true,
          placeholder: 'kind=patent-response-delivery；id/responseFingerprint/contentRevision/generationId/adoptedAmendmentVersionId/evidenceSource/receiptReference/deliveredAt/closesDeadlineIds',
        },
        { kind: 'qa', id: 'response-delivery-current', label: '登记后的当前匹配状态与固定不推断边界', path: 'output.result.procedure.currentResponseDelivery' },
      ],
    },
    {
      id: 'subsequent-notice', label: '后续通知与新答复修订',
      description: '通过既有 revise 完整快照追加通知并开启新内容修订；前一周期未闭合期限必须显式完成或由当前精确送达回执关闭。',
      controls: [
        {
          kind: 'json', id: 'subsequent-notice-engine-request', label: '完整 revise engineRequest（含 subsequentNotice）', path: 'engineRequest', required: true,
          placeholder: 'schemaVersion=1、kind=patent、operation=revise、expectedRevision、完整 input、subsequentNotice{id/title/receivedAt/registeredAt/sourceRefs}',
        },
        {
          kind: 'array', id: 'subsequent-notice-sources', label: '本修订引用的授权冻结材料', path: 'sources', minItems: 1,
          itemFields: [
            { kind: 'text', id: 'subsequent-source-id', label: '来源 ID', path: 'sourceId', required: true },
            { kind: 'text', id: 'subsequent-source-path', label: '授权文件路径', path: 'path', required: true },
            { kind: 'select', id: 'subsequent-source-quality', label: '来源质量', path: 'quality', required: true, options: qualityOptions },
          ],
        },
        { kind: 'qa', id: 'subsequent-notice-current', label: '新周期当前答复状态（旧回执仅为历史）', path: 'output.result.procedure.currentResponseDelivery' },
      ],
    },
    {
      id: 'ip-filing-draft', label: '全类型申请书与权利要求书起草',
      description: '输入技术交底材料或创新发明点，按需生成发明专利、实用新型、外观设计、植物新品种、集成电路布图设计、商标及著作权申请书与权利要求书（不适用权利要求书的除外），并自动执行专利法第26条第4款/细则21/22条/引用基础/客体适格性质检。',
      controls: [
        {
          kind: 'select', id: 'filing-type', label: '申请类型', path: 'draft.filingType', required: true,
          options: [
            { value: 'invention', label: '发明专利（含请求书 + 权利要求书 + 说明书 + 摘要）' },
            { value: 'utility-model', label: '实用新型专利（含请求书 + 权利要求书 + 说明书，严控产品形状构造）' },
            { value: 'design', label: '外观设计专利（请求书 + 简要说明 + 视图清单，无权利要求书）' },
            { value: 'plant-variety', label: '植物新品种权（申请书 + 说明书 + DUS 对比表，无权利要求书）' },
            { value: 'ic-layout', label: '集成电路布图设计（登记表 + 简要说明 + 2年期限核查，无权利要求书）' },
            { value: 'trademark', label: '商标注册申请（申请书 + 尼斯分类项目清单，无权利要求书）' },
            { value: 'copyright', label: '著作权登记（一般作品/计算机软件登记表 + 说明书，无权利要求书）' },
          ],
        },
        { kind: 'text', id: 'filing-title', label: '发明创造 / 产品 / 品种 / 商标 / 作品名称', path: 'draft.title', required: true },
        { kind: 'text', id: 'filing-applicant-name', label: '申请人名称', path: 'draft.applicant.name' },
        { kind: 'textarea', id: 'filing-background', label: '背景技术与现有技术缺陷', path: 'draft.backgroundSummary' },
        { kind: 'textarea', id: 'filing-problem', label: '要解决的技术问题', path: 'draft.problemToSolve' },
        { kind: 'json', id: 'filing-prior-art', label: '前序部分（与最接近现有技术共有的必要技术特征，JSON 字符串数组）', path: 'draft.priorArtSharedFeatures' },
        { kind: 'json', id: 'filing-innovation-points', label: '创新发明点清单（JSON 数组：title/description/layer/category/isCore/dependsOnIndex/technicalEffect）', path: 'draft.innovationPoints' },
        { kind: 'qa', id: 'filing-audit-qa', label: '权利要求书代理师级质检与缺失项', path: 'output.drafted.qaIssues' },
      ],
    },
    {
      id: 'artifacts', label: '成果与不可变发布',
      description: 'DOCX/PDF 由宿主从文档模型真实渲染，归档和发布由宿主返回实际路径、字节数与哈希；此处不接受伪造产物记录。',
      controls: [
        { kind: 'number', id: 'delivery-schema-version', label: '交付协议 schemaVersion（固定 1）', path: 'schemaVersion', required: true },
        { kind: 'select', id: 'delivery-kind', label: '当前交付核查类型', path: 'kind', required: true, options: kindOptions },
        { kind: 'number', id: 'delivery-expected-revision', label: '当前 expectedRevision', path: 'expectedRevision', required: true },
        {
          kind: 'select', id: 'delivery-work-product-status', label: '成果状态（final 受当前 QA/证据门禁阻止）', path: 'workProduct.status', required: true,
          options: [{ value: 'draft', label: '工作/测试草稿 draft' }, { value: 'final', label: '正式答复/最终交付 final' }],
        },
        { kind: 'checkbox', id: 'delivery-test-only', label: 'TEST ONLY 测试草稿（final 不可选）', path: 'workProduct.testOnly' },
        { kind: 'text', id: 'delivery-work-product-label', label: '附加成果标记（标准 draft/final 标记始终保留）', path: 'workProduct.label' },
        { kind: 'qa', id: 'delivery-work-product-current', label: '实际输出成果元数据与来源指纹', path: 'output.workProduct' },
        { kind: 'artifact-list', id: 'artifact-current', label: '当前核查与宿主交付成果', path: 'publication.artifacts' },
        { kind: 'qa', id: 'artifact-publication', label: '不可变发布记录（宿主返回）', path: 'publication' },
      ],
    },
  ],
  actions: [
    { id: 'preflight-trademark', executionId: 'ip-cn-trademark-preflight', label: '左右真实图样预检（不生成 checkpoint、报告或成果）', operation: 'run', viewId: 'trademark', requiresConfirmation: true, confirmationLabel: '左右均为授权的真实 PNG/JPEG；预检不作图像相似度、混淆或法律结论' },
    { id: 'run-patent', executionId: 'ip-cn-run', label: '启动专利对照/无效/审查答复底稿', operation: 'run', viewId: 'patent', requiresConfirmation: true, confirmationLabel: '我确认原/候选权项全文、引用组合、双方解释、逐项依据和来源均为人工提供，不形成自动法律结论' },
    { id: 'run-trademark', executionId: 'ip-cn-run', label: '启动商标材料核查', operation: 'run', viewId: 'trademark' },
    { id: 'run-work', executionId: 'ip-cn-run', label: '启动作品证据核查', operation: 'run', viewId: 'work' },
    { id: 'revise-current', executionId: 'ip-cn-revise', label: '基于原始冻结输入创建新修订', operation: 'revise', viewId: 'results', requiresConfirmation: true, confirmationLabel: '旧决定仅保留历史；基于 expectedRevision 创建新内容修订并重新复核' },
    { id: 'review-current', executionId: 'ip-cn-review', label: '提交当前修订人工复核', operation: 'review', viewId: 'review', requiresConfirmation: true, confirmationLabel: '决定绑定当前 revision/fingerprint；代理师只能确认一个采用版本；revise-required 不可仅 acknowledge' },
    { id: 'revise-manual-location', executionId: 'ip-cn-revise', label: '确认人工定位并创建修订', operation: 'revise', viewId: 'manual-locations', requiresConfirmation: true, confirmationLabel: '摘录、locator 与当前 claim/material 修订均已人工核对' },
    { id: 'record-response-delivery', executionId: 'ip-cn-review', label: '追加当前精确答复送达回执', operation: 'review', viewId: 'response-delivery', requiresConfirmation: true, confirmationLabel: '此回执是用户/宿主外部证据，不是本地 publish.artifacts；不推断官方受理或程序结果' },
    { id: 'register-subsequent-notice', executionId: 'ip-cn-revise', label: '登记后续通知并开启新答复修订', operation: 'revise', viewId: 'subsequent-notice', requiresConfirmation: true, confirmationLabel: '前一周期期限均已显式闭合；旧送达回执仅保留历史，新内容必须重新复核' },
    { id: 'draft-ip-filing', executionId: 'ip-cn-draft-filing', label: '生成全类型申请书与权利要求书草稿', operation: 'run', viewId: 'ip-filing-draft' },
    { id: 'deliver-current', executionId: 'ip-cn-deliver', label: '按明确 draft/final 标记生成并发布', operation: 'deliver', viewId: 'artifacts', requiresConfirmation: true, confirmationLabel: 'final 必须通过当前 QA、唯一采用版本和决定性证据门禁；实际文件仅认宿主回执；绝不对外提交' },
  ],
};
