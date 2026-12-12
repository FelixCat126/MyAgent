import type { RolePackManifest } from '../types';

const ipReviewDecisionSchema = {
  type: 'object',
  required: ['status', 'subjectRevision'],
  properties: {
    status: { type: 'string', enum: ['pending', 'confirmed', 'rejected'] },
    subjectRevision: { type: 'integer', minimum: 1 },
    reviewer: { type: 'string', minLength: 1 },
    decidedAt: { type: 'string', format: 'date-time' },
    note: { type: 'string', minLength: 1 },
  },
  additionalProperties: false,
};

const ipSourceSchema = {
  type: 'object',
  required: ['id', 'quality', 'locator', 'excerpt'],
  properties: {
    id: { type: 'string', minLength: 1 },
    quality: { type: 'string', enum: ['original', 'verified-copy', 'unverified-copy', 'ocr', 'manual', 'unknown'] },
    title: { type: 'string', minLength: 1 },
    uri: { type: 'string', format: 'uri' },
    locator: { type: 'string', minLength: 1 },
    excerpt: { type: 'string', minLength: 1 },
    sha256: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' },
    mimeType: { type: 'string', minLength: 1 },
    capturedAt: { type: 'string', format: 'date-time' },
    ocr: { type: 'boolean' },
    truncated: { type: 'boolean' },
    warnings: {
      type: 'array',
      items: {
        type: 'object',
        required: ['code', 'message'],
        properties: {
          code: { type: 'string', enum: ['ocr', 'truncation', 'source-quality', 'other'] },
          message: { type: 'string', minLength: 1 },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
};

const ipSourceListSchema = {
  type: 'array',
  items: ipSourceSchema,
  uniqueItems: true,
};

const trademarkImageSchema = {
  type: 'object',
  required: ['uri', 'mimeType', 'width', 'height', 'byteLength', 'sha256', 'source'],
  properties: {
    uri: { type: 'string', format: 'uri' },
    mimeType: { type: 'string', enum: ['image/png', 'image/jpeg'] },
    width: { type: 'integer', minimum: 1 },
    height: { type: 'integer', minimum: 1 },
    byteLength: { type: 'integer', minimum: 1 },
    sha256: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' },
    source: ipSourceSchema,
  },
  additionalProperties: false,
};

const goodsServiceItemSchema = {
  type: 'object',
  required: ['id', 'description', 'classNumber', 'classificationVersion', 'sources'],
  properties: {
    id: { type: 'string', minLength: 1 },
    description: { type: 'string', minLength: 1 },
    classNumber: { type: 'integer', minimum: 1, maximum: 45 },
    classificationVersion: { type: 'string', minLength: 1 },
    subclass: { type: 'string', minLength: 1 },
    sources: { ...ipSourceListSchema, minItems: 1 },
  },
  additionalProperties: false,
};

const trademarkSignSchema = {
  type: 'object',
  required: ['id', 'sources', 'revision', 'review'],
  properties: {
    id: { type: 'string', minLength: 1 },
    text: { type: 'string' },
    image: trademarkImageSchema,
    goods: { type: 'array', items: goodsServiceItemSchema },
    sources: { ...ipSourceListSchema, minItems: 1 },
    revision: { type: 'integer', minimum: 1 },
    review: ipReviewDecisionSchema,
  },
  additionalProperties: false,
};

const patentEvalInput = {
  patentId: 'CN-PATENT-2026-001',
  claimId: 'CLAIM-1',
  claimNumber: '1',
  claimRevision: 3,
  claimKind: 'independent',
  claimText: '一种检测装置，包括壳体；设置于所述壳体内的传感器。',
  claimSource: {
    id: 'PATENT-PDF', quality: 'verified-copy', title: '涉案专利权利要求书', uri: 'file:///matters/ip/patent.pdf',
    locator: '权利要求书第1页第1项', excerpt: '一种检测装置，包括壳体；设置于所述壳体内的传感器。',
    sha256: '1111111111111111111111111111111111111111111111111111111111111111', mimeType: 'application/pdf', capturedAt: '2026-01-10T08:00:00Z', ocr: false, truncated: false,
  },
  claimConfirmation: { status: 'confirmed', subjectRevision: 3, reviewer: '复核员甲', decidedAt: '2026-01-11T09:00:00+08:00' },
  references: [],
  materialId: 'PRODUCT-MANUAL-R2',
  materialRevision: 2,
  materialSource: {
    id: 'PRODUCT-MANUAL', quality: 'original', title: '被核对产品说明书', uri: 'file:///matters/ip/product-manual.pdf',
    locator: '说明书第4页第2段', excerpt: '设置于所述壳体内的传感器。',
    sha256: '2222222222222222222222222222222222222222222222222222222222222222', mimeType: 'application/pdf', capturedAt: '2026-01-12T08:00:00Z', ocr: false, truncated: false,
  },
  normalization: 'none',
  locations: [{
    elementId: 'CLAIM-1:element:1', elementText: '设置于所述壳体内的传感器。', start: 12, end: 25,
    status: 'located', basis: 'verbatim', materialExcerpt: '设置于所述壳体内的传感器。',
    source: {
      id: 'PRODUCT-MANUAL', quality: 'original', title: '被核对产品说明书', uri: 'file:///matters/ip/product-manual.pdf',
      locator: '说明书第4页第2段', excerpt: '设置于所述壳体内的传感器。',
      sha256: '2222222222222222222222222222222222222222222222222222222222222222', mimeType: 'application/pdf', capturedAt: '2026-01-12T08:00:00Z', ocr: false, truncated: false,
    },
    review: { status: 'confirmed', subjectRevision: 2, reviewer: '复核员甲', decidedAt: '2026-01-13T09:00:00+08:00' },
  }],
};

const trademarkLeftSource = {
  id: 'TM-LEFT-FILE', quality: 'original', title: '左侧商标档案', uri: 'file:///matters/ip/tm-left.pdf',
  locator: '档案第1页', excerpt: '文字“云 岭Ａ”；第35类：广告宣传；商业管理辅助。',
  sha256: '3333333333333333333333333333333333333333333333333333333333333333', mimeType: 'application/pdf', capturedAt: '2026-02-01T08:00:00Z', ocr: false, truncated: false,
};

const trademarkRightSource = {
  id: 'TM-RIGHT-FILE', quality: 'verified-copy', title: '右侧商标档案', uri: 'file:///matters/ip/tm-right.pdf',
  locator: '档案第2页', excerpt: '文字“云岭a”；第35类：广告宣传；商业管理辅助。',
  sha256: '4444444444444444444444444444444444444444444444444444444444444444', mimeType: 'application/pdf', capturedAt: '2026-02-02T08:00:00Z', ocr: false, truncated: false,
};

const trademarkEvalInput = {
  left: {
    id: 'TM-LEFT', text: '云 岭Ａ',
    image: {
      uri: 'file:///matters/ip/tm-left.png', mimeType: 'image/png', width: 480, height: 480, byteLength: 18234,
      sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      source: { ...trademarkLeftSource, id: 'TM-LEFT-IMAGE', uri: 'file:///matters/ip/tm-left.png', locator: '左侧图样 PNG', excerpt: '左侧原始图样，480×480 像素。', sha256: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', mimeType: 'image/png' },
    },
    goods: [{ id: 'L-3501', description: '广告宣传；商业管理辅助', classNumber: 35, classificationVersion: 'Nice-2026', sources: [trademarkLeftSource] }],
    sources: [trademarkLeftSource], revision: 4,
    review: { status: 'confirmed', subjectRevision: 4, reviewer: '复核员乙', decidedAt: '2026-02-03T09:00:00+08:00' },
  },
  right: {
    id: 'TM-RIGHT', text: '云岭a',
    image: {
      uri: 'file:///matters/ip/tm-right.jpg', mimeType: 'image/jpeg', width: 600, height: 600, byteLength: 23120,
      sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
      source: { ...trademarkRightSource, id: 'TM-RIGHT-IMAGE', uri: 'file:///matters/ip/tm-right.jpg', locator: '右侧图样 JPEG', excerpt: '右侧核验副本图样，600×600 像素。', sha256: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', mimeType: 'image/jpeg' },
    },
    goods: [{ id: 'R-3501', description: '广告宣传；商业管理辅助', classNumber: 35, classificationVersion: 'Nice-2026', sources: [trademarkRightSource] }],
    sources: [trademarkRightSource], revision: 2,
    review: { status: 'confirmed', subjectRevision: 2, reviewer: '复核员乙', decidedAt: '2026-02-03T09:05:00+08:00' },
  },
  text: {
    status: 'same', leftOriginal: '云 岭Ａ', rightOriginal: '云岭a', leftNormalized: '云岭a', rightNormalized: '云岭a',
    normalization: ['nfkc', 'remove-unicode-whitespace', 'latin-lower-case'],
  },
  goodsRows: [{
    id: 'goods:L-3501:R-3501', kind: 'exact-description', classNumber: 35, classificationVersion: 'Nice-2026',
    leftItemId: 'L-3501', rightItemId: 'R-3501', leftDescription: '广告宣传；商业管理辅助', rightDescription: '广告宣传；商业管理辅助',
    leftNormalizedDescription: '广告宣传;商业管理辅助', rightNormalizedDescription: '广告宣传;商业管理辅助',
    sources: [trademarkLeftSource, trademarkRightSource],
  }],
};

const workEvalInput = {
  workId: 'WORK-SOFTWARE-001',
  events: [
    {
      id: 'EVENT-CREATION-YEAR', kind: 'creation-claim', occurredAt: '2024', datePrecision: 'year', description: '作者手稿主张作品创作于2024年。',
      sources: [{ id: 'MANUSCRIPT', quality: 'verified-copy', title: '作者手稿', uri: 'file:///matters/ip/manuscript.pdf', locator: '手稿末页日期栏', excerpt: '本作品创作于2024年。', sha256: '5555555555555555555555555555555555555555555555555555555555555555', mimeType: 'application/pdf', capturedAt: '2026-03-01T08:00:00Z', ocr: false, truncated: false }],
      revision: 1, review: { status: 'confirmed', subjectRevision: 1, reviewer: '复核员丙', decidedAt: '2026-03-02T09:00:00+08:00' },
    },
    {
      id: 'EVENT-FIXATION-MONTH', kind: 'fixation', occurredAt: '2024-03', datePrecision: 'month', description: '源代码归档记录主张2024年3月完成固定。',
      sources: [{ id: 'SOURCE-ARCHIVE', quality: 'original', title: '源代码归档记录', uri: 'file:///matters/ip/source-archive.txt', locator: '归档记录第1行', excerpt: '2024-03 源代码归档。', sha256: '6666666666666666666666666666666666666666666666666666666666666666', mimeType: 'text/plain', capturedAt: '2026-03-01T08:05:00Z', ocr: false, truncated: false }],
      revision: 2, review: { status: 'confirmed', subjectRevision: 2, reviewer: '复核员丙', decidedAt: '2026-03-02T09:05:00+08:00' },
    },
  ],
  conflicts: [], earliestStatus: 'ambiguous', excludedUnsourcedEventIds: [], excludedUnknownDateEventIds: [],
};

export const IP_CN_ROLE_PACK: RolePackManifest = {
  id: 'ip-cn',
  version: '1.0.0',
  apiVersion: '1.0.0',
  name: '知识产权材料核查与对照助手',
  description: '面向中国知识产权材料的来源约束型核查包，覆盖专利权利要求对照、商标图样与商品对比、作品证据时间线，不自动形成法律结论。',
  instructions: {
    system: '你是知识产权材料核查与对照助手。仅依据用户提供的材料、真实来源和明确复核记录工作，区分原文、确定性处理结果与待核查事项。禁止自动作出侵权或不侵权、专利无效或有效、商标近似或不近似、混淆可能性、权属或优先权等结论，不预测行政或司法结果。',
    guidelines: [
      '每项材料保留来源 ID、质量、标题、可人工定位的位置、原文摘录、哈希、采集时间和修订号；OCR、截断、未经核验副本及来源冲突必须显著警告，未识别不等于不存在。',
      '专利权利要求先保留完整原文和引用关系，再按明确边界生成候选分段；必须由用户显式选择权利要求且当前修订已确认，对照仅记录 verbatim、normalized-verbatim 或经确认的人工定位，未定位不等于未具备技术特征。',
      '商标图样只保留用户实际提供图样的 URI、MIME、尺寸、字节数、SHA-256 和来源，不生成或想象图样内容；文字只按明示规范化步骤比较相同、不同或未知。',
      '商品与服务逐项保留原始描述、类别和分类版本；只有相同类别且分类版本一致时才形成精确描述或同类交集行，版本不一致不得合并，更不得据此自动判断近似或混淆。',
      '作品证据时间线保留发生、抓取和记录时间及其原始精度；无时区时间、未知日期和无来源事件不得擅自补齐，冲突并列展示，多个可能最早的有来源主张不得任选其一。',
      '所有对照行和时间线决定关联当前材料修订及人工复核状态；报告只呈现材料核查、差异、缺口和 QA，不将 same、different、located 或 unlocated 转写为侵权、无效、近似、混淆或权属结论。',
    ],
    outputContract: '按任务类型输出来源与质量清单、专利权利要求候选分段及逐项定位、商标图样真实元数据与商品/服务对比、作品证据时间线及冲突、未决复核和 QA；始终附“仅供人工复核，不构成法律意见”的边界。',
  },
  schemas: {
    'ip-source': ipSourceSchema,
    'patent-claim-comparison': {
      type: 'object',
      required: ['patentId', 'claimId', 'claimNumber', 'claimRevision', 'claimKind', 'claimText', 'claimSource', 'claimConfirmation', 'materialId', 'materialRevision', 'materialSource', 'normalization', 'locations'],
      properties: {
        patentId: { type: 'string', minLength: 1 },
        claimId: { type: 'string', minLength: 1 },
        claimNumber: { type: 'string', minLength: 1 },
        claimRevision: { type: 'integer', minimum: 1 },
        claimKind: { type: 'string', enum: ['independent', 'dependent', 'unknown'] },
        claimText: { type: 'string', minLength: 1 },
        claimSource: ipSourceSchema,
        claimConfirmation: ipReviewDecisionSchema,
        references: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true },
        materialId: { type: 'string', minLength: 1 },
        materialRevision: { type: 'integer', minimum: 1 },
        materialSource: ipSourceSchema,
        normalization: { type: 'string', enum: ['none', 'nfkc-whitespace'] },
        locations: {
          type: 'array', minItems: 1,
          items: {
            type: 'object',
            required: ['elementId', 'elementText', 'start', 'end', 'status', 'review'],
            properties: {
              elementId: { type: 'string', minLength: 1 },
              elementText: { type: 'string', minLength: 1 },
              start: { type: 'integer', minimum: 0 },
              end: { type: 'integer', minimum: 1 },
              status: { type: 'string', enum: ['located', 'unlocated'] },
              basis: { type: 'string', enum: ['verbatim', 'normalized-verbatim', 'manual'] },
              materialExcerpt: { type: 'string', minLength: 1 },
              source: ipSourceSchema,
              review: ipReviewDecisionSchema,
              note: { type: 'string', minLength: 1 },
            },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
    'trademark-comparison': {
      type: 'object',
      required: ['left', 'right', 'text', 'goodsRows'],
      properties: {
        left: trademarkSignSchema,
        right: trademarkSignSchema,
        text: {
          type: 'object',
          required: ['status', 'normalization'],
          properties: {
            status: { type: 'string', enum: ['same', 'different', 'unknown'] },
            leftOriginal: { type: 'string' }, rightOriginal: { type: 'string' },
            leftNormalized: { type: 'string' }, rightNormalized: { type: 'string' },
            normalization: { type: 'array', items: { type: 'string', enum: ['nfkc', 'remove-unicode-whitespace', 'latin-lower-case'] }, uniqueItems: true },
          },
          additionalProperties: false,
        },
        goodsRows: {
          type: 'array',
          items: {
            type: 'object',
            required: ['id', 'kind', 'classNumber', 'classificationVersion', 'leftItemId', 'rightItemId', 'leftDescription', 'rightDescription', 'leftNormalizedDescription', 'rightNormalizedDescription', 'sources'],
            properties: {
              id: { type: 'string', minLength: 1 },
              kind: { type: 'string', enum: ['exact-description', 'same-class-intersection'] },
              classNumber: { type: 'integer', minimum: 1, maximum: 45 },
              classificationVersion: { type: 'string', minLength: 1 },
              leftItemId: { type: 'string', minLength: 1 }, rightItemId: { type: 'string', minLength: 1 },
              leftDescription: { type: 'string', minLength: 1 }, rightDescription: { type: 'string', minLength: 1 },
              leftNormalizedDescription: { type: 'string', minLength: 1 }, rightNormalizedDescription: { type: 'string', minLength: 1 },
              sources: { ...ipSourceListSchema, minItems: 2 },
            },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
    'work-evidence-timeline': {
      type: 'object',
      required: ['workId', 'events', 'conflicts', 'earliestStatus', 'excludedUnsourcedEventIds', 'excludedUnknownDateEventIds'],
      properties: {
        workId: { type: 'string', minLength: 1 },
        events: {
          type: 'array', minItems: 1,
          items: {
            type: 'object',
            required: ['id', 'kind', 'occurredAt', 'datePrecision', 'sources', 'revision', 'review'],
            properties: {
              id: { type: 'string', minLength: 1 },
              kind: { type: 'string', enum: ['creation-claim', 'fixation', 'publication', 'registration', 'license', 'capture', 'record'] },
              occurredAt: { type: 'string', minLength: 1 },
              capturedAt: { type: 'string', minLength: 1 },
              recordedAt: { type: 'string', minLength: 1 },
              datePrecision: { type: 'string', enum: ['unknown', 'year', 'month', 'day', 'instant'] },
              assertionKey: { type: 'string', minLength: 1 },
              description: { type: 'string', minLength: 1 },
              sources: ipSourceListSchema,
              revision: { type: 'integer', minimum: 1 },
              review: ipReviewDecisionSchema,
            },
            additionalProperties: false,
          },
        },
        conflicts: {
          type: 'array',
          items: {
            type: 'object', required: ['id', 'kind', 'eventIds'],
            properties: {
              id: { type: 'string', minLength: 1 },
              kind: { type: 'string', enum: ['creation-claim', 'fixation', 'publication', 'registration', 'license', 'capture', 'record'] },
              eventIds: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 2, uniqueItems: true },
            },
            additionalProperties: false,
          },
        },
        earliestStatus: { type: 'string', enum: ['answered', 'no-sourced-date', 'ambiguous'] },
        excludedUnsourcedEventIds: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true },
        excludedUnknownDateEventIds: { type: 'array', items: { type: 'string', minLength: 1 }, uniqueItems: true },
      },
      additionalProperties: false,
    },
    'ip-delivery-record': {
      type: 'object',
      required: ['deliveryId', 'kind', 'sourceRevision', 'outputVersion', 'reviewStatus', 'sourceIds', 'artifacts'],
      properties: {
        deliveryId: { type: 'string', minLength: 1 },
        kind: { type: 'string', enum: ['patent', 'trademark', 'work'] },
        sourceRevision: { type: 'integer', minimum: 1 },
        outputVersion: { type: 'string', minLength: 1 },
        reviewStatus: { type: 'string', enum: ['confirmed'] },
        sourceIds: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, uniqueItems: true },
        artifacts: {
          type: 'array', minItems: 1,
          items: {
            type: 'object', required: ['path', 'sha256'],
            properties: { path: { type: 'string', minLength: 1 }, sha256: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' } },
            additionalProperties: false,
          },
        },
      },
      additionalProperties: false,
    },
  },
  intents: [
    { id: 'patent-claim-review', name: '专利权利要求对照', description: '保留完整权利要求、候选分段、材料定位和当前修订复核，不判断侵权或无效。', inputSchemaRef: 'patent-claim-comparison', outputSchemaRef: 'patent-claim-comparison', workflowRef: 'ip-review-workflow' },
    { id: 'trademark-material-review', name: '商标图样与商品对比', description: '比较明示文字和商品分类并保留真实图样元数据，不判断近似或混淆。', inputSchemaRef: 'trademark-comparison', outputSchemaRef: 'trademark-comparison', workflowRef: 'ip-review-workflow' },
    { id: 'work-evidence-review', name: '作品证据时间线', description: '按来源和日期精度排列作品证据主张并保留冲突，不判断权属。', inputSchemaRef: 'work-evidence-timeline', outputSchemaRef: 'work-evidence-timeline', workflowRef: 'ip-review-workflow' },
    { id: 'ip-delivery', name: '知识产权核查交付', description: '从同一来源修订生成经复核的核查报告、来源清单和哈希清单。', inputSchemaRef: 'ip-delivery-record', outputSchemaRef: 'ip-delivery-record', workflowRef: 'ip-delivery-workflow' },
  ],
  workflows: [
    {
      id: 'ip-review-workflow', name: '知识产权材料核查工作流', description: '引用主机确定性知识产权核查能力，按任务类型保留来源、对照边界和人工复核。', ref: 'ip.review',
      steps: [
        { id: 'source-intake', title: '固化来源和质量', instructions: '读取用户材料，保留来源定位、摘录、哈希、采集时间、修订及 OCR/截断/质量警告，不联网补造材料。', outputSchemaRef: 'ip-source' },
        { id: 'patent-chart', title: '专利权利要求对照', instructions: '专利任务保留完整原文和引用关系，仅在显式选择及当前修订确认后生成候选分段与定位行；未定位不作否定判断。', outputSchemaRef: 'patent-claim-comparison' },
        { id: 'trademark-comparison', title: '商标图样与商品对比', instructions: '商标任务仅保留真实图样元数据，按明示规范化比较文字，并在相同分类版本下比较商品/服务描述。', outputSchemaRef: 'trademark-comparison' },
        { id: 'work-timeline', title: '作品证据时间线', instructions: '作品任务保留日期原始精度、无来源和未知日期，冲突及可能最早主张并列，不自动选定权属或优先顺序。', outputSchemaRef: 'work-evidence-timeline' },
        { id: 'source-qa', title: '执行确定性核查并复核', instructions: '调用主机来源核查工具汇总来源警告和未决复核；不得生成侵权、无效、近似、混淆或权属结论。', toolRefs: ['ip-review'], requiresReview: true },
      ],
    },
    {
      id: 'ip-delivery-workflow', name: '知识产权核查交付工作流', description: '引用主机交付能力，只汇编同一来源修订且经复核的核查成果。', ref: 'ip.delivery',
      steps: [
        { id: 'freeze', title: '冻结来源修订', instructions: '确认材料类型、sourceRevision、来源 ID 和复核状态，未决项不得因打包自动批准。', outputSchemaRef: 'ip-delivery-record', requiresReview: true },
        { id: 'export', title: '生成核查交付', instructions: '输出报告、来源清单、QA 和产物哈希；保留免责声明，不自动向行政机关、法院或第三方发送。', toolRefs: ['ip-delivery'], outputSchemaRef: 'ip-delivery-record', requiresReview: true },
      ],
    },
  ],
  tools: [
    { id: 'ip-review', name: '知识产权确定性核查', description: '引用主机专利、商标和作品来源核查工具，不生成法律结论。', target: 'ip.review.run', permissions: ['files.read', 'documents.write', 'tools.invoke'] },
    { id: 'ip-delivery', name: '知识产权核查交付', description: '引用主机同修订交付工具，生成来源清单、报告和产物哈希。', target: 'ip.delivery.run', permissions: ['files.read', 'documents.write', 'tools.invoke'] },
  ],
  capabilities: [
    { id: 'ip-source-prompt', name: '来源核查与法律边界提示词', description: '约束三类材料对照并禁止自动侵权、无效、近似、混淆和权属结论。', kind: 'prompt', ref: 'instructions' },
    { id: 'ip-source-data', name: '知识产权来源模式', description: '记录定位、摘录、质量、哈希、采集时间和警告。', kind: 'data', ref: 'ip-source' },
    { id: 'patent-claim-data', name: '专利权利要求对照模式', description: '保存完整原文、候选分段、定位依据和修订复核。', kind: 'data', ref: 'patent-claim-comparison' },
    { id: 'trademark-comparison-data', name: '商标材料对比模式', description: '保存图样元数据、规范化文字和商品分类对比。', kind: 'data', ref: 'trademark-comparison' },
    { id: 'work-timeline-data', name: '作品证据时间线模式', description: '保存来源事件、日期精度、冲突和最早主张状态。', kind: 'data', ref: 'work-evidence-timeline' },
    { id: 'ip-review-workflow-capability', name: '知识产权核查工作流', description: '按专利、商标和作品任务执行来源约束核查。', kind: 'workflow', ref: 'ip-review-workflow' },
    { id: 'ip-delivery-workflow-capability', name: '知识产权交付工作流', description: '冻结来源修订并复核交付。', kind: 'workflow', ref: 'ip-delivery-workflow' },
    { id: 'ip-review-tool-capability', name: '主机核查工具', description: '引用 ip.review.run。', kind: 'tool', ref: 'ip-review' },
    { id: 'ip-delivery-tool-capability', name: '主机交付工具', description: '引用 ip.delivery.run。', kind: 'tool', ref: 'ip-delivery' },
    { id: 'ip-report-template-capability', name: '知识产权核查报告', description: '覆盖三类对照、来源 QA 和人工复核边界。', kind: 'document', ref: 'ip-review-report' },
    { id: 'patent-check-capability', name: '专利对照结构校验', description: '检查权利要求来源、偏移、定位和修订复核。', kind: 'analysis', ref: 'patent-claim-schema-check' },
    { id: 'trademark-check-capability', name: '商标对比结构校验', description: '检查真实图样元数据、文字状态和商品分类版本。', kind: 'analysis', ref: 'trademark-comparison-schema-check' },
    { id: 'work-check-capability', name: '作品时间线结构校验', description: '检查来源事件、日期精度、冲突和歧义状态。', kind: 'analysis', ref: 'work-timeline-schema-check' },
  ],
  permissions: ['files.read', 'documents.write', 'tools.invoke'],
  templates: [{
    id: 'ip-review-report', name: '知识产权材料核查报告', description: '按任务类型呈现来源、对照、时间线、QA 和复核，不形成法律结论。', format: 'markdown',
    variables: [
      { name: 'matterName', description: '核查事项和材料类型', required: true },
      { name: 'sourceInventory', description: '来源定位、质量、哈希和警告', required: true },
      { name: 'patentRows', description: '专利完整原文、候选分段及定位行', required: true },
      { name: 'trademarkRows', description: '商标文字、图样元数据和商品分类对比', required: true },
      { name: 'workTimeline', description: '作品事件、日期精度、冲突和排除项', required: true },
      { name: 'qaItems', description: '缺口、未决复核和 QA', required: true },
    ],
    body: '# {{matterName}}知识产权材料核查报告\n\n> 本报告仅呈现确定性材料处理、来源定位与人工复核状态，不构成法律意见。\n\n## 来源与质量\n{{sourceInventory}}\n\n## 专利权利要求对照\n{{patentRows}}\n\n未定位不等于未具备该特征；候选分段不替代权利要求完整原文。\n\n## 商标图样与商品/服务对比\n{{trademarkRows}}\n\n图样仅列真实元数据；same/different 与同类交集不等于近似或混淆结论。\n\n## 作品证据时间线\n{{workTimeline}}\n\n无来源、未知日期和冲突均须保留；最早有来源主张不等于权属结论。\n\n## QA 与人工复核\n{{qaItems}}\n\n- [ ] 已对照原始材料和当前修订\n- [ ] OCR、截断和来源质量警告已复核\n- [ ] 未自动作出侵权、无效、近似、混淆或权属结论',
  }],
  checks: [
    { id: 'patent-claim-schema-check', name: '专利权利要求对照校验', description: '校验完整原文、来源、候选偏移、定位依据和当前修订复核，并拒绝额外结论字段。', kind: 'json-schema', schemaRef: 'patent-claim-comparison' },
    { id: 'trademark-comparison-schema-check', name: '商标材料对比校验', description: '校验图样真实元数据、文字规范化、商品分类和来源，并拒绝额外结论字段。', kind: 'json-schema', schemaRef: 'trademark-comparison' },
    { id: 'work-timeline-schema-check', name: '作品证据时间线校验', description: '校验事件来源、日期精度、冲突和歧义状态，并拒绝额外权属字段。', kind: 'json-schema', schemaRef: 'work-evidence-timeline' },
    { id: 'ip-delivery-schema-check', name: '知识产权核查交付校验', description: '校验来源修订、复核状态、来源 ID 和交付产物哈希。', kind: 'json-schema', schemaRef: 'ip-delivery-record' },
  ],
  evalCases: [
    {
      id: 'patent-verbatim-location-reviewed', name: '专利候选要素保留原文定位和复核', description: '权利要求第二候选段的 UTF-16 偏移为 12 至 25，并在产品说明书中逐字定位。', checkId: 'patent-claim-schema-check',
      input: patentEvalInput,
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'patent-auto-infringement-rejected', name: '专利对照不得附带自动侵权结论', description: '即使来源和定位结构完整，额外的不侵权结论字段仍被封闭 schema 拒绝。', checkId: 'patent-claim-schema-check',
      input: { ...patentEvalInput, infringementConclusion: 'not-infringing' },
      expected: { passed: false, issueCodes: ['additional-property'], output: { valid: false } },
    },
    {
      id: 'trademark-metadata-and-goods-reviewed', name: '商标图样元数据与同版商品描述可核对', description: '两侧文字只在明示规范化后相同，图样保留真实元数据，商品在第35类同一分类版本下比较。', checkId: 'trademark-comparison-schema-check',
      input: trademarkEvalInput,
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'trademark-auto-confusion-rejected', name: '商标材料对比不得附带自动混淆结论', description: '确定性文字和商品对比不能升级为混淆可能性判断。', checkId: 'trademark-comparison-schema-check',
      input: { ...trademarkEvalInput, confusionConclusion: 'likely-confusing' },
      expected: { passed: false, issueCodes: ['additional-property'], output: { valid: false } },
    },
    {
      id: 'work-earliest-assertion-ambiguous', name: '作品时间线保留可能最早的多个主张', description: '2024 年创作主张与 2024 年 3 月固定主张的时间范围重叠，不自动任选最早事件。', checkId: 'work-timeline-schema-check',
      input: workEvalInput,
      expected: { passed: true, issueCodes: [], output: { valid: true } },
    },
    {
      id: 'work-auto-ownership-rejected', name: '作品证据时间线不得附带自动权属结论', description: '时间线只保留来源主张和冲突，额外权属结论字段不能通过检查。', checkId: 'work-timeline-schema-check',
      input: { ...workEvalInput, ownershipConclusion: 'owned-by-claimant' },
      expected: { passed: false, issueCodes: ['additional-property'], output: { valid: false } },
    },
  ],
};

export const IP_CN_MANIFEST = IP_CN_ROLE_PACK;
