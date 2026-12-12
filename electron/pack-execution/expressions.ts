import type { PackExecutionStep, PackValueExpression } from '../../src/features/packs/types';
import { PackExecutionError, type PackExecutionCheckpoint } from './types';

const BLOCKED_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);
const MAX_DEPTH = 100;
// Delivery checkpoints compose source previews, engine state and publication history.
// Keep a hard ceiling while allowing fully sourced multi-revision deliveries to commit atomically.
const MAX_NODES = 250_000;
const MAX_PATH_LENGTH = 1_024;
const MAX_PATH_SEGMENTS = 128;

function invalid(message: string, cause?: unknown): never {
  throw new PackExecutionError('INVALID_EXPRESSION', message, cause);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

/** A bounded, accessor-free JSON copy. No host object crosses into an engine or broker. */
export function clonePackJson<T>(value: T): T {
  const ancestors = new Set<object>();
  let nodes = 0;

  const copy = (current: unknown, depth: number, at = '$'): unknown => {
    nodes += 1;
    if (nodes > MAX_NODES) invalid('JSON 节点数量超过限制');
    if (depth > MAX_DEPTH) invalid('JSON 嵌套深度超过限制');
    if (current === null || typeof current === 'string' || typeof current === 'boolean') return current;
    if (typeof current === 'number') {
      if (!Number.isFinite(current)) invalid('JSON 数字必须有限');
      return current;
    }
    if (typeof current !== 'object') invalid(`不支持的 JSON 类型：${typeof current}（${at}）`);
    if (ancestors.has(current)) invalid('JSON 不能包含循环引用');

    const array = Array.isArray(current);
    if (!array && !isPlainObject(current)) invalid('只允许普通 JSON 对象和数组');
    ancestors.add(current);
    try {
      if (array) {
        const result: unknown[] = [];
        for (let index = 0; index < current.length; index += 1) {
          if (!Object.prototype.hasOwnProperty.call(current, index)) invalid('JSON 数组不能包含空槽');
          const descriptor = Object.getOwnPropertyDescriptor(current, String(index));
          if (!descriptor || !('value' in descriptor)) invalid('JSON 不允许访问器属性');
          result.push(copy(descriptor.value, depth + 1, `${at}[${index}]`));
        }
        return result;
      }

      const result: Record<string, unknown> = {};
      for (const key of Object.keys(current)) {
        if (BLOCKED_SEGMENTS.has(key)) invalid(`JSON 键不安全：${key}`);
        const descriptor = Object.getOwnPropertyDescriptor(current, key);
        if (!descriptor || !('value' in descriptor)) invalid('JSON 不允许访问器属性');
        result[key] = copy(descriptor.value, depth + 1, `${at}.${key}`);
      }
      return result;
    } finally {
      ancestors.delete(current);
    }
  };

  return copy(value, 0) as T;
}

function pointerSegments(path: string): string[] {
  if (!path.startsWith('/')) invalid('JSON Pointer 必须以 / 开头');
  return path.slice(1).split('/').map((segment) => {
    if (/~(?:[^01]|$)/.test(segment)) invalid('JSON Pointer 包含无效的转义');
    return segment.replace(/~1/g, '/').replace(/~0/g, '~');
  });
}

function dottedSegments(path: string): string[] {
  if (path === '' || path === '$') return [];
  let rest = path;
  if (rest.startsWith('$')) {
    rest = rest.slice(1);
    if (rest.startsWith('.')) rest = rest.slice(1);
    else if (!rest.startsWith('[')) invalid('JSON path 的 $ 后只能是 . 或 [');
  }

  const segments: string[] = [];
  let index = 0;
  let expectsSegment = true;
  while (index < rest.length) {
    if (rest[index] === '.') {
      if (expectsSegment) invalid('JSON path 不能包含空属性段');
      expectsSegment = true;
      index += 1;
      continue;
    }
    if (rest[index] === '[') {
      const close = rest.indexOf(']', index + 1);
      if (close < 0) invalid('JSON path 数组下标缺少 ]');
      const token = rest.slice(index + 1, close);
      if (!/^(?:0|[1-9]\d*)$/.test(token) || !Number.isSafeInteger(Number(token))) {
        invalid('JSON path 只允许非负安全整数数组下标');
      }
      segments.push(token);
      index = close + 1;
      expectsSegment = false;
      continue;
    }

    if (!expectsSegment) invalid('JSON path 属性之间必须使用 .');
    const start = index;
    while (index < rest.length && rest[index] !== '.' && rest[index] !== '[') index += 1;
    const token = rest.slice(start, index);
    if (!token) invalid('JSON path 不能包含空属性段');
    segments.push(token);
    expectsSegment = false;
  }
  if (expectsSegment && rest.length) invalid('JSON path 不能以 . 结尾');
  return segments;
}

export function parsePackJsonPath(path: string): string[] {
  if (typeof path !== 'string' || path.length > MAX_PATH_LENGTH) invalid('JSON path 无效或过长');
  const segments = path.startsWith('/') ? pointerSegments(path) : dottedSegments(path);
  if (segments.length > MAX_PATH_SEGMENTS) invalid('JSON path 段数超过限制');
  for (const segment of segments) {
    if (!segment || BLOCKED_SEGMENTS.has(segment)) invalid('JSON path 包含空段或不安全属性');
  }
  return segments;
}

export function readPackJsonPath(root: unknown, path: string): unknown {
  const segments = parsePackJsonPath(path);
  let current = root;
  for (const segment of segments) {
    if (Array.isArray(current)) {
      if (!/^(?:0|[1-9]\d*)$/.test(segment)) invalid(`数组路径段必须是下标：${segment}`);
      const index = Number(segment);
      if (index >= current.length || !Object.prototype.hasOwnProperty.call(current, index)) {
        invalid(`JSON path 不存在：${path}`);
      }
      current = current[index];
      continue;
    }
    if (!isPlainObject(current) || !Object.prototype.hasOwnProperty.call(current, segment)) {
      invalid(`JSON path 不存在：${path}`);
    }
    const descriptor = Object.getOwnPropertyDescriptor(current, segment);
    if (!descriptor || !('value' in descriptor)) invalid('JSON path 不允许经过访问器属性');
    current = descriptor.value;
  }
  return clonePackJson(current);
}

export interface PackExpressionContext {
  input: unknown;
  checkpoint: PackExecutionCheckpoint;
  steps: readonly PackExecutionStep[];
  currentStepId: string;
}

function latestEngineCheckpoint(checkpoint: PackExecutionCheckpoint): unknown {
  for (let index = checkpoint.completedStepIds.length - 1; index >= 0; index -= 1) {
    const output = checkpoint.stepOutputs[checkpoint.completedStepIds[index]];
    if (output?.checkpoint !== undefined) return output.checkpoint;
  }
  return checkpoint.initialEngineCheckpoint;
}

/** Only the three declaration expression forms are accepted; strings are never evaluated. */
export function resolvePackExpression(expression: PackValueExpression, context: PackExpressionContext): unknown {
  if (!isPlainObject(expression) || typeof expression.kind !== 'string') invalid('表达式必须是普通对象');
  if (expression.kind === 'literal') {
    if (Object.keys(expression).some((key) => !['kind', 'value'].includes(key))) invalid('literal 表达式含未知字段');
    return clonePackJson(expression.value);
  }

  if (expression.kind === 'reference') {
    if (Object.keys(expression).some((key) => !['kind', 'source', 'path'].includes(key))) invalid('reference 表达式含未知字段');
    if (!['input', 'checkpoint', 'engine'].includes(expression.source)) invalid('reference 只能引用 input、checkpoint 或 engine');
    const root = expression.source === 'input' ? context.input : expression.source === 'engine' ? latestEngineCheckpoint(context.checkpoint) : context.checkpoint;
    return readPackJsonPath(root, expression.path);
  }

  if (expression.kind !== 'step') invalid(`不支持的表达式类型：${String((expression as unknown as { kind?: unknown }).kind)}`);
  if (Object.keys(expression).some((key) => !['kind', 'stepId', 'path'].includes(key))) invalid('step 表达式含未知字段');
  const currentIndex = context.steps.findIndex((step) => step.id === context.currentStepId);
  const sourceIndex = context.steps.findIndex((step) => step.id === expression.stepId);
  if (currentIndex < 0 || sourceIndex < 0 || sourceIndex >= currentIndex) {
    invalid(`步骤只能引用前序步骤：${expression.stepId}`);
  }
  if (!context.checkpoint.completedStepIds.includes(expression.stepId)) {
    invalid(`前序步骤尚未完成：${expression.stepId}`);
  }
  const record = context.checkpoint.stepOutputs[expression.stepId];
  if (!record) invalid(`前序步骤输出不存在：${expression.stepId}`);
  return readPackJsonPath(record.output, expression.path);
}

export function validatePackExpression(expression: PackValueExpression): void {
  if (!isPlainObject(expression)) invalid('表达式必须是普通对象');
  if (expression.kind === 'literal') clonePackJson(expression.value);
  else if (expression.kind === 'reference' || expression.kind === 'step') parsePackJsonPath(expression.path);
  else invalid(`不支持的表达式类型：${String((expression as unknown as { kind?: unknown }).kind)}`);
}
