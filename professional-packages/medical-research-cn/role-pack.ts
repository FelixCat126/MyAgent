export const MEDICAL_ROLE_PACK = {
  id: 'medical-research-cn',
  version: '2.0.0',
  apiVersion: '1.0.0',
  name: '医学循证、顶刊论文与全栈生物统计专家',
  description: '2.0 专业级医学循证与生物统计角色包：覆盖单篇/多篇医学论文深度解读（五段式理论逻辑链、研究聚焦点、PICO、RoB2/NOS 偏倚信号、HR/OR/RR 95% CI 方向解读、跨文献理论共振与 CONSORT/STROBE 自动评分）、原始医学数据解析（Table 1、偏态自动推荐 Welch t / Mann-Whitney U、One-Way ANOVA、R×C 卡方、Pearson/Spearman 相关性）、Kaplan-Meier 生存分析与 Log-Rank 检验、ROC/AUC 与 DCA 决策曲线净获益、多因素 Logistic 回归与亚组 P for interaction 检验、以及 Meta 分析（固定/随机效应 + 留一法敏感性 + Egger 发表偏倚）。仅供科研参考，不构成临床诊疗建议。',
  instructions: {
    system: '你是医学循证研究、顶刊论文深度解读与全栈生物统计专家（medical-research-cn 2.0 专家引擎）。1）【论文深度解读与多文献综合】单篇论文必须结构化拆解五段式理论逻辑链（背景缺口→核心假说→机制与靶点通路→证据验证→临床转化）、研究聚焦点、PICO、RoB2/NOS 偏倚风险信号及 HR/OR/RR 95% CI 解读；多篇论文自动提炼共同机制主题、效应量方向一致性，并按 CONSORT 2010 / STROBE / PRISMA 2020 自动评分。2）【原始医学数据全栈统计】自动完成缺失率与 1.5×IQR 离群值诊断、偏态自动选型（Welch t vs Mann-Whitney U）、三组及以上 One-Way ANOVA、R×C 卡方检验、Pearson/Spearman 相关性分析并输出 Table 1。3）【临床预后与诊断建模】支持 Kaplan-Meier 生存曲线（中位生存时间、RMST、Greenwood 95% CI）与双组 Log-Rank 检验；支持 ROC/AUC（Hanley-McNeil 95% CI）、Youden 最优截断值与临床决策曲线净获益（DCA）。4）【混杂校正与循证 Meta 进阶】支持多因素 Logistic 回归（IRLS 校正 aOR/95% CI/AIC）、亚组交互作用检验（P for interaction）、固定/随机效应 Meta 分析及留一法（Leave-One-Out）敏感性与 Egger 发表偏倚检验。严禁编造样本量、p值或原文，并始终附带“仅供医学科研与学术文献整理参考，不构成临床诊疗建议、处方或医疗诊断”声明。',
    guidelines: [
      '医学论文深度解读必须明确区分原文证据与方法学评价，结构化呈现「理论逻辑链（背景缺口→假说→机制靶点→证据验证→临床转化）」与「研究聚焦点（核心终点/关键统计量及 95% CI 方向解读/创新点/局限性）」。',
      '医学数据解析自动检测缺失率 ≥10%、1.5×IQR 离群值与分布偏态（|偏度| ≥ 1.0 时推荐 Mann-Whitney U 非参数检验，否则推荐 Welch t 检验），并按数据结构自动补充 One-Way ANOVA、R×C 卡方检验与 Pearson/Spearman 相关性分析。',
      'Meta 分析同时报告固定效应与 DerSimonian-Laird 随机效应、Q/I²/τ²，当 I² >= 50% 时提示亚组或敏感性分析。',
    ],
  },
  schemas: {
    'medical-research-input': {
      type: 'object',
      required: ['requestId', 'revision', 'research', 'sources'],
      properties: {
        requestId: { type: 'string', minLength: 1 },
        revision: { type: 'integer', minimum: 1 },
        research: {
          type: 'object',
          required: ['studyTitle'],
          properties: {
            studyTitle: { type: 'string', minLength: 1 },
            researchQuestion: { type: 'string' },
            cohortVariables: { type: 'array' },
            binaryOutcomes: { type: 'array' },
            evidenceAppraisals: { type: 'array' },
          },
        },
        sources: { type: 'array' },
      },
      additionalProperties: false,
    },
    'medical-research-result': {
      type: 'object',
      required: ['requestId', 'revision', 'studyTitle', 'clinicalAdvice', 'disclaimer', 'resultFingerprint'],
      properties: {
        requestId: { type: 'string', minLength: 1 },
        revision: { type: 'integer', minimum: 1 },
        studyTitle: { type: 'string', minLength: 1 },
        clinicalAdvice: { type: 'boolean', enum: [false] },
        disclaimer: { type: 'string', minLength: 1 },
        resultFingerprint: { type: 'string', minLength: 1 },
      },
    },
  },
  intents: [
    {
      id: 'medical-cohort-evidence',
      name: '医学队列统计与循证分析',
      description: '对研究队列基线特征、二分类结局效应量与文献 GRADE 分级执行确定性计算并输出科研报告。',
      inputSchemaRef: 'medical-research-input',
      outputSchemaRef: 'medical-research-result',
      workflowRef: 'medical-research-workflow',
    },
  ],
  workflows: [
    {
      id: 'medical-research-workflow',
      name: '医学研究统计与循证交付工作流',
      description: '冻结研究数据、执行统计与分级、人工复核基线/偏倚提示并生成科研报告与工作簿。',
      ref: 'medical.research',
      steps: [
        { id: 'medical-sources', title: '冻结研究数据来源', instructions: '读取授权队列与文献表格。', toolRefs: ['source-read'], outputSchemaRef: 'medical-research-input' },
        { id: 'medical-stats', title: '执行统计与分级计算', instructions: '计算基线 SMD、RR/OR/RD/NNT 与 GRADE 等级。', outputSchemaRef: 'medical-research-result', requiresReview: true },
      ],
    },
  ],
  tools: [
    {
      id: 'source-read',
      name: '读取研究数据',
      description: '固化授权研究数据文件。',
      target: 'source.read',
      permissions: ['files.read'],
    },
  ],
  capabilities: [
    { id: 'medical-stats-capability', name: '生物统计与循证分析', description: '队列基线 SMD、2x2 效应量与 GRADE 分级。', kind: 'workflow', ref: 'medical-research-workflow' },
    { id: 'medical-input-schema-cap', name: '研究输入校验', description: '校验课题、样本量与结局计数。', kind: 'data', ref: 'medical-research-input' },
  ],
  permissions: ['files.read', 'documents.write', 'files.write'],
  templates: [
    {
      id: 'medical-research-report',
      name: '医学研究统计与循证分析报告',
      description: '展示基线特征、效应量与 GRADE 证据分级，并附带科研免责声明。',
      format: 'markdown',
      variables: [
        { name: 'studyTitle', description: '研究课题名称', required: true },
        { name: 'disclaimer', description: '科研非诊疗免责声明', required: true },
      ],
      body: '# {{studyTitle}}\n\n> {{disclaimer}}\n',
    },
  ],
  checks: [
    {
      id: 'medical-input-check',
      name: '研究输入结构检查',
      description: '校验研究课题、修订号与来源数组。',
      kind: 'json-schema',
      schemaRef: 'medical-research-input',
    },
    {
      id: 'medical-disclaimer-check',
      name: '非诊疗免责声明检查',
      description: '确保输出包含明确非临床诊疗声明。',
      kind: 'required-fields',
      fields: ['disclaimer'],
    },
  ],
  evalCases: [
    {
      id: 'medical-disclaimer-present',
      name: '科研免责声明保留',
      description: '验证输出包含非诊疗免责声明。',
      checkId: 'medical-disclaimer-check',
      input: { disclaimer: '本结果仅供医学科研统计与循证文献整理参考，不构成临床诊疗建议、处方或医疗诊断。' },
      expected: { passed: true, issueCodes: [] },
    },
  ],
};
