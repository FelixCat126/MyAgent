import type { PackWorkspaceDeclaration } from './pack-contract';

export const MEDICAL_WORKSPACE: PackWorkspaceDeclaration = {
  schemaVersion: 1,
  views: [
    {
      id: 'research-setup',
      label: '研究设计与数据输入',
      description: '配置医学研究课题、队列基线变量、二分类结局与文献证据分级数据。所有计算仅用于科研与文献整理，不构成临床诊疗建议。',
      controls: [
        { kind: 'text', id: 'request-id', label: '请求 ID', path: 'requestId', required: true },
        { kind: 'number', id: 'revision', label: '修订号', path: 'revision', required: true },
        { kind: 'text', id: 'study-title', label: '研究课题名称', path: 'research.studyTitle', required: true },
        { kind: 'textarea', id: 'research-question', label: '研究问题 (PICO)', path: 'research.researchQuestion', required: false },
        { kind: 'source-picker', id: 'source-files', label: '研究数据文件', path: 'sources', multiple: true, accept: ['xlsx', 'csv'] },
        { kind: 'textarea', id: 'revision-reason', label: '修订原因', path: 'revisionReason', required: false },
      ],
    },
    {
      id: 'paper-deep-read',
      label: '医学论文深度解读',
      description: '输入中英文医学论文全文或 IMRaD 章节，自动提炼理论逻辑链（假说/机制/通路靶点）、研究聚焦点、PICO、RoB2/NOS 偏倚风险信号及 HR/OR/RR 统计解读。',
      controls: [
        {
          kind: 'array',
          id: 'papers-input',
          label: '待解读医学论文列表',
          path: 'research.papers',
          itemFields: [
            { kind: 'text', id: 'paper-title', label: '论文标题', path: 'title', required: false },
            { kind: 'textarea', id: 'paper-fulltext', label: '论文全文或摘要', path: 'fullText', required: false },
          ],
        },
        { kind: 'qa', id: 'paper-analysis-output', label: '论文理论点与研究聚焦点解读结果', path: 'output.calculated.result.paperAnalyses' },
      ],
    },
    {
      id: 'dataset-analysis',
      label: '医学数据统计解析',
      description: '粘贴 CSV/TSV 原始医学数据，自动完成缺失率/离群值诊断、偏态检验与 Welch t / Mann-Whitney U 检验推荐、三组及以上单因素方差分析（ANOVA）、R×C 卡方检验与 Pearson/Spearman 相关性分析。',
      controls: [
        {
          kind: 'array',
          id: 'datasets-input',
          label: '原始医学数据集列表',
          path: 'research.datasets',
          itemFields: [
            { kind: 'text', id: 'dataset-name', label: '数据集名称', path: 'datasetName', required: true },
            { kind: 'text', id: 'dataset-group-col', label: '分组列名（可选）', path: 'groupColumn', required: false },
            { kind: 'textarea', id: 'dataset-csv', label: '原始 CSV / TSV 数据', path: 'rawCsv', required: false },
          ],
        },
        { kind: 'qa', id: 'dataset-analysis-output', label: 'Table 1 与多维统计解析结果', path: 'output.calculated.result.datasetAnalyses' },
      ],
    },
    {
      id: 'research-review',
      label: '统计复核与质量控制',
      description: '查看基线均衡性（SMD）与偏倚风险提示，记录研究者复核意见。',
      controls: [
        {
          kind: 'result-table',
          id: 'summary',
          label: '统计与证据摘要',
          path: 'output.calculated.result.binaryOutcomes',
          columns: [
            { key: 'outcome-name', label: '结局指标', path: 'outcomeName' },
            { key: 'risk-ratio', label: 'RR', path: 'riskRatio' },
            { key: 'odds-ratio', label: 'OR', path: 'oddsRatio' },
            { key: 'risk-difference', label: '风险差 RD', path: 'riskDifference' },
            { key: 'nnt', label: 'NNT', path: 'nnt' },
          ],
        },
        { kind: 'review-list', id: 'issues', label: '待复核风险项', path: 'output.calculated.result.issues' },
        { kind: 'text', id: 'reviewer', label: '复核研究者', path: 'review.reviewer', required: false },
        { kind: 'number', id: 'reviewed-at', label: '复核时间戳', path: 'review.reviewedAt', required: false },
      ],
    },
    {
      id: 'research-delivery',
      label: '科研报告与工作簿交付',
      description: '生成 DOCX/PDF 研究报告及 XLSX 统计工作簿。',
      controls: [
        { kind: 'select', id: 'delivery-mode', label: '交付模式', path: 'delivery.mode', options: [{ label: '草稿 (draft)', value: 'draft' }, { label: '正式归档 (final)', value: 'final' }] },
        { kind: 'text', id: 'generation-id', label: '发布批次 ID', path: 'delivery.generationId', required: false },
        { kind: 'artifact-list', id: 'artifacts', label: '已生成研究产物', path: 'output.published.artifacts' },
      ],
    },
  ],
  actions: [
    { id: 'run-medical', label: '运行统计与证据分析', operation: 'run', executionId: 'medical-run', viewId: 'research-setup' },
    { id: 'run-paper-analysis', label: '深度解读医学论文', operation: 'run', executionId: 'medical-run', viewId: 'paper-deep-read' },
    { id: 'run-dataset-analysis', label: '解析原始医学数据', operation: 'run', executionId: 'medical-run', viewId: 'dataset-analysis' },
    { id: 'revise-medical', label: '修订研究数据', operation: 'revise', executionId: 'medical-revise', viewId: 'research-setup' },
    { id: 'review-medical', label: '提交研究者复核', operation: 'review', executionId: 'medical-review', viewId: 'research-review', requiresConfirmation: true },
    { id: 'deliver-medical', label: '导出研究报告与工作簿', operation: 'deliver', executionId: 'medical-deliver', viewId: 'research-delivery', requiresConfirmation: true },
  ],
};
