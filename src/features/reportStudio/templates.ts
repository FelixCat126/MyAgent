import type { ReportTemplate, ReportTemplateId } from './types';

export const REPORT_BLOCK_LABELS = {
  summary: '摘要',
  facts: '事实与声明',
  timeline: '时间线',
  diff: '修订差异',
  table: '数据表',
  appendix: '附录',
} as const;

export const REPORT_TEMPLATES: readonly ReportTemplate[] = [
  {
    id: 'case-review',
    name: '案件复核报告',
    description: '按摘要、事实、时间线和附录组织可回溯的案件材料。',
    title: '案件复核报告',
    style: {
      bodyFont: 'SimSun',
      headingFont: 'SimHei',
      header: '案件复核 · 内部资料',
      footer: 'MyAgent 报告工作室 · 请结合原始证据复核',
    },
    blockKinds: ['summary', 'facts', 'timeline', 'appendix'],
  },
  {
    id: 'contract-diff',
    name: '合同差异报告',
    description: '以真正的 Word 修订记录呈现合同文本差异，并保留对照表。',
    title: '合同差异报告',
    style: {
      bodyFont: 'SimSun',
      headingFont: 'Microsoft YaHei',
      header: '合同差异报告 · 保密',
      footer: '差异为原生 Word tracked changes · 请在审阅模式处理',
    },
    blockKinds: ['summary', 'diff', 'table', 'appendix'],
  },
  {
    id: 'research-evidence',
    name: '研究证据报告',
    description: '将研究声明与来源快照绑定，适合证据清单和研究复核。',
    title: '研究证据报告',
    style: {
      bodyFont: 'Aptos',
      headingFont: 'Aptos Display',
      header: '研究证据报告',
      footer: '声明与来源快照随草稿保存',
    },
    blockKinds: ['summary', 'facts', 'table', 'appendix'],
  },
] as const;

export function getReportTemplate(id: ReportTemplateId): ReportTemplate {
  return REPORT_TEMPLATES.find((template) => template.id === id) ?? REPORT_TEMPLATES[0];
}

export function isReportTemplateId(value: unknown): value is ReportTemplateId {
  return typeof value === 'string' && REPORT_TEMPLATES.some((template) => template.id === value);
}
