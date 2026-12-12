import {
  ROLE_PACK_API_VERSION,
  ROLE_PACK_PERMISSIONS,
  type RolePackCapabilityKind,
  type RolePackCheck,
  type RolePackManifest,
  type RolePackPermission,
} from './types';
import { checkRolePackCompatibility } from './semver';

const ID = /^[a-z][a-z0-9._-]{0,63}$/;
const TARGET = /^[a-z][a-z0-9._:/-]{0,127}$/;
const TOP_LEVEL_KEYS = [
  'id', 'version', 'apiVersion', 'name', 'description', 'instructions', 'intents',
  'schemas', 'workflows', 'tools', 'capabilities', 'permissions', 'templates', 'checks', 'evalCases',
] as const;
const CAPABILITY_KINDS: RolePackCapabilityKind[] = ['prompt', 'data', 'workflow', 'tool', 'document', 'analysis'];
const BLOCKED_KEYS = new Set(['__proto__', 'prototype', 'constructor']);
const MAX_NODES = 30_000;
const MAX_DEPTH = 40;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function ownKeys(value: Record<string, unknown>): string[] {
  return Object.keys(value);
}

function unknownKeys(value: Record<string, unknown>, allowed: readonly string[]): string[] {
  return ownKeys(value).filter((key) => !allowed.includes(key));
}

function nonEmpty(value: unknown): value is string {
  return typeof value === 'string' && Boolean(value.trim());
}

function stringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string');
}

/** Rejects functions, cyclic values, prototype pollution keys, and other non-JSON input. */
export function validateDeclarativeJson(input: unknown, path = 'manifest'): string[] {
  const errors: string[] = [];
  const ancestors = new WeakSet<object>();
  let nodes = 0;
  const visit = (value: unknown, at: string, depth: number): void => {
    nodes += 1;
    if (nodes > MAX_NODES) { errors.push(`${path} 超过声明式 JSON 节点上限`); return; }
    if (depth > MAX_DEPTH) { errors.push(`${at} 嵌套过深`); return; }
    if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) errors.push(`${at} 必须包含有限数字`);
      return;
    }
    if (typeof value !== 'object') { errors.push(`${at} 不是可序列化的声明式 JSON`); return; }
    if (ancestors.has(value)) { errors.push(`${at} 不能包含循环引用`); return; }
    const prototype = Object.getPrototypeOf(value) as object | null;
    if (prototype !== Object.prototype && prototype !== null && !Array.isArray(value)) {
      errors.push(`${at} 必须是普通 JSON 对象`);
      return;
    }
    ancestors.add(value);
    if (Array.isArray(value)) value.forEach((item, index) => visit(item, `${at}[${index}]`, depth + 1));
    else {
      for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        if (BLOCKED_KEYS.has(key)) errors.push(`${at}.${key} 包含禁止的对象键`);
        visit(item, `${at}.${key}`, depth + 1);
      }
    }
    ancestors.delete(value);
  };
  visit(input, path, 0);
  return [...new Set(errors)];
}

function validateSchemaShape(schema: unknown, at: string, errors: string[]): void {
  if (!isRecord(schema)) { errors.push(`${at} 必须是 JSON Schema 对象`); return; }
  if (schema.type !== undefined) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.length || types.some((type) => !['object', 'array', 'string', 'number', 'integer', 'boolean', 'null'].includes(String(type)))) {
      errors.push(`${at}.type 含不支持的 JSON Schema 类型`);
    }
  }
  if (schema.required !== undefined && !stringArray(schema.required)) errors.push(`${at}.required 必须是字符串数组`);
  if (schema.properties !== undefined) {
    if (!isRecord(schema.properties)) errors.push(`${at}.properties 必须是对象`);
    else for (const [key, child] of Object.entries(schema.properties)) validateSchemaShape(child, `${at}.properties.${key}`, errors);
  }
  if (schema.items !== undefined) validateSchemaShape(schema.items, `${at}.items`, errors);
  for (const key of ['minimum', 'maximum', 'minLength', 'maxLength', 'minItems', 'maxItems']) {
    if (schema[key] !== undefined && (typeof schema[key] !== 'number' || !Number.isFinite(schema[key]))) errors.push(`${at}.${key} 必须是有限数字`);
  }
  if (schema.enum !== undefined && !Array.isArray(schema.enum)) errors.push(`${at}.enum 必须是数组`);
}

