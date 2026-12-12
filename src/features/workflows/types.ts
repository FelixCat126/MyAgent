import type { DocumentFormat } from '../../types/document';
import type { ModelConfig } from '../../types/model';

export type WorkflowStepKind = 'model' | 'compare' | 'judge' | 'review' | 'export';

export interface WorkflowStep {
  id: string;
  title: string;
  kind: WorkflowStepKind;
  prompt?: string;
  modelId?: string;
  candidateModelIds?: string[];
  outputFormat?: 'markdown' | 'text' | 'json';
  sourceStepId?: string;
  formats?: DocumentFormat[];
  /** 未声明时保持顺序执行；声明后按 DAG 调度独立步骤。 */
  dependsOn?: string[];
  enabled?: boolean;
  condition?: { sourceStepId: string; equals?: string; notEquals?: string; exists?: boolean };
}

export interface WorkflowCandidateOutput {
  modelId: string;
  modelName: string;
  status: 'success' | 'error';
  content: string;
  error?: string;
  estimatedCost?: number;
  currency?: string;
}

export interface WorkflowStepOutput {
  kind: WorkflowStepKind;
  text: string;
  candidates?: WorkflowCandidateOutput[];
  bestCandidateId?: string;
  files?: Array<{ path: string; name: string; format: DocumentFormat }>;
}

export type WorkflowOutputs = Record<string, WorkflowStepOutput>;

export interface WorkflowEstimate {
  modelCalls: number;
  perRequestCosts: Record<string, number>;
  usesUsageBasedPricing: boolean;
}

function renderVariables(text: string, variables: Record<string, string>): string {
  return text.replace(/\{\{?\s*([\p{L}\p{N}_.-]+?)\s*\}?\}/gu, (match, name: string) =>
    Object.prototype.hasOwnProperty.call(variables, name) ? variables[name] : match
  );
}

export function renderWorkflowPrompt(step: WorkflowStep, variables: Record<string, string>, outputs: WorkflowOutputs): string {
  const withVariables = renderVariables(step.prompt ?? '', variables);
  return withVariables.replace(/\{\{?\s*steps\.([\p{L}\p{N}_-]+)\.output\s*\}?\}/gu, (match, id: string) => outputs[id]?.text ?? match);
}

export function latestWorkflowText(outputs: WorkflowOutputs, sourceStepId?: string): string {
  if (sourceStepId) return outputs[sourceStepId]?.text ?? '';
  const values = Object.values(outputs).filter((output) => output.kind !== 'review' && output.kind !== 'export');
  return values.length ? values[values.length - 1].text : '';
}

export function estimateWorkflow(steps: readonly WorkflowStep[], models: readonly ModelConfig[]): WorkflowEstimate {
  let modelCalls = 0;
  let usesUsageBasedPricing = false;
  const perRequestCosts: Record<string, number> = {};
  const addCalls = (ids: Array<string | undefined>) => {
    for (const id of ids) {
      if (!id) continue;
      modelCalls += 1;
      const model = models.find((item) => item.id === id);
      if (!model) continue;
      if (model.pricing?.inputPerMillion !== undefined || model.pricing?.outputPerMillion !== undefined) usesUsageBasedPricing = true;
      if (model.pricing?.perRequest !== undefined) {
        const currency = model.pricing.currency;
        perRequestCosts[currency] = (perRequestCosts[currency] ?? 0) + model.pricing.perRequest;
      }
    }
  };
  for (const step of steps) {
    if (step.enabled === false) continue;
    if (step.kind === 'model' || step.kind === 'judge') addCalls([step.modelId]);
    else if (step.kind === 'compare') addCalls(step.candidateModelIds ?? []);
  }
  return { modelCalls, perRequestCosts, usesUsageBasedPricing };
}

