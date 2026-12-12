const BLOCKED_PATH_SEGMENTS = new Set(['__proto__', 'prototype', 'constructor']);
const SAFE_WORKSPACE_PATH = /^[a-zA-Z_$][a-zA-Z0-9_$-]*(?:\.[a-zA-Z_$][a-zA-Z0-9_$-]*|\[\d+\])*$/;
const PATH_SEGMENT = /([^ .[\]]+)|\[(\d+)\]/g;

export type WorkspacePathSegment = string | number;

export function parseWorkspacePath(path: string): WorkspacePathSegment[] | null {
  if (!path || path.length > 256 || !SAFE_WORKSPACE_PATH.test(path)) return null;
  const segments: WorkspacePathSegment[] = [];
  for (const match of path.matchAll(PATH_SEGMENT)) {
    const segment = match[2] === undefined ? match[1] : Number(match[2]);
    if (typeof segment === 'string' && (!segment || BLOCKED_PATH_SEGMENTS.has(segment))) return null;
    segments.push(segment);
  }
  // A leading JSONPath-style root marker addresses the value itself; it is not
  // a literal "$" property (notably for scalar array item fields).
  if (segments[0] === '$') segments.shift();
  return segments;
}

export function getWorkspaceValue(root: unknown, path: string): unknown {
  const segments = parseWorkspacePath(path);
  if (!segments) return undefined;
  let current = root;
  for (const segment of segments) {
    if (typeof segment === 'number') {
      if (!Array.isArray(current)) return undefined;
      current = current[segment];
    } else {
      if (!current || typeof current !== 'object' || Array.isArray(current)) return undefined;
      if (!Object.prototype.hasOwnProperty.call(current, segment)) return undefined;
      current = (current as Record<string, unknown>)[segment];
    }
  }
  return current;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value) as object | null;
  return prototype === Object.prototype || prototype === null;
}

function setSegments(current: unknown, segments: readonly WorkspacePathSegment[], value: unknown): unknown {
  const [head, ...rest] = segments;
  if (head === undefined) return value;
  if (typeof head === 'number') {
    const result = Array.isArray(current) ? [...current] : [];
    result[head] = rest.length ? setSegments(result[head], rest, value) : value;
    return result;
  }
  if (BLOCKED_PATH_SEGMENTS.has(head)) return current;
  const result: Record<string, unknown> = isPlainObject(current) ? { ...current } : {};
  result[head] = rest.length ? setSegments(result[head], rest, value) : value;
  return result;
}

export function setWorkspaceValue(root: unknown, path: string, value: unknown): unknown {
  const segments = parseWorkspacePath(path);
  if (!segments) return root;
  return setSegments(root, segments, value);
}

/** Clone only JSON-shaped host data and drop prototype-bearing or executable values. */
export function cloneWorkspaceData(value: unknown, depth = 0, ancestors = new WeakSet<object>()): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (!value || typeof value !== 'object' || depth > 64) return undefined;
  if (ancestors.has(value)) return undefined;
  if (!Array.isArray(value) && !isPlainObject(value)) return undefined;
  ancestors.add(value);
  if (Array.isArray(value)) {
    const result = value.map((item) => cloneWorkspaceData(item, depth + 1, ancestors) ?? null);
    ancestors.delete(value);
    return result;
  }
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    if (BLOCKED_PATH_SEGMENTS.has(key)) continue;
    const cloned = cloneWorkspaceData(child, depth + 1, ancestors);
    if (cloned !== undefined) result[key] = cloned;
  }
  ancestors.delete(value);
  return result;
}

export function cloneWorkspaceInput(value: unknown): Record<string, unknown> {
  const cloned = cloneWorkspaceData(value);
  return isPlainObject(cloned) ? cloned : {};
}

export function stringifyWorkspaceValue(value: unknown): string {
  const ancestors = new WeakSet<object>();
  try {
    const serialized = JSON.stringify(value, (_key, item: unknown) => {
      if (typeof item === 'bigint') return String(item);
      if (typeof item === 'function' || typeof item === 'symbol' || typeof item === 'undefined') return '[unsupported value]';
      if (item && typeof item === 'object') {
        if (ancestors.has(item)) return '[circular value]';
        ancestors.add(item);
      }
      return item;
    }, 2);
    return serialized ?? String(value);
  } catch {
    return String(value);
  }
}
