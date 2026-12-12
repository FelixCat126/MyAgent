export interface LawyerQuickAction {
  id: 'contract-review' | 'pre-litigation' | 'evidence-check' | 'loss-calculation' | 'draft-complaint';
  rolePackId: 'lawyer-cn';
  label: string;
  description: string;
  intentId: string;
  workflowRef?: string;
  templateId?: string;
  /** Data for the chat integrator; no store, session, or shared chat file is changed here. */
  prompt: string;
}

export const LAWYER_QUICK_ACTIONS: readonly LawyerQuickAction[] = [
  {
    id: 'contract-review', rolePackId: 'lawyer-cn', label: '合同审查', description: '逐条核对原文、版本差异、风险与修改建议。',
    intentId: 'contract-review', workflowRef: 'contract-review', templateId: 'contract-review-report',
    prompt: '请审查我提供的合同及修订稿。先列审查范围和材料限制，再按条款定位、原文、版本差异、风险理由、修改建议、法律依据及核查状态输出；不要虚构缺失内容，最后由律师复核。',
  },
  {
    id: 'pre-litigation', rolePackId: 'lawyer-cn', label: '诉前分析', description: '事实证据、争议焦点、构成要件、证明责任和程序核查。',
    intentId: 'pre-litigation', workflowRef: 'pre-litigation', templateId: 'pre-litigation-memo',
    prompt: '请根据现有材料做诉前分析：整理事实时间线与来源，建立证据矩阵，列争议焦点、双方主张、构成要件、证明责任和举证不能后果，并核查主体、管辖、时效、保全、送达和诉讼材料。区分事实、主张与推断。',
  },
  {
    id: 'evidence-check', rolePackId: 'lawyer-cn', label: '证据与法条核验', description: '检查来源摘录、复核状态、法条结构和官方来源。',
    intentId: 'pre-litigation', workflowRef: 'pre-litigation',
    prompt: '请逐项核查证据和法条：证据须有关联待证事实、来源路径、原文摘录和复核状态；法条须有法名、条号、引用原文、施行日期和官方来源。离线检查不能表述为已完成在线真实性核验。',
  },
  {
    id: 'loss-calculation', rolePackId: 'lawyer-cn', label: '损失计算', description: '逐项列证据、公式、加项与扣减。',
    intentId: 'loss-calculation',
    prompt: '请按直接损失、可得利益、合理维权费用逐项列金额、证据和计算依据，并扣减避免的费用、减损及其他回收。给出明细与合计公式；利息、税费、责任比例和可预见性另行核查，无证据项目明确标记。',
  },
  {
    id: 'draft-complaint', rolePackId: 'lawyer-cn', label: '起草民事起诉状', description: '只用已核查事实和明确占位符生成文书。',
    intentId: 'pre-litigation', workflowRef: 'pre-litigation', templateId: 'civil-complaint',
    prompt: '请依据民事起诉状模板起草工作底稿。诉讼请求须具体并附金额计算；事实与理由只使用已核查事实和法条，列证据及来源。法院、主体、日期等缺失信息用【待填写】，不得虚构案号或证据编号，提交前提示律师复核。',
  },
];

export const lawyerQuickActions = LAWYER_QUICK_ACTIONS;

export function getLawyerQuickActions(): LawyerQuickAction[] {
  return LAWYER_QUICK_ACTIONS.map((action) => ({ ...action }));
}
