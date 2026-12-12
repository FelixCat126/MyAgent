import type { ModelConfig } from '../../types/model';
import type { DocumentFormat } from '../../types/document';
import { isDocumentFormat } from '../../types/document';
import type { ResearchSearchConfig } from '../research/types';
import type { AnalysisOperation } from '../analysis/dataProfiler';
import type { TeamRole } from '../teams/types';

export const RUNBOOK_STEP_KINDS = [
  'model',
  'research',
  'semantic-diff',
  'data-analysis',
  'meeting',
  'team',
  'review',
  'plugin',
  'export',
] as const;

export type RunbookStepKind = (typeof RUNBOOK_STEP_KINDS)[number];

export type RunbookConditionOperator =
  | 'exists'
  | 'not-exists'
  | 'equals'
  | 'not-equals'
  | 'contains'
  | 'truthy'
  | 'falsy'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte';

export const RUNBOOK_CONDITION_OPERATORS: readonly RunbookConditionOperator[] = [
  'exists', 'not-exists', 'equals', 'not-equals', 'contains', 'truthy', 'falsy', 'gt', 'gte', 'lt', 'lte',
];

/** Conditions read either a variable or a path inside a completed step output. */
export interface RunbookCondition {
  sourceStepId?: string;
  variable?: string;
  /** For example `text`, `data.summary.errors`, or `data.sources.0.url`. */
  path?: string;
  operator: RunbookConditionOperator;
  value?: string;
}

export interface RunbookResearchConfig {
  goal: string;
  seedUrls?: string[];
  maxPages?: number;
  search: ResearchSearchConfig;
}

export interface RunbookSemanticDiffConfig {
  leftPath?: string;
  rightPath?: string;
  /** Inline text is useful for generated documents and deterministic tests. */
  leftText?: string;
  rightText?: string;
  leftLabel?: string;
  rightLabel?: string;
}

export interface RunbookDataAnalysisConfig {
  path?: string;
  rows?: Array<Record<string, unknown>>;
  sheet?: string;
  range?: string;
  groupBy?: string;
  metric?: string;
  operation: AnalysisOperation;
}

export interface RunbookMeetingConfig {
  path: string;
  language?: string;
  whisperModel?: string;
}

export interface RunbookTeamConfig {
  goal: string;
  roleModelIds?: Partial<Record<TeamRole, string>>;
}

export interface RunbookReviewConfig {
  instructions?: string;
}

export interface RunbookPluginStepConfig {
  id: string;
  version?: string;
  input: Record<string, unknown>;
  capabilities?: import('../runbookPlugins/types').RunbookPluginCapabilityRequest;
}

export interface RunbookExportConfig {
  sourceStepId?: string;
  formats: DocumentFormat[];
  baseName?: string;
}

export interface RunbookStep {
  id: string;
  title: string;
  kind: RunbookStepKind;
  dependsOn?: string[];
  enabled?: boolean;
  condition?: RunbookCondition;
  /** Used by model, meeting and team; optional evidence synthesis for research. */
  modelId?: string;
  prompt?: string;
  outputFormat?: 'markdown' | 'text' | 'json';
  temperature?: number;
  research?: RunbookResearchConfig;
  semanticDiff?: RunbookSemanticDiffConfig;
  dataAnalysis?: RunbookDataAnalysisConfig;
  meeting?: RunbookMeetingConfig;
  team?: RunbookTeamConfig;
  review?: RunbookReviewConfig;
  plugin?: RunbookPluginStepConfig;
  export?: RunbookExportConfig;
}

export interface RunbookVariableDefinition {
  name: string;
  label: string;
  required?: boolean;
  defaultValue?: string;
  placeholder?: string;
  multiline?: boolean;
}

export interface RunbookTemplate {
  id: string;
  name: string;
  description: string;
  steps: RunbookStep[];
  variables: RunbookVariableDefinition[];
}

export interface RunbookArtifact {
  path: string;
  name: string;
  format: string;
  kind: 'document' | 'screenshot' | 'dom' | 'text' | 'data';
  sourceStepId: string;
  childTaskId?: string;
  bytes?: number;
}