function validateNamedEntries(value: unknown, at: string, allowed: readonly string[], errors: string[], descriptionRequired = true): Record<string, unknown>[] {
  if (!Array.isArray(value)) { errors.push(`${at} 必须是数组`); return []; }
  const ids = new Set<string>();
  const entries: Record<string, unknown>[] = [];
  value.forEach((item, index) => {
    const path = `${at}[${index}]`;
    if (!isRecord(item)) { errors.push(`${path} 必须是对象`); return; }
    entries.push(item);
    for (const key of unknownKeys(item, allowed)) errors.push(`${path}.${key} 不是允许的声明式字段`);
    if (!nonEmpty(item.id) || !ID.test(item.id)) errors.push(`${path}.id 无效`);
    else if (ids.has(item.id)) errors.push(`${path}.id 重复：${item.id}`);
    else ids.add(item.id);
    if (!nonEmpty(item.name)) errors.push(`${path}.name 不能为空`);
    if (descriptionRequired && !nonEmpty(item.description)) errors.push(`${path}.description 不能为空`);
    if (!descriptionRequired && item.description !== undefined && !nonEmpty(item.description)) errors.push(`${path}.description 必须是非空字符串`);
  });
  return entries;
}

/** Full manifest validation. Returning an empty array means the package is safe to store as data. */
export function validateRolePackManifest(input: unknown, hostApiVersion = ROLE_PACK_API_VERSION): string[] {
  const errors = validateDeclarativeJson(input);
  if (!isRecord(input)) return [...errors, 'manifest 必须是对象'];
  for (const key of unknownKeys(input, [...TOP_LEVEL_KEYS, 'routing'])) errors.push(`manifest.${key} 不是允许的声明式字段；角色包不能附带可执行代码`);
  for (const key of TOP_LEVEL_KEYS) if (input[key] === undefined) errors.push(`manifest.${key} 为必填字段`);
  if (!nonEmpty(input.id) || !ID.test(input.id)) errors.push('manifest.id 须以字母开头，仅含小写字母数字、点、下划线和连字符（1–64 字）');
  if (!nonEmpty(input.name)) errors.push('manifest.name 不能为空');
  if (!nonEmpty(input.description)) errors.push('manifest.description 不能为空');
  const compatibility = checkRolePackCompatibility(input, hostApiVersion);
  if (!compatibility.compatible) errors.push(compatibility.reason!);

  if (!isRecord(input.instructions)) errors.push('manifest.instructions 必须是对象');
  else {
    for (const key of unknownKeys(input.instructions, ['system', 'guidelines', 'outputContract'])) errors.push(`manifest.instructions.${key} 不是允许的字段`);
    if (!nonEmpty(input.instructions.system)) errors.push('manifest.instructions.system 提示词不能为空');
    if (!stringArray(input.instructions.guidelines) || !input.instructions.guidelines.length || input.instructions.guidelines.some((item) => !item.trim())) {
      errors.push('manifest.instructions.guidelines 必须至少包含一条非空规则');
    }
    if (input.instructions.outputContract !== undefined && !nonEmpty(input.instructions.outputContract)) errors.push('manifest.instructions.outputContract 必须是非空字符串');
  }

  if (input.routing !== undefined) {
    if (!isRecord(input.routing) || unknownKeys(input.routing, ['kind', 'includes']).length || !['legal', 'code'].includes(String(input.routing.kind))
      || !stringArray(input.routing.includes) || !input.routing.includes.length || input.routing.includes.some((item) => !item.trim() || item.length > 128)) {
      errors.push('manifest.routing 必须包含 legal/code 类型和非空字面量关键词');
    }
  }

  if (!isRecord(input.schemas) || !ownKeys(input.schemas).length) errors.push('manifest.schemas 必须至少包含一个数据模式');
  else for (const [id, schema] of Object.entries(input.schemas)) {
    if (!ID.test(id)) errors.push(`manifest.schemas.${id} 的 ID 无效`);
    validateSchemaShape(schema, `manifest.schemas.${id}`, errors);
  }
  const schemaIds = new Set(isRecord(input.schemas) ? ownKeys(input.schemas) : []);

  const intents = validateNamedEntries(input.intents, 'manifest.intents', ['id', 'name', 'description', 'inputSchemaRef', 'outputSchemaRef', 'workflowRef'], errors);
  if (!intents.length) errors.push('manifest.intents 至少需要一个意图');
  for (const [index, intent] of intents.entries()) {
    if (!nonEmpty(intent.inputSchemaRef) || !schemaIds.has(intent.inputSchemaRef)) errors.push(`manifest.intents[${index}].inputSchemaRef 引用了不存在的数据模式`);
    if (intent.outputSchemaRef !== undefined && (typeof intent.outputSchemaRef !== 'string' || !schemaIds.has(intent.outputSchemaRef))) errors.push(`manifest.intents[${index}].outputSchemaRef 引用了不存在的数据模式`);
  }

  const workflows = validateNamedEntries(input.workflows, 'manifest.workflows', ['id', 'name', 'description', 'ref', 'steps'], errors);
  const workflowIds = new Set(workflows.map((item) => String(item.id)));
  workflows.forEach((workflow, index) => {
    if (!nonEmpty(workflow.ref) || !TARGET.test(workflow.ref)) errors.push(`manifest.workflows[${index}].ref 必须是无空白的主机工作流引用`);
    if (!Array.isArray(workflow.steps) || !workflow.steps.length) { errors.push(`manifest.workflows[${index}].steps 至少需要一个声明式步骤`); return; }
    const stepIds = new Set<string>();
    workflow.steps.forEach((step, stepIndex) => {
      const at = `manifest.workflows[${index}].steps[${stepIndex}]`;
      if (!isRecord(step)) { errors.push(`${at} 必须是对象`); return; }
      for (const key of unknownKeys(step, ['id', 'title', 'instructions', 'toolRefs', 'outputSchemaRef', 'requiresReview'])) errors.push(`${at}.${key} 不是允许的字段`);
      if (!nonEmpty(step.id) || !ID.test(step.id) || stepIds.has(step.id)) errors.push(`${at}.id 无效或重复`);
      else stepIds.add(step.id);
      if (!nonEmpty(step.title) || !nonEmpty(step.instructions)) errors.push(`${at} 的 title/instructions 不能为空`);
      if (step.outputSchemaRef !== undefined && (typeof step.outputSchemaRef !== 'string' || !schemaIds.has(step.outputSchemaRef))) errors.push(`${at}.outputSchemaRef 无效`);
      if (step.requiresReview !== undefined && typeof step.requiresReview !== 'boolean') errors.push(`${at}.requiresReview 必须是布尔值`);
    });
  });
  intents.forEach((intent, index) => {
    if (intent.workflowRef !== undefined && (typeof intent.workflowRef !== 'string' || !workflowIds.has(intent.workflowRef))) errors.push(`manifest.intents[${index}].workflowRef 引用了不存在的工作流`);
  });

  const permissions = Array.isArray(input.permissions) ? input.permissions : [];
  if (!Array.isArray(input.permissions)) errors.push('manifest.permissions 必须是权限数组');
  else {
    if (permissions.some((permission) => !ROLE_PACK_PERMISSIONS.includes(permission as RolePackPermission))) errors.push('manifest.permissions 含未知权限');
    if (new Set(permissions).size !== permissions.length) errors.push('manifest.permissions 不能重复');
  }
  const declaredPermissions = new Set(permissions);

  const tools = validateNamedEntries(input.tools, 'manifest.tools', ['id', 'name', 'description', 'target', 'permissions'], errors);
  const toolIds = new Set(tools.map((item) => String(item.id)));
  tools.forEach((tool, index) => {
    if (!nonEmpty(tool.target) || !TARGET.test(tool.target)) errors.push(`manifest.tools[${index}].target 必须是无空白的主机工具引用`);
    if (!Array.isArray(tool.permissions)) errors.push(`manifest.tools[${index}].permissions 必须是数组`);
    else if (tool.permissions.some((permission) => typeof permission !== 'string' || !declaredPermissions.has(permission))) errors.push(`manifest.tools[${index}].permissions 只能引用 manifest 已声明权限`);
  });
  workflows.forEach((workflow, workflowIndex) => {
    if (!Array.isArray(workflow.steps)) return;
    workflow.steps.forEach((step, stepIndex) => {
      if (!isRecord(step)) return;
      if (step.toolRefs !== undefined && (!stringArray(step.toolRefs) || step.toolRefs.some((id) => !toolIds.has(id)))) {
        errors.push(`manifest.workflows[${workflowIndex}].steps[${stepIndex}].toolRefs 引用了不存在的工具`);
      }
    });
  });

  const templates = validateNamedEntries(input.templates, 'manifest.templates', ['id', 'name', 'description', 'format', 'body', 'variables'], errors);
  const templateIds = new Set(templates.map((item) => String(item.id)));
  templates.forEach((template, index) => {
    if (template.format !== 'markdown' && template.format !== 'text') errors.push(`manifest.templates[${index}].format 仅支持 markdown/text`);
    if (!nonEmpty(template.body)) errors.push(`manifest.templates[${index}].body 不能为空`);
    if (!Array.isArray(template.variables)) { errors.push(`manifest.templates[${index}].variables 必须是数组`); return; }
    const variables = new Set<string>();
    template.variables.forEach((variable, variableIndex) => {
      const at = `manifest.templates[${index}].variables[${variableIndex}]`;
      if (!isRecord(variable)) { errors.push(`${at} 必须是对象`); return; }
      for (const key of unknownKeys(variable, ['name', 'description', 'required'])) errors.push(`${at}.${key} 不是允许的字段`);
      if (!nonEmpty(variable.name) || variables.has(variable.name)) errors.push(`${at}.name 无效或重复`);
      else variables.add(variable.name);
      if (!nonEmpty(variable.description) || typeof variable.required !== 'boolean') errors.push(`${at} 的 description/required 无效`);
    });
  });

  const checks = validateNamedEntries(input.checks, 'manifest.checks', ['id', 'name', 'description', 'kind', 'schemaRef', 'fields'], errors);
  if (!checks.length) errors.push('manifest.checks 至少需要一个确定性检查');
  const checkIds = new Set(checks.map((item) => String(item.id)));
  checks.forEach((check, index) => {
    if (!['json-schema', 'required-fields', 'evidence', 'legal-citation', 'loss-calculation'].includes(String(check.kind))) errors.push(`manifest.checks[${index}].kind 不受支持`);
    if (check.kind === 'json-schema' && (typeof check.schemaRef !== 'string' || !schemaIds.has(check.schemaRef))) errors.push(`manifest.checks[${index}].schemaRef 无效`);
    if (check.kind === 'required-fields' && (!stringArray(check.fields) || !check.fields.length)) errors.push(`manifest.checks[${index}].fields 至少需要一条路径`);
  });

  const evalCases = validateNamedEntries(input.evalCases, 'manifest.evalCases', ['id', 'name', 'description', 'checkId', 'input', 'expected'], errors, false);
  if (!evalCases.length) errors.push('manifest.evalCases 至少需要一个可运行评测用例');
  evalCases.forEach((evalCase, index) => {
    if (typeof evalCase.checkId !== 'string' || !checkIds.has(evalCase.checkId)) errors.push(`manifest.evalCases[${index}].checkId 引用了不存在的检查`);
    if (!isRecord(evalCase.expected)) { errors.push(`manifest.evalCases[${index}].expected 必须是对象`); return; }
    for (const key of unknownKeys(evalCase.expected, ['passed', 'issueCodes', 'output'])) errors.push(`manifest.evalCases[${index}].expected.${key} 不是允许的字段`);
    if (typeof evalCase.expected.passed !== 'boolean') errors.push(`manifest.evalCases[${index}].expected.passed 必须是布尔值`);
    if (evalCase.expected.issueCodes !== undefined && !stringArray(evalCase.expected.issueCodes)) errors.push(`manifest.evalCases[${index}].expected.issueCodes 必须是字符串数组`);
  });

  const capabilities = validateNamedEntries(input.capabilities, 'manifest.capabilities', ['id', 'name', 'description', 'kind', 'ref'], errors);
  if (!capabilities.length) errors.push('manifest.capabilities 至少需要一个能力');
  capabilities.forEach((capability, index) => {
    if (!CAPABILITY_KINDS.includes(capability.kind as RolePackCapabilityKind)) { errors.push(`manifest.capabilities[${index}].kind 无效`); return; }
    if (!nonEmpty(capability.ref)) { errors.push(`manifest.capabilities[${index}].ref 不能为空`); return; }
    const exists = capability.kind === 'prompt' ? capability.ref === 'instructions'
      : capability.kind === 'data' ? schemaIds.has(capability.ref)
        : capability.kind === 'workflow' ? workflowIds.has(capability.ref)
          : capability.kind === 'tool' ? toolIds.has(capability.ref)
            : capability.kind === 'document' ? templateIds.has(capability.ref)
              : checkIds.has(capability.ref);
    if (!exists) errors.push(`manifest.capabilities[${index}].ref 与 kind 不匹配或引用不存在`);
  });

  return [...new Set(errors)];
}

export function assertRolePackManifest(input: unknown, hostApiVersion = ROLE_PACK_API_VERSION): RolePackManifest {
  const errors = validateRolePackManifest(input, hostApiVersion);
  if (errors.length) throw new Error(errors.join('；'));
  return JSON.parse(JSON.stringify(input)) as RolePackManifest;
}

export const defineRolePack = assertRolePackManifest;

/** Compile-time helper for built-ins and third-party manifest authors. */
export function rolePackCheck<T extends RolePackCheck>(check: T): T {
  return check;
}
