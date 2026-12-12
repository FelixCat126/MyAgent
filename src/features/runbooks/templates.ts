import type { RunbookTemplate } from './types';

export const RUNBOOK_TEMPLATES: readonly RunbookTemplate[] = [
  {
    id: 'meeting-facts-to-report',
    name: '会议事实到报告',
    description: '真实音频转写 → 来源约束的事实整理 → 人工复核 → Word/Markdown 报告。',
    variables: [
      { name: 'audioPath', label: '音频或视频文件绝对路径', required: true, placeholder: '/path/to/meeting.m4a' },
      { name: 'language', label: '转写语言', defaultValue: 'zh', required: true },
      { name: 'reportTitle', label: '报告标题', defaultValue: '会议事实与待办报告', required: true },
    ],
    steps: [
      {
        id: 'transcribe', title: '转写会议', kind: 'meeting',
        meeting: { path: '{{audioPath}}', language: '{{language}}' },
      },
      {
        id: 'facts', title: '整理事实与待办', kind: 'model', dependsOn: ['transcribe'], outputFormat: 'markdown',
        prompt: '你是会议事实整理员。仅依据下列转写，不补充外部事实。按“已陈述事实（附时间/说话人）、决定、待办、待核查项”整理，标题为“{{reportTitle}}”。说话人不确定时明确标注。\n\n{{steps.transcribe.data.text}}',
      },
      {
        id: 'approve', title: '人工确认事实', kind: 'review', dependsOn: ['facts'],
        review: { instructions: '请对照转写复核事实、说话人与待办；继续即表示批准导出。' },
      },
      {
        id: 'report', title: '生成会议报告', kind: 'export', dependsOn: ['approve'],
        export: { sourceStepId: 'facts', formats: ['docx', 'md'], baseName: '{{reportTitle}}' },
      },
    ],
  },
  {
    id: 'web-research-to-report',
    name: '网页研究到报告',
    description: '真实网页检索与证据快照 → 保留引用的报告 → 人工复核 → 导出。',
    variables: [
      { name: 'topic', label: '研究目标', required: true, multiline: true, placeholder: '例如：比较三项公开技术规范的适用范围，并附来源' },
      { name: 'reportTitle', label: '报告标题', defaultValue: '网页研究报告', required: true },
    ],
    steps: [
      {
        id: 'research', title: '检索并采集网页证据', kind: 'research',
        research: { goal: '{{topic}}', seedUrls: [], maxPages: 6, search: { provider: 'duckduckgo' } },
      },
      {
        id: 'draft', title: '撰写有引用的报告', kind: 'model', dependsOn: ['research'], outputFormat: 'markdown',
        prompt: '根据以下真实 WebResearchReport 撰写“{{reportTitle}}”。只能使用报告已有摘要、结论和来源，不得新增事实或来源编号；保留 [Wn] 引用、警告和未覆盖范围。\n\n{{steps.research.output}}',
      },
      {
        id: 'approve', title: '复核引用与范围', kind: 'review', dependsOn: ['draft'],
        review: { instructions: '请核对每个结论的来源引用和报告警告，再继续导出。' },
      },
      {
        id: 'report', title: '导出研究报告', kind: 'export', dependsOn: ['approve'],
        export: { sourceStepId: 'draft', formats: ['docx', 'md'], baseName: '{{reportTitle}}' },
      },
    ],
  },
  {
    id: 'contract-review',
    name: '合同复核',
    description: '真实 SemanticDiffResult → 风险复核 → 人工批准 → 差异报告。',
    variables: [
      { name: 'leftPath', label: '原合同绝对路径', required: true, placeholder: '/path/to/original.docx' },
      { name: 'rightPath', label: '修订合同绝对路径', required: true, placeholder: '/path/to/revised.docx' },
      { name: 'reportTitle', label: '报告标题', defaultValue: '合同语义差异复核', required: true },
    ],
    steps: [
      {
        id: 'diff', title: '计算语义差异', kind: 'semantic-diff',
        semanticDiff: { leftPath: '{{leftPath}}', rightPath: '{{rightPath}}' },
      },
      {
        id: 'legal-review', title: '整理复核重点', kind: 'model', dependsOn: ['diff'], outputFormat: 'markdown',
        prompt: '你是合同复核助手，不提供法律意见。只依据以下 SemanticDiffResult 报告，按明确冲突、主体/金额/日期/责任/期限变化、附件与解析警告整理复核清单。每项保留来源锚点，未识别不等于不存在。\n\n{{steps.diff.output}}',
      },
      {
        id: 'approve', title: '人工复核差异', kind: 'review', dependsOn: ['legal-review'],
        condition: { sourceStepId: 'diff', path: 'data.summary', operator: 'exists' },
        review: { instructions: '请对照两份原合同确认差异与风险；继续即表示完成人工复核，不构成法律意见。' },
      },
      {
        id: 'report', title: '导出复核报告', kind: 'export', dependsOn: ['approve'],
        export: { sourceStepId: 'legal-review', formats: ['docx', 'md'], baseName: '{{reportTitle}}' },
      },
    ],
  },
];

export function runbookTemplateById(id: string): RunbookTemplate {
  return RUNBOOK_TEMPLATES.find((template) => template.id === id) ?? RUNBOOK_TEMPLATES[0];
}