export interface RunbookStepOutput<T = unknown> {
  stepId: string;
  kind: RunbookStepKind;
  /** Markdown or plain-text representation used by downstream prompts and export. */
  text: string;
  /** The real domain result, not a display-only placeholder. */
  data: T;
  artifacts: RunbookArtifact[];
  childTaskIds: string[];
  startedAt: number;
  completedAt: number;
  costByCurrency?: Record<string, number>;
}

export type RunbookOutputs = Record<string, RunbookStepOutput>;

export interface RunbookCheckpoint {
  version: 1;
  templateId: string;
  title: string;
  steps: RunbookStep[];
  variables: Record<string, string>;
  models: ModelConfig[];
  outputs: RunbookOutputs;
  completedStepIds: string[];
  skippedStepIds: string[];
  failedStepIds: string[];
  activeStepIds: string[];
  artifacts: RunbookArtifact[];
  childTaskIds: Record<string, string[]>;
  costs: Record<string, number>;
  maxParallel: number;
  awaitingReviewStepId?: string;
  approvedStepIds?: string[];
}

export interface RunbookRunRequest {
  templateId: string;
  title: string;
  steps: RunbookStep[];
  variables: Record<string, string>;
  models: ModelConfig[];
  workspaceId?: string;
  parentTaskId?: string;
  idempotencyKey?: string;
  maxParallel?: number;
}

export interface RunbookRunResponse {
  ok: true;
  taskId: string;
}

export interface RunbookAPI {
  runbookRun(arg: RunbookRunRequest): Promise<RunbookRunResponse>;
}

export interface RunbookTaskResult {
  outputs: RunbookOutputs;
  artifacts: RunbookArtifact[];
  /** Alias consumed by the existing RuntimePanel artifact renderer. */
  files: RunbookArtifact[];
  childTaskIds: Record<string, string[]>;
  costByCurrency: Record<string, number>;
  estimatedCost?: number;
  currency?: string;
}

const STEP_REFERENCE = /\{\{\s*steps\.([\p{L}\p{N}_-]+)\./gu;
const ID_PATTERN = /^[\p{L}\p{N}_-]+$/u;

export function runbookStepDependencies(step: RunbookStep): string[] {
  const references = [...JSON.stringify(step).matchAll(STEP_REFERENCE)].map((match) => match[1]);
  return [...new Set([
    ...(step.dependsOn ?? []),
    ...(step.condition?.sourceStepId ? [step.condition.sourceStepId] : []),
    ...(step.export?.sourceStepId ? [step.export.sourceStepId] : []),
    ...references,
  ])];
}

export function extractRunbookVariableNames(value: unknown): string[] {
  const names = new Set<string>();
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  const pattern = /\{\{\s*(?!steps\.)(?:variables\.)?([\p{L}\p{N}_-]+)\s*\}\}|\{([\p{L}\p{N}_-]+)\}/gu;
  for (const match of text.matchAll(pattern)) names.add(match[1] ?? match[2]);
  return [...names];
}

export function readRunbookPath(value: unknown, path = ''): unknown {
  const normalized = path.trim().replace(/^\$\.?/, '').replace(/^output\./, '');
  if (!normalized || normalized === 'output') return value;
  return normalized.split('.').filter(Boolean).reduce<unknown>((current, key) => {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current) && /^\d+$/.test(key)) return current[Number(key)];
    if (typeof current === 'object') return (current as Record<string, unknown>)[key];
    return undefined;
  }, value);
}

function referencedOutputValue(output: RunbookStepOutput, path: string): unknown {
  const normalized = path.trim().replace(/^\$\.?/, '');
  if (!normalized || normalized === 'output' || normalized === 'text') return output.text;
  return readRunbookPath(output, normalized);
}

function printable(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined) return '';
  if (value === null) return 'null';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function resolveReference(reference: string, variables: Record<string, string>, outputs: RunbookOutputs): string {
  const name = reference.trim();
  if (name.startsWith('variables.')) {
    const key = name.slice('variables.'.length);
    if (!Object.prototype.hasOwnProperty.call(variables, key)) throw new Error(`变量未定义：${key}`);
    return variables[key];
  }
  if (name.startsWith('steps.')) {
    const match = /^steps\.([\p{L}\p{N}_-]+)\.([\s\S]+)$/u.exec(name);
    if (!match) throw new Error(`步骤引用无效：${name}`);
    const output = outputs[match[1]];
    if (!output) throw new Error(`步骤 ${match[1]} 尚无输出`);
    const value = referencedOutputValue(output, match[2]);
    if (value === undefined) throw new Error(`步骤输出路径不存在：${name}`);
    return printable(value);
  }
  if (!Object.prototype.hasOwnProperty.call(variables, name)) throw new Error(`变量未定义：${name}`);
  return variables[name];
}