export function normalizeWorkflowSteps(value: unknown): WorkflowStep[] {
  if (!Array.isArray(value)) return [];
  const kinds = new Set<WorkflowStepKind>(['model', 'compare', 'judge', 'review', 'export']);
  const formats = new Set<DocumentFormat>(['md', 'txt', 'csv', 'docx', 'xlsx', 'pdf']);
  return value.flatMap((raw, index) => {
    if (!raw || typeof raw !== 'object') return [];
    const item = raw as Record<string, unknown>;
    if (typeof item.id !== 'string' || typeof item.title !== 'string' || !kinds.has(item.kind as WorkflowStepKind)) return [];
    return [{
      id: item.id || `step-${index + 1}`,
      title: item.title,
      kind: item.kind as WorkflowStepKind,
      ...(typeof item.prompt === 'string' ? { prompt: item.prompt } : {}),
      ...(typeof item.modelId === 'string' ? { modelId: item.modelId } : {}),
      ...(Array.isArray(item.candidateModelIds) ? { candidateModelIds: item.candidateModelIds.filter((id): id is string => typeof id === 'string') } : {}),
      ...(item.outputFormat === 'text' || item.outputFormat === 'json' || item.outputFormat === 'markdown' ? { outputFormat: item.outputFormat } : {}),
      ...(typeof item.sourceStepId === 'string' ? { sourceStepId: item.sourceStepId } : {}),
      ...(Array.isArray(item.formats) ? { formats: item.formats.filter((format): format is DocumentFormat => formats.has(format as DocumentFormat)) } : {}),
      ...(Array.isArray(item.dependsOn) ? { dependsOn: item.dependsOn.filter((id): id is string => typeof id === 'string') } : {}),
      ...(item.enabled === false ? { enabled: false } : {}),
      ...(item.condition && typeof item.condition === 'object' && typeof (item.condition as Record<string, unknown>).sourceStepId === 'string' ? {
        condition: {
          sourceStepId: (item.condition as Record<string, unknown>).sourceStepId as string,
          ...(typeof (item.condition as Record<string, unknown>).equals === 'string' ? { equals: (item.condition as Record<string, unknown>).equals as string } : {}),
          ...(typeof (item.condition as Record<string, unknown>).notEquals === 'string' ? { notEquals: (item.condition as Record<string, unknown>).notEquals as string } : {}),
          ...(typeof (item.condition as Record<string, unknown>).exists === 'boolean' ? { exists: (item.condition as Record<string, unknown>).exists as boolean } : {}),
        },
      } : {}),
    }];
  });
}

export function validateWorkflowDag(steps: readonly WorkflowStep[]): string | null {
  const ids = new Set(steps.map((step) => step.id));
  for (const step of steps) {
    for (const dependency of step.dependsOn ?? []) {
      if (dependency === step.id || !ids.has(dependency)) return `步骤 ${step.id} 的依赖不存在或指向自身：${dependency}`;
    }
    if (step.condition && !ids.has(step.condition.sourceStepId)) return `步骤 ${step.id} 的条件来源不存在：${step.condition.sourceStepId}`;
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const byId = new Map(steps.map((step) => [step.id, step]));
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    visiting.add(id);
    for (const dependency of byId.get(id)?.dependsOn ?? []) if (!visit(dependency)) return false;
    visiting.delete(id);
    visited.add(id);
    return true;
  };
  for (const step of steps) if (!visit(step.id)) return `工作流存在循环依赖：${step.id}`;
  return null;
}

export function workflowConditionAllows(step: WorkflowStep, outputs: WorkflowOutputs): boolean {
  if (!step.condition) return true;
  const text = outputs[step.condition.sourceStepId]?.text.trim() ?? '';
  if (step.condition.exists !== undefined && step.condition.exists !== Boolean(text)) return false;
  if (step.condition.equals !== undefined && text !== step.condition.equals.trim()) return false;
  if (step.condition.notEquals !== undefined && text === step.condition.notEquals.trim()) return false;
  return true;
}

export function validateWorkflowSteps(steps: readonly WorkflowStep[], models: readonly ModelConfig[]): string | null {
  if (!steps.length || steps.length > 12) return '工作流需要 1–12 个步骤';
  const ids = new Set<string>();
  for (const step of steps) {
    if (!step.id.trim() || ids.has(step.id)) return '步骤 ID 不能为空或重复';
    ids.add(step.id);
    if (!step.title.trim()) return `步骤 ${step.id} 缺少名称`;
    if (step.enabled === false) continue;
    if (step.sourceStepId && !ids.has(step.sourceStepId)) return `步骤 ${step.id} 引用了尚未定义的前序步骤`;
    if (step.kind === 'model' && !models.some((model) => model.id === step.modelId)) return `步骤 ${step.title} 缺少模型`;
    if (step.kind === 'judge' && !models.some((model) => model.id === step.modelId)) return `步骤 ${step.title} 缺少 Judge 模型`;
    if (step.kind === 'compare' && ((step.candidateModelIds?.length ?? 0) < 2 || (step.candidateModelIds?.length ?? 0) > 4)) return `步骤 ${step.title} 需要 2–4 个候选模型`;
    if (step.kind === 'compare' && step.candidateModelIds?.some((id) => !models.some((model) => model.id === id))) return `步骤 ${step.title} 含不存在的候选模型`;
    if (step.kind === 'export' && !(step.formats?.length)) return `步骤 ${step.title} 缺少导出格式`;
  }
  return validateWorkflowDag(steps);
}
