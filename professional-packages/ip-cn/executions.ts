import type { PackCapabilityRequirement, PackExecutionDeclaration } from './pack-contract';

export const IP_CN_HOST_ID = 'myagent:professional-pack-host' as const;

/**
 * Generic host capabilities. Declaring them grants nothing; the host must register, authorize,
 * execute and return real file descriptors. Pure calculation stays in the QuickJS engine.
 */
export const IP_CN_CAPABILITY_REQUIREMENTS: PackCapabilityRequirement[] = [
  { id: 'host.material.freeze', apiVersion: '1.0.0', permission: 'files.read', hosts: [IP_CN_HOST_ID] },
  { id: 'host.image.metadata', apiVersion: '1.0.0', permission: 'files.read', hosts: [IP_CN_HOST_ID] },
  { id: 'host.document.render', apiVersion: '1.0.0', permission: 'documents.write', hosts: [IP_CN_HOST_ID] },
  { id: 'host.archive.create', apiVersion: '1.0.0', permission: 'files.write', hosts: [IP_CN_HOST_ID] },
  { id: 'host.output.publish', apiVersion: '1.0.0', permission: 'files.write', hosts: [IP_CN_HOST_ID] },
];

// Every lineage operation exposes the same material output ID. The host inherits only the
// direct parent's step outputs, so review must carry this verified envelope forward for delivery.
const MATERIAL_METADATA_STEP_ID = 'material-image-metadata';

const freezeAndEnrich = (operation: 'run' | 'revise'): PackExecutionDeclaration['steps'] => [
  {
    id: `${operation}-freeze-materials`, title: '冻结真实来源字节并计算文件哈希', kind: 'capability',
    capabilityId: 'host.material.freeze', input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'frozen',
  },
  {
    id: MATERIAL_METADATA_STEP_ID, title: '从真实 PNG/JPEG 字节解码图样元数据并充实来源引用', kind: 'capability',
    capabilityId: 'host.image.metadata', input: { kind: 'step', stepId: `${operation}-freeze-materials`, path: '$' }, outputKey: 'enriched',
  },
  {
    id: `${operation}-pure-engine`, title: '在 QuickJS 中独立重建各版本完整权项 DAG，重算特征增删改、依据覆盖、答复影响、QA 与报告（无 I/O）', kind: 'engine', operation,
    input: { kind: 'step', stepId: MATERIAL_METADATA_STEP_ID, path: 'engineRequest' }, outputKey: 'review',
  },
];

