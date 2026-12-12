import { newId } from '../../utils/newId';
import { normalizeWorkflowSteps } from '../workflows/types';
import type {
  CreatePromptTemplateInput,
  PromptTemplate,
  PromptTemplateBinding,
  PromptTemplateValidationResult,
  PromptTemplateValues,
  PromptTemplateValue,
  PromptTemplateVariable,
  PromptTemplateVariableInput,
} from './types';

export const DEFAULT_PROMPT_TEMPLATE_BINDING = {
  knowledgeMode: 'off',
  outputFormat: 'markdown',
} as const satisfies PromptTemplateBinding;

type TemplateToken =
  | { type: 'text'; value: string }
  | { type: 'variable'; name: string };

interface Placeholder {
  name: string;
  end: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 读取单个或双花括号占位符；花括号内不能再包含花括号或换行。 */
function readPlaceholder(body: string, start: number): Placeholder | null {
  if (body[start] !== '{') return null;
  const double = body[start + 1] === '{';
  const openingLength = double ? 2 : 1;
  const closing = double ? '}}' : '}';
  const contentStart = start + openingLength;
  const closingStart = body.indexOf(closing, contentStart);
  if (closingStart < 0) return null;

  const name = body.slice(contentStart, closingStart).trim();
  if (!name || /[{}\r\n]/.test(name)) return null;
  return { name, end: closingStart + closing.length };
}

/**
 * 将正文分解为文本和变量。奇数个反斜杠转义其后的占位符，偶数个则表示字面反斜杠。
 * 例如 `\{name}` 是字面量，`\\{name}` 是一个反斜杠加变量。
 */
function tokenize(body: string): TemplateToken[] {
  const tokens: TemplateToken[] = [];
  let text = '';
  let index = 0;

  const flushText = () => {
    if (!text) return;
    tokens.push({ type: 'text', value: text });
    text = '';
  };

  while (index < body.length) {
    if (body[index] === '\\') {
      let slashEnd = index;
      while (body[slashEnd] === '\\') slashEnd += 1;
      const slashCount = slashEnd - index;

      if (body[slashEnd] === '{') {
        const placeholder = readPlaceholder(body, slashEnd);
        if (slashCount % 2 === 1) {
          text += '\\'.repeat((slashCount - 1) / 2);
          if (placeholder) {
            text += body.slice(slashEnd, placeholder.end);
            index = placeholder.end;
          } else {
            text += '{';
            index = slashEnd + 1;
          }
          continue;
        }

        text += '\\'.repeat(slashCount / 2);
        if (placeholder) {
          flushText();
          tokens.push({ type: 'variable', name: placeholder.name });
          index = placeholder.end;
        } else {
          index = slashEnd;
        }
        continue;
      }

      text += body.slice(index, slashEnd);
      index = slashEnd;
      continue;
    }

    if (body[index] === '{') {
      const placeholder = readPlaceholder(body, index);
      if (placeholder) {
        flushText();
        tokens.push({ type: 'variable', name: placeholder.name });
        index = placeholder.end;
        continue;
      }

      /** 不完整的双花括号整体按字面量处理，避免误读第二个 `{`。 */
      if (body[index + 1] === '{') {
        text += '{{';
        index += 2;
      } else {
        text += '{';
        index += 1;
      }
      continue;
    }

    text += body[index];
    index += 1;
  }

  flushText();
  return tokens;
}

/** 按首次出现顺序提取变量名；单双花括号混用和重复出现均只返回一次。 */
export function extractVariables(body: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const token of tokenize(body)) {
    if (token.type !== 'variable' || seen.has(token.name)) continue;
    seen.add(token.name);
    names.push(token.name);
  }
  return names;
}

export const extractVariableNames = extractVariables;

function normalizeVariableDefinition(value: unknown): PromptTemplateVariable | null {
  if (typeof value === 'string') {
    const name = value.trim();
    return name ? { name, required: true } : null;
  }
  const raw = asRecord(value);
  if (!raw || typeof raw.name !== 'string') return null;
  const name = raw.name.trim();
  if (!name) return null;
  return {
    name,
    required: typeof raw.required === 'boolean' ? raw.required : true,
    ...(typeof raw.defaultValue === 'string' ? { defaultValue: raw.defaultValue } : {}),
  };
}

/** 将正文中的变量与必填/默认值元数据合并，并移除正文中已不存在的旧变量。 */
export function resolveTemplateVariables(
  body: string,
  definitions: readonly PromptTemplateVariableInput[] = [],
): PromptTemplateVariable[] {
  const byName = new Map<string, PromptTemplateVariable>();
  for (const input of definitions) {
    const definition = normalizeVariableDefinition(input);
    if (definition && !byName.has(definition.name)) byName.set(definition.name, definition);
  }
  return extractVariables(body).map(
    (name) => byName.get(name) ?? { name, required: true },
  );
}

function normalizeTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const tags: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    if (typeof item !== 'string') continue;
    const tag = item.trim();
    if (!tag || seen.has(tag)) continue;
    seen.add(tag);
    tags.push(tag);
  }
  return tags;
}