export function renderRunbookTemplate(template: string, variables: Record<string, string>, outputs: RunbookOutputs): string {
  const doubleRendered = template.replace(/\{\{\s*([^{}]+?)\s*\}\}/g, (_match, reference: string) => resolveReference(reference, variables, outputs));
  return doubleRendered.replace(/\{([\p{L}\p{N}_-]+)\}/gu, (_match, name: string) => resolveReference(name, variables, outputs));
}

/** Recursively interpolates node configuration strings without evaluating code. */
export function renderRunbookValue<T>(value: T, variables: Record<string, string>, outputs: RunbookOutputs): T {
  if (typeof value === 'string') return renderRunbookTemplate(value, variables, outputs) as T;
  if (Array.isArray(value)) return value.map((item) => renderRunbookValue(item, variables, outputs)) as T;
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, item]) => [key, renderRunbookValue(item, variables, outputs)])) as T;
  }
  return value;
}

function conditionActual(condition: RunbookCondition, variables: Record<string, string>, outputs: RunbookOutputs): unknown {
  if (condition.variable) {
    if (!Object.prototype.hasOwnProperty.call(variables, condition.variable)) return undefined;
    return variables[condition.variable];
  }
  const output = condition.sourceStepId ? outputs[condition.sourceStepId] : undefined;
  if (!output) return undefined;
  return referencedOutputValue(output, condition.path ?? 'text');
}

function conditionEquals(actual: unknown, expected: string): boolean {
  if (typeof actual === 'number' && expected.trim() && Number.isFinite(Number(expected))) return actual === Number(expected);
  if (typeof actual === 'boolean' && /^(true|false)$/i.test(expected)) return actual === (expected.toLowerCase() === 'true');
  return printable(actual).trim() === expected.trim();
}

export function runbookConditionAllows(condition: RunbookCondition | undefined, variables: Record<string, string>, outputs: RunbookOutputs): boolean {
  if (!condition) return true;
  const actual = conditionActual(condition, variables, outputs);
  const exists = actual !== undefined && actual !== null && actual !== '';
  switch (condition.operator) {
    case 'exists': return exists;
    case 'not-exists': return !exists;
    case 'equals': return conditionEquals(actual, condition.value ?? '');
    case 'not-equals': return !conditionEquals(actual, condition.value ?? '');
    case 'contains': return Array.isArray(actual)
      ? actual.some((item) => conditionEquals(item, condition.value ?? ''))
      : printable(actual).includes(condition.value ?? '');
    case 'truthy': return Boolean(actual);
    case 'falsy': return !actual;
    case 'gt': return Number(actual) > Number(condition.value);
    case 'gte': return Number(actual) >= Number(condition.value);
    case 'lt': return Number(actual) < Number(condition.value);
    case 'lte': return Number(actual) <= Number(condition.value);
  }
}

function modelExists(models: readonly ModelConfig[], id: string | undefined): boolean {
  return Boolean(id && models.some((model) => model.id === id));
}

export function validateRunbookDag(steps: readonly RunbookStep[]): string | null {
  const byId = new Map(steps.map((step) => [step.id, step]));
  for (const step of steps) {
    for (const dependency of runbookStepDependencies(step)) {
      if (dependency === step.id || !byId.has(dependency)) return `步骤 ${step.id} 的依赖不存在或指向自身：${dependency}`;
    }
  }
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const visit = (id: string): boolean => {
    if (visiting.has(id)) return false;
    if (visited.has(id)) return true;
    visiting.add(id);
    for (const dependency of runbookStepDependencies(byId.get(id)!)) if (!visit(dependency)) return false;
    visiting.delete(id);
    visited.add(id);
    return true;
  };
  for (const step of steps) if (!visit(step.id)) return `Runbook 存在循环依赖：${step.id}`;
  return null;
}