export const IP_CN_EXECUTIONS: PackExecutionDeclaration[] = [
  {
    id: 'ip-cn-trademark-preflight', operation: 'run', purpose: 'preflight',
    steps: [
      {
        id: 'preflight-freeze-materials', title: '只冻结左右真实商标材料并计算文件哈希', kind: 'capability',
        capabilityId: 'host.material.freeze', input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'frozen',
      },
      {
        id: 'preflight-image-metadata', title: '从左右真实 PNG/JPEG 字节解码图样元数据', kind: 'capability',
        capabilityId: 'host.image.metadata', input: { kind: 'step', stepId: 'preflight-freeze-materials', path: '$' }, outputKey: 'enriched',
      },
      {
        id: 'ip-cn-trademark-preflight', title: '仅输出脱敏文字/商品比较状态与真实图样元数据；不创建 checkpoint、报告或交付发布成果', kind: 'engine', operation: 'run',
        input: { kind: 'step', stepId: 'preflight-image-metadata', path: '$' }, outputKey: 'preflight',
      },
    ],
  },
  { id: 'ip-cn-run', operation: 'run', purpose: 'business', steps: freezeAndEnrich('run') },
  { id: 'ip-cn-revise', operation: 'revise', purpose: 'business', steps: freezeAndEnrich('revise') },
  {
    id: 'ip-cn-review', operation: 'review', purpose: 'business',
    steps: [
      {
        id: MATERIAL_METADATA_STEP_ID, title: '重新核验并携带父任务冻结来源，确保复核后交付仍包含授权材料', kind: 'capability',
        capabilityId: 'host.image.metadata',
        input: { kind: 'reference', source: 'checkpoint', path: `inheritedStepOutputs.${MATERIAL_METADATA_STEP_ID}.output` }, outputKey: 'materials',
      },
      {
        id: 'review-pure-engine', title: '追加绑定当前 revision/fingerprint 的人工决定及代理师采用版本；修订后旧复核永不自动沿用', kind: 'engine', operation: 'review',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'reviewed', requiresReview: true,
      },
    ],
  },
  {
    id: 'ip-cn-deliver', operation: 'deliver', purpose: 'delivery', deliveryScope: 'ordinary',
    steps: [
      {
        id: 'deliver-document-model', title: '重算原始输入、候选版本依据和答复影响并生成 draft/final 模型；final 先执行 QA、唯一采用版本与决定性证据门禁', kind: 'engine', operation: 'deliver',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'document',
      },
      {
        id: 'deliver-human-review', title: '确认同一来源修订、代理师采用版本、重算后的答复影响、QA 与交付边界', kind: 'review',
        input: { kind: 'step', stepId: 'deliver-document-model', path: '$' }, outputKey: 'approved', requiresReview: true,
      },
      {
        id: 'deliver-render-documents', title: '宿主真实渲染 DOCX/PDF 并序列化 JSON/Markdown', kind: 'capability',
        capabilityId: 'host.document.render', input: { kind: 'step', stepId: 'deliver-human-review', path: 'input.documentModel' }, outputKey: 'rendered',
      },
      {
        id: 'deliver-archive', title: '宿主校验真实产物哈希并创建不可变清单归档', kind: 'capability',
        capabilityId: 'host.archive.create', input: { kind: 'step', stepId: 'deliver-render-documents', path: '$' }, outputKey: 'archive',
      },
      {
        id: 'deliver-publish', title: '宿主以新 generation 不可变发布且不自动对外提交', kind: 'capability',
        capabilityId: 'host.output.publish', input: { kind: 'step', stepId: 'deliver-archive', path: '$' }, outputKey: 'publication',
      },
      {
        id: 'record-publication', title: '将真实发布回执写入知识产权历史，不以计划冒充成果', kind: 'engine', operation: 'deliver',
        input: { kind: 'step', stepId: 'deliver-publish', path: '$' }, outputKey: 'recorded',
      },
    ],
  },
  {
    id: 'ip-cn-draft-filing', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'draft-ip-filing-engine', title: '按材料与创新发明点起草 7 类知识产权申请书、权利要求书并执行法条级质检', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-draft-specification', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'draft-spec-engine', title: '生成规范说明书与≤300字摘要，并执行专利法第26条第3/4款支持度与充分公开核查', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-patentability-check', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'patentability-engine', title: '执行新颖性单独对比与创造性“三步法”特征比对及从属特征并入建议', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-oa-response', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'oa-response-engine', title: '起草 OA 意见陈述书与修改对照表，执行专利法第33条超范围及禁止反悔风控', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-fto-analysis', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'fto-analysis-engine', title: '执行 FTO 全面覆盖/等同三要素/捐献/禁止反悔/第67条现有技术抗辩与规避设计分析', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-portfolio-strategy', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'portfolio-strategy-engine', title: '规划企业 IP 组合战略（同日双报/PCT优先权/商标防御矩阵）并评估护城河得分', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-prior-art-chart', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'prior-art-chart-engine', title: '构建 CNIPA 逐特征现有技术对照表（Claim Chart）、最接近对比文件排序与规避设计矩阵', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-defense-matrix', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'defense-matrix-engine', title: '按 CN-IP-STANDARDS-2026 生成尼斯分类跨类防御矩阵与外观设计六面视图人工核查清单', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-claim-tree', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'claim-tree-engine', title: '校验权利要求依赖树（循环/缺失/多引多违反细则第22条）并渲染纯矢量 SVG 拓扑图', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-global-timeline', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'global-timeline-engine', title: '推算巴黎公约/PCT 全球优先权与 30/31 月国家阶段期限表及同日双报节点', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-claim-scope', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'claim-scope-engine', title: '量化评估权利要求保护范围宽窄度并对比修改前后扩缩风险', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
  {
    id: 'ip-cn-infringement-pct', operation: 'run', purpose: 'business',
    steps: [
      {
        id: 'infringement-pct-engine', title: '专利全面覆盖/等同原则侵权判定打分卡及 PCT 中英双语权利要求一致性核查', kind: 'engine', operation: 'run',
        input: { kind: 'reference', source: 'input', path: '$' }, outputKey: 'drafted',
      },
    ],
  },
];