export function normalizePromptTemplateBinding(value: unknown): PromptTemplateBinding {
  const raw = asRecord(value) ?? {};
  const modelId = typeof raw.modelId === 'string' ? raw.modelId.trim() : '';
  const knowledgeRootPath =
    typeof raw.knowledgeRootPath === 'string' && raw.knowledgeRootPath.length > 0
      ? raw.knowledgeRootPath
      : undefined;
  return {
    ...(modelId ? { modelId } : {}),
    knowledgeMode:
      raw.knowledgeMode === 'workspace' || raw.knowledgeMode === 'vector'
        ? raw.knowledgeMode
        : DEFAULT_PROMPT_TEMPLATE_BINDING.knowledgeMode,
    ...(knowledgeRootPath !== undefined ? { knowledgeRootPath } : {}),
    outputFormat:
      raw.outputFormat === 'text' || raw.outputFormat === 'json'
        ? raw.outputFormat
        : DEFAULT_PROMPT_TEMPLATE_BINDING.outputFormat,
  };
}

function normalizeTimestamp(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 将缺字段的旧模板补齐为当前结构；非对象记录返回 null。 */
export function normalizePromptTemplate(
  value: unknown,
  now: number = Date.now(),
): PromptTemplate | null {
  const raw = asRecord(value);
  if (!raw) return null;
  const body = typeof raw.body === 'string' ? raw.body : '';
  const createdAt = normalizeTimestamp(raw.createdAt, now);
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : newId();
  const definitions = Array.isArray(raw.variables)
    ? (raw.variables as PromptTemplateVariableInput[])
    : [];

  return {
    id,
    name: typeof raw.name === 'string' ? raw.name : '',
    body,
    tags: normalizeTags(raw.tags),
    favorite: raw.favorite === true,
    variables: resolveTemplateVariables(body, definitions),
    binding: normalizePromptTemplateBinding(raw.binding),
    ...(Array.isArray(raw.steps) && raw.steps.length ? { steps: normalizeWorkflowSteps(raw.steps) } : {}),
    createdAt,
    updatedAt: normalizeTimestamp(raw.updatedAt, createdAt),
  };
}

export function normalizePromptTemplates(
  value: unknown,
  now: number = Date.now(),
): PromptTemplate[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((template) => normalizePromptTemplate(template, now))
    .filter((template): template is PromptTemplate => template !== null);
}

export function createPromptTemplate(
  input: CreatePromptTemplateInput,
  now: number = Date.now(),
): PromptTemplate {
  const raw = asRecord(input);
  if (!raw || typeof raw.name !== 'string' || typeof raw.body !== 'string') {
    throw new TypeError('模板 name 和 body 必须是字符串');
  }
  return normalizePromptTemplate(input, now)!;
}

function valueToString(value: PromptTemplateValue): string | undefined {
  return value === null || value === undefined ? undefined : String(value);
}

function resolveValue(
  variable: PromptTemplateVariable,
  values: PromptTemplateValues,
): { text: string; missing: boolean } {
  const supplied = Object.prototype.hasOwnProperty.call(values, variable.name)
    ? values[variable.name]
    : undefined;
  let resolved = valueToString(supplied);
  if ((resolved === undefined || resolved === '') && variable.defaultValue !== undefined) {
    resolved = variable.defaultValue;
  }
  const missing = variable.required && (resolved === undefined || resolved === '');
  return { text: resolved ?? '', missing };
}

function renderableVariables(
  template: PromptTemplate | string,
  definitions: readonly PromptTemplateVariableInput[],
): { body: string; variables: PromptTemplateVariable[] } {
  const body = typeof template === 'string' ? template : template.body;
  return {
    body,
    variables: resolveTemplateVariables(
      body,
      typeof template === 'string' ? definitions : template.variables,
    ),
  };
}

/** 校验必填变量；额外传入的值会被忽略，空白字符串以外的字符串均视为已填写。 */
export function validatePromptTemplate(
  template: PromptTemplate | string,
  values: PromptTemplateValues = {},
  definitions: readonly PromptTemplateVariableInput[] = [],
): PromptTemplateValidationResult {
  const { variables } = renderableVariables(template, definitions);
  const missingVariables = variables
    .filter((variable) => resolveValue(variable, values).missing)
    .map((variable) => variable.name);
  return { valid: missingVariables.length === 0, missingVariables };
}

export class PromptTemplateValidationError extends Error {
  readonly missingVariables: string[];

  constructor(missingVariables: string[]) {
    super(`缺少必填模板变量：${missingVariables.join('、')}`);
    this.name = 'PromptTemplateValidationError';
    this.missingVariables = [...missingVariables];
  }
}

/**
 * 渲染变量并移除占位符转义。默认值用于未传、null、undefined 或空字符串；
 * 可选变量没有值或默认值时渲染为空字符串。变量值不会被二次解析。
 */
export function renderPromptTemplate(
  template: PromptTemplate | string,
  values: PromptTemplateValues = {},
  definitions: readonly PromptTemplateVariableInput[] = [],
): string {
  const { body, variables } = renderableVariables(template, definitions);
  const validation = validatePromptTemplate(template, values, definitions);
  if (!validation.valid) throw new PromptTemplateValidationError(validation.missingVariables);
  const byName = new Map(variables.map((variable) => [variable.name, variable]));

  return tokenize(body)
    .map((token) => {
      if (token.type === 'text') return token.value;
      const variable = byName.get(token.name) ?? { name: token.name, required: true };
      return resolveValue(variable, values).text;
    })
    .join('');
}