export function validateRunbookSteps(steps: readonly RunbookStep[], models: readonly ModelConfig[]): string | null {
  if (!Array.isArray(steps) || !steps.length || steps.length > 64) return 'Runbook 需要 1–64 个步骤';
  const ids = new Set<string>();
  const kinds = new Set<string>(RUNBOOK_STEP_KINDS);
  for (const step of steps) {
    if (!step || typeof step !== 'object' || typeof step.id !== 'string' || !ID_PATTERN.test(step.id) || ids.has(step.id)) return '步骤 ID 只能包含文字、数字、_、-，且不能为空或重复';
    ids.add(step.id);
    if (typeof step.title !== 'string' || !step.title.trim()) return `步骤 ${step.id} 缺少名称`;
    if (!kinds.has(step.kind)) return `步骤 ${step.id} 类型无效`;
    if (step.condition) {
      if (Boolean(step.condition.sourceStepId) === Boolean(step.condition.variable)) return `步骤 ${step.id} 的条件必须且只能选择一个变量或来源步骤`;
      if (!RUNBOOK_CONDITION_OPERATORS.includes(step.condition.operator)) return `步骤 ${step.id} 条件操作符无效`;
    }
    if (step.enabled === false) continue;
    if (step.kind === 'model' && !modelExists(models, step.modelId)) return `步骤 ${step.title} 缺少模型`;
    if (step.kind === 'model' && !step.prompt?.trim()) return `步骤 ${step.title} 缺少提示词`;
    if (step.kind === 'research') {
      if (!step.research?.goal?.trim() && !step.prompt?.trim()) return `步骤 ${step.title} 缺少研究目标`;
      if (step.research?.search && !['duckduckgo', 'tavily', 'brave'].includes(step.research.search.provider)) return `步骤 ${step.title} 搜索服务无效`;
      if (step.modelId && !modelExists(models, step.modelId)) return `步骤 ${step.title} 的综合模型不存在`;
    }
    if (step.kind === 'semantic-diff') {
      const config = step.semanticDiff;
      if (!config || !((config.leftPath && config.rightPath) || (config.leftText !== undefined && config.rightText !== undefined))) return `步骤 ${step.title} 需要左右文档路径或左右文本`;
    }
    if (step.kind === 'data-analysis') {
      const config = step.dataAnalysis;
      if (!config || (!config.path && !Array.isArray(config.rows))) return `步骤 ${step.title} 需要数据文件或 rows`;
      if (config && !['count', 'sum', 'avg', 'min', 'max'].includes(config.operation)) return `步骤 ${step.title} 分析操作无效`;
    }
    if (step.kind === 'meeting') {
      if (!step.meeting?.path?.trim()) return `步骤 ${step.title} 缺少音频路径`;
      if (!modelExists(models, step.modelId)) return `步骤 ${step.title} 缺少转写服务`;
    }
    if (step.kind === 'team') {
      if (!step.team?.goal?.trim() && !step.prompt?.trim()) return `步骤 ${step.title} 缺少团队目标`;
      const roleModelIds = Object.values(step.team?.roleModelIds ?? {}).filter((id): id is string => typeof id === 'string');
      if (!step.modelId && !roleModelIds.length) return `步骤 ${step.title} 缺少团队模型`;
      if ((step.modelId && !modelExists(models, step.modelId)) || roleModelIds.some((id) => !modelExists(models, id))) return `步骤 ${step.title} 含不存在的角色模型`;
    }
    if (step.kind === 'plugin' && (!step.plugin?.id?.trim() || !step.plugin.input || typeof step.plugin.input !== 'object' || Array.isArray(step.plugin.input))) return `步骤 ${step.title} 缺少插件 ID 或对象 input`;
    if (step.kind === 'export' && !step.export?.formats?.length) return `步骤 ${step.title} 缺少导出格式`;
    if (step.kind === 'export' && step.export?.formats.some((format: DocumentFormat) => !isDocumentFormat(format))) return `步骤 ${step.title} 含不支持的导出格式`;
  }
  return validateRunbookDag(steps);
}

export function latestRunbookText(steps: readonly RunbookStep[], outputs: RunbookOutputs, sourceStepId?: string): string {
  if (sourceStepId) return outputs[sourceStepId]?.text ?? '';
  for (const step of [...steps].reverse()) {
    if (step.kind === 'review' || step.kind === 'export') continue;
    const text = outputs[step.id]?.text;
    if (text?.trim()) return text;
  }
  return '';
}
