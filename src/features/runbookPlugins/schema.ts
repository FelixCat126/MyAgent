import type { JsonSchema } from './types';

const TYPES = new Set(['object', 'array', 'string', 'number', 'integer', 'boolean', 'null']);

function typeOf(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (typeof value === 'number' && Number.isInteger(value)) return 'integer';
  return typeof value;
}

function matchesType(expected: string, value: unknown): boolean {
  const actual = typeOf(value);
  return expected === actual || (expected === 'number' && actual === 'integer');
}

export function validateRunbookPluginSchema(schema: JsonSchema, input = false): string[] {
  const errors: string[] = [];
  if (!schema || typeof schema !== 'object' || Array.isArray(schema)) return ['Schema 必须是对象'];
  if (schema.type !== undefined && (typeof schema.type !== 'string' || !TYPES.has(schema.type))) errors.push('Schema type 无效');
  if (input && schema.type !== 'object') errors.push('inputSchema.type 必须是 object');
  if (input && (!schema.properties || typeof schema.properties !== 'object' || Array.isArray(schema.properties))) errors.push('inputSchema 必须含 properties');
  if (schema.required !== undefined && (!Array.isArray(schema.required) || schema.required.some((key) => typeof key !== 'string'))) errors.push('Schema.required 必须是字符串数组');
  if (schema.properties !== undefined) {
    if (!schema.properties || typeof schema.properties !== 'object' || Array.isArray(schema.properties)) errors.push('Schema.properties 必须是对象');
    else for (const [key, child] of Object.entries(schema.properties)) {
      if (!child || typeof child !== 'object' || Array.isArray(child)) errors.push(`Schema.properties.${key} 必须是对象`);
      else errors.push(...validateRunbookPluginSchema(child as JsonSchema).map((error) => `${key}: ${error}`));
    }
  }
  if (schema.items !== undefined && (!schema.items || typeof schema.items !== 'object' || Array.isArray(schema.items))) errors.push('Schema.items 必须是对象');
  else if (schema.items) errors.push(...validateRunbookPluginSchema(schema.items as JsonSchema).map((error) => `items: ${error}`));
  return errors;
}

/** Small deterministic JSON-schema subset used at the trust boundary before and after sandbox execution. */
export function validateRunbookPluginValue(schema: JsonSchema, value: unknown, path = 'value'): string[] {
  const errors: string[] = [];
  if (typeof schema.type === 'string' && !matchesType(schema.type, value)) {
    return [`${path} 应为 ${schema.type}，实际为 ${typeOf(value)}`];
  }
  if (schema.const !== undefined && JSON.stringify(value) !== JSON.stringify(schema.const)) errors.push(`${path} 不等于 const`);
  if (Array.isArray(schema.enum) && !schema.enum.some((item) => JSON.stringify(item) === JSON.stringify(value))) errors.push(`${path} 不在 enum 中`);
  if (typeof value === 'string') {
    if (typeof schema.minLength === 'number' && value.length < schema.minLength) errors.push(`${path} 长度小于 ${schema.minLength}`);
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength) errors.push(`${path} 长度超过 ${schema.maxLength}`);
    if (typeof schema.pattern === 'string') {
      try { if (!new RegExp(schema.pattern).test(value)) errors.push(`${path} 不匹配 pattern`); }
      catch { errors.push(`${path} 的 Schema pattern 无效`); }
    }
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) errors.push(`${path} 必须是有限数字`);
    if (typeof schema.minimum === 'number' && value < schema.minimum) errors.push(`${path} 小于 minimum`);
    if (typeof schema.maximum === 'number' && value > schema.maximum) errors.push(`${path} 大于 maximum`);
  }
  if (Array.isArray(value)) {
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) errors.push(`${path} 元素少于 minItems`);
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) errors.push(`${path} 元素超过 maxItems`);
    if (schema.items && typeof schema.items === 'object' && !Array.isArray(schema.items)) {
      value.forEach((item, index) => errors.push(...validateRunbookPluginValue(schema.items as JsonSchema, item, `${path}.${index}`)));
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const record = value as Record<string, unknown>;
    const properties = schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? schema.properties as Record<string, JsonSchema> : {};
    for (const key of (schema.required as string[] | undefined) ?? []) {
      if (record[key] === undefined || record[key] === null || record[key] === '') errors.push(`${path}.${key} 为必填项`);
    }
    for (const [key, item] of Object.entries(record)) {
      if (properties[key]) errors.push(...validateRunbookPluginValue(properties[key], item, `${path}.${key}`));
      else if (schema.additionalProperties === false) errors.push(`${path}.${key} 不允许出现`);
    }
  }
  return errors;
}

export function assertRunbookPluginInput(schema: JsonSchema, input: Record<string, unknown>): void {
  const errors = validateRunbookPluginValue(schema, input, 'input');
  if (errors.length) throw new Error(errors.join('；'));
}

export function assertRunbookPluginOutput(schema: JsonSchema, output: unknown): void {
  const errors = validateRunbookPluginValue(schema, output, 'output');
  if (errors.length) throw new Error(errors.join('；'));
}
