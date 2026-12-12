import type { CreatePromptTemplateInput } from '../templates/types';
import { usePromptTemplateStore } from '../templates/store';

export const LEGAL_TEMPLATE_DEFAULTS: CreatePromptTemplateInput[] = [
  {
    id: 'legal-evidence-workflow',
    name: '证据事实整理工作流',
    body: '请只根据{材料}整理{案件名称}的事实时间线、主体和原文依据，不作法律判断。',
    tags: ['律师', '证据', '工作流'],
    variables: [{ name: '案件名称', required: true }, { name: '材料', required: true }],
    steps: [
      { id: 'facts', title: '整理事实与来源', kind: 'model', prompt: '请只根据以下材料整理{案件名称}的事实时间线、主体、原文依据和待核查项，不作法律判断：\n{材料}', outputFormat: 'markdown' },
      { id: 'review', title: '律师人工复核', kind: 'review' },
      { id: 'export', title: '导出工作底稿', kind: 'export', sourceStepId: 'facts', formats: ['docx', 'pdf'] },
    ],
  },
  {
    id: 'legal-contract-review',
    name: '合同审查要点',
    body: '请审查{案件名称}相关合同，列出条款原文、事实差异和待核查点，不直接给出法律结论：{材料}',
    tags: ['律师', '合同', '工作流'],
    variables: [{ name: '案件名称', required: true }, { name: '材料', required: true }],
    steps: [
      { id: 'clauses', title: '提取条款与核查点', kind: 'model', prompt: '请审查{案件名称}相关合同，按条款原文、事实差异、待核查点整理，不直接给出法律结论：\n{材料}', outputFormat: 'markdown' },
      { id: 'review', title: '律师人工复核', kind: 'review' },
      { id: 'export', title: '导出审查底稿', kind: 'export', sourceStepId: 'clauses', formats: ['docx'] },
    ],
  },
  {
    id: 'legal-meeting-notes',
    name: '律师会议纪要',
    body: '请根据{材料}整理{案件名称}的会议纪要：时间、参与人、确认事实、待办事项和待核查原文，不作法律判断。',
    tags: ['律师', '会议纪要'],
    variables: [{ name: '案件名称', required: true }, { name: '材料', required: true }],
  },
];

/** 内置模板只初始化一次；用户后续删除或修改不会被重新覆盖。 */
export function ensureLegalTemplateDefaults(): void {
  usePromptTemplateStore.getState().ensureBuiltinTemplates(LEGAL_TEMPLATE_DEFAULTS);
}
