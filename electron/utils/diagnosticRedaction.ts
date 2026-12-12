import { strToU8, zipSync } from 'fflate';

/** Stable placeholder used for every removed value. */
export const REDACTED = '[REDACTED]' as const;

export const REDACTION_KINDS = [
  'sensitive-key',
  'env-value',
  'sensitive-header',
  'authorization',
  'url-userinfo',
  'url-query',
  'jwt',
  'pem',
  'api-key',
  'path',
  'unsafe-value',
] as const;

export type RedactionKind = (typeof REDACTION_KINDS)[number];

export interface RedactionStats {
  total: number;
  byKind: Record<RedactionKind, number>;
}

export interface RedactionResult<T> {
  value: T;
  stats: RedactionStats;
}

export interface RedactionOptions {
  /** Optional non-standard home directory to remove in addition to /Users and /home. */
  homeDir?: string;
  /** Electron app.getPath('userData'), when available to the caller. No Electron import is needed here. */
  userDataDir?: string;
}

export interface DiagnosticLogEntry {
  name: string;
  content: string | Uint8Array;
}

export type DiagnosticLogs =
  | string
  | Uint8Array
  | Readonly<Record<string, string | Uint8Array>>
  | readonly DiagnosticLogEntry[];

export interface DiagnosticsZipInput {
  manifest: unknown;
  report: unknown;
  logs?: DiagnosticLogs;
}

export interface DiagnosticsZipOptions extends RedactionOptions {
  /** Per-call limits may only lower the hard defaults below. */
  maxInputBytes?: number;
  maxEntryBytes?: number;
  maxLogFiles?: number;
}

export interface DiagnosticRedactionReport {
  version: 1;
  marker: typeof REDACTED;
  entries: string[];
  stats: RedactionStats;
  warnings: string[];
}

export interface DiagnosticsZipResult {
  bytes: Uint8Array;
  entries: string[];
  stats: RedactionStats;
  warnings: string[];
  redactionReport: DiagnosticRedactionReport;
}

export const DIAGNOSTIC_ZIP_LIMITS = Object.freeze({
  maxInputBytes: 8 * 1024 * 1024,
  maxEntryBytes: 2 * 1024 * 1024,
  maxLogFiles: 32,
  maxDepth: 64,
  maxNodes: 100_000,
});

const FIXED_ZIP_MTIME = new Date(1980, 0, 1, 0, 0, 0, 0);
const MAX_DEPTH = DIAGNOSTIC_ZIP_LIMITS.maxDepth;
const MAX_NODES = DIAGNOSTIC_ZIP_LIMITS.maxNodes;

const EXACT_SENSITIVE_KEYS = new Set([
  'auth',
  'credential',
  'credentials',
  'key',
  'passwd',
  'password',
  'pwd',
  'secret',
  'sessionid',
  'setcookie',
]);

const SENSITIVE_KEY_SUFFIX =
  /(?:apikey|appkey|token|authorization|cookie|password|passwd|passphrase|secret|credentials?|privatekey|accesskey|authkey|sessionkey|signingkey|encryptionkey|masterkey)$/;

const ENV_KEYS = new Set(['env', 'processenv', 'environmentvariables']);
const TEXT_SENSITIVE_KEY =
  '(?:[a-z0-9]+[_-])*(?:api[_-]?key|app[_-]?key|access[_-]?key|private[_-]?key|secret(?:[_-]?key)?|client[_-]?secret|(?:access[_-]?|refresh[_-]?|auth[_-]?|id[_-]?)?token|authorization|proxy[_-]?authorization|cookie|set[_-]?cookie|password|passwd|passphrase|pwd|credential(?:s)?|auth|key)';
const TEXT_QUERY_KEY =
  '(?:[a-z0-9]+[_-])*(?:api[_-]?key|key|token|access[_-]?token|refresh[_-]?token|id[_-]?token|auth|authorization|password|passwd|pwd|secret|client[_-]?secret|signature|sig|credential(?:s)?|session(?:[_-]?id)?|x[_-]amz[_-]security[_-]token|x[_-]amz[_-]credential|x[_-]goog[_-]signature)';

const PEM_RE = /-----BEGIN ([A-Z0-9][A-Z0-9 ]*)-----[\s\S]*?(?:-----END \1-----|$)/g;
const SENSITIVE_HEADER_RE =
  /(^[ \t]*(?:proxy-authorization|authorization|cookie|set-cookie|x-api-key|x-auth-token)[ \t]*:[ \t]*)([^\r\n]*)/gim;
const AUTHORIZATION_RE = /\b(Bearer|Basic)([ \t]+)([A-Za-z0-9._~+/=-]+)/gi;
const URL_USERINFO_RE = /(\b[a-z][a-z0-9+.-]*:\/\/)([^\s/?#@]+)@/gi;
const URL_QUERY_RE = new RegExp(`([?&#](?:${TEXT_QUERY_KEY})=)([^&#\\s"'<>]*)`, 'gi');
const JWT_RE = /\beyJ[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{2,}\.[A-Za-z0-9_-]{2,}\b/g;
const COMMON_KEY_RES = [
  /\b(?:sk|rk)[-_][A-Za-z0-9][A-Za-z0-9_-]{7,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{8,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{8,}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{8,}\b/g,
  /\bAIza[A-Za-z0-9_-]{20,}\b/g,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g,
];
const DOUBLE_QUOTED_ASSIGNMENT_RE = new RegExp(
  `(^|[\\s,{;(?&])(["']?${TEXT_SENSITIVE_KEY}["']?[ \\t]*[:=][ \\t]*)"([^"\\r\\n]*)"`,
  'gim',
);
const SINGLE_QUOTED_ASSIGNMENT_RE = new RegExp(
  `(^|[\\s,{;(?&])(["']?${TEXT_SENSITIVE_KEY}["']?[ \\t]*[:=][ \\t]*)'([^'\\r\\n]*)'`,
  'gim',
);
const UNCLOSED_QUOTED_ASSIGNMENT_RE = new RegExp(
  `(^|[\\s,{;(?&])(["']?${TEXT_SENSITIVE_KEY}["']?[ \\t]*[:=][ \\t]*)(["'])(?![^\\r\\n]*\\3)[^\\r\\n]*`,
  'gim',
);
const UNQUOTED_ASSIGNMENT_RE = new RegExp(
  `(^|[\\s,{;(?&])(["']?${TEXT_SENSITIVE_KEY}["']?[ \\t]*[:=][ \\t]*)([^\\s,;}&<>"']+)`,
  'gim',
);
const USER_HOME_PATH_RE = /((?:\b[A-Za-z]:)?[\\/]Users[\\/])([^\\/\r\n"'<>]+)/g;
const POSIX_HOME_PATH_RE = /(\/home\/)([^/\s"'<>\\]+)/g;
const SAFE_LOG_NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const WINDOWS_RESERVED_NAME_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

function normalizedKey(key: string): string {
  return key.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
}

function isSensitiveKey(key: string): boolean {
  const normalized = normalizedKey(key);
  return EXACT_SENSITIVE_KEYS.has(normalized) || SENSITIVE_KEY_SUFFIX.test(normalized);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

export function createRedactionStats(): RedactionStats {
  const byKind = {} as Record<RedactionKind, number>;
  for (const kind of REDACTION_KINDS) byKind[kind] = 0;
  return { total: 0, byKind };
}

function countRedaction(stats: RedactionStats, kind: RedactionKind, count = 1): void {
  stats.total += count;
  stats.byKind[kind] += count;
}

function mergeStats(target: RedactionStats, source: RedactionStats): void {
  target.total += source.total;
  for (const kind of REDACTION_KINDS) target.byKind[kind] += source.byKind[kind];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function configuredPathVariants(configuredPath: string): string[] {
  if (/[\0\r\n]/.test(configuredPath)) return [];
  let path = configuredPath.trim();
  if (!/^(?:\/|[A-Za-z]:[\\/]|\\\\)/.test(path)) return [];
  if (/^(?:\/|[A-Za-z]:[\\/]?|\\\\)$/.test(path)) return [];
  while (path.length > 1 && /[\\/]$/.test(path)) path = path.slice(0, -1);
  if (/^[A-Za-z]:$/.test(path)) return [];

  const variants = new Set<string>([path]);
  if (/^[A-Za-z]:[\\/]|^\\\\/.test(path)) {
    variants.add(path.replace(/\\/g, '/'));
    variants.add(path.replace(/\//g, '\\'));
  }
  for (const variant of [...variants]) {
    try {
      variants.add(encodeURI(variant));
    } catch {
      // An ill-formed configured path is ignored; generic home redaction still applies.
    }
  }
  return [...variants].filter(Boolean).sort((a, b) => b.length - a.length);
}

function redactConfiguredPath(text: string, configuredPath: string, stats: RedactionStats): string {
  let output = text;
  for (const variant of configuredPathVariants(configuredPath)) {
    const caseInsensitive = /^[A-Za-z]:[\\/]|^\\\\/.test(variant);
    const pattern = new RegExp(
      `${escapeRegExp(variant)}(?=$|[\\/\\s)"'\\],};:])`,
      caseInsensitive ? 'gi' : 'g',
    );
    output = output.replace(pattern, () => {
      countRedaction(stats, 'path');
      return REDACTED;
    });
  }
  return output;
}

function redactTextInternal(text: string, options: RedactionOptions, stats: RedactionStats): string {
  let output = text;

  output = output.replace(PEM_RE, () => {
    countRedaction(stats, 'pem');
    return REDACTED;
  });

  output = output.replace(SENSITIVE_HEADER_RE, (match, prefix: string, value: string) => {
    if (!value.trim() || value.trim() === REDACTED) return match;
    countRedaction(stats, 'sensitive-header');
    return prefix + REDACTED;
  });

  output = output.replace(AUTHORIZATION_RE, (_match, scheme: string, whitespace: string) => {
    countRedaction(stats, 'authorization');
    return scheme + whitespace + REDACTED;
  });

  output = output.replace(URL_USERINFO_RE, (match, scheme: string, userinfo: string) => {
    if (userinfo === REDACTED) return match;
    countRedaction(stats, 'url-userinfo');
    return scheme + REDACTED + '@';
  });

  output = output.replace(URL_QUERY_RE, (match, prefix: string, value: string) => {
    if (!value || value === REDACTED) return match;
    countRedaction(stats, 'url-query');
    return prefix + REDACTED;
  });

  const quotedReplacement = (quote: string) =>
    (match: string, boundary: string, prefix: string, value: string) => {
      if (!value || value === REDACTED) return match;
      countRedaction(stats, 'sensitive-key');
      return boundary + prefix + quote + REDACTED + quote;
    };
  output = output.replace(DOUBLE_QUOTED_ASSIGNMENT_RE, quotedReplacement('"'));
  output = output.replace(SINGLE_QUOTED_ASSIGNMENT_RE, quotedReplacement("'"));

  output = output.replace(
    UNCLOSED_QUOTED_ASSIGNMENT_RE,
    (_match, boundary: string, prefix: string, quote: string) => {
      countRedaction(stats, 'sensitive-key');
      return boundary + prefix + quote + REDACTED;
    },
  );

  output = output.replace(UNQUOTED_ASSIGNMENT_RE, (match, boundary: string, prefix: string, value: string) => {
    if (!value || value === REDACTED) return match;
    countRedaction(stats, 'sensitive-key');
    return boundary + prefix + REDACTED;
  });

  output = output.replace(JWT_RE, () => {
    countRedaction(stats, 'jwt');
    return REDACTED;
  });

  for (const pattern of COMMON_KEY_RES) {
    output = output.replace(pattern, () => {
      countRedaction(stats, 'api-key');
      return REDACTED;
    });
  }

  if (options.userDataDir) output = redactConfiguredPath(output, options.userDataDir, stats);
  if (options.homeDir) output = redactConfiguredPath(output, options.homeDir, stats);

  output = output.replace(USER_HOME_PATH_RE, (match, prefix: string, username: string) => {
    if (username === REDACTED) return match;
    countRedaction(stats, 'path');
    return prefix + REDACTED;
  });
  output = output.replace(POSIX_HOME_PATH_RE, (match, prefix: string, username: string) => {
    if (username === REDACTED) return match;
    countRedaction(stats, 'path');
    return prefix + REDACTED;
  });

  return output;
}

interface RedactionState {
  nodes: number;
  active: WeakSet<object>;
}

function unsafeValue(stats: RedactionStats): typeof REDACTED {
  countRedaction(stats, 'unsafe-value');
  return REDACTED;
}

function redactEnvInternal(value: unknown, stats: RedactionStats): unknown {
  if (value === REDACTED) return value;
  if (Array.isArray(value)) {
    const output = new Array<unknown>(value.length);
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
      if (!descriptor) continue;
      if ('value' in descriptor && descriptor.value === REDACTED) output[index] = REDACTED;
      else {
        output[index] = REDACTED;
        countRedaction(stats, 'env-value');
      }
    }
    return output;
  }
  if (isPlainObject(value)) {
    let keys: string[];
    try {
      keys = Object.keys(value);
    } catch {
      countRedaction(stats, 'env-value');
      return REDACTED;
    }
    const entries: Array<[string, unknown]> = [];
    for (const key of keys) {
      let descriptor: PropertyDescriptor | undefined;
      try {
        descriptor = Object.getOwnPropertyDescriptor(value, key);
      } catch {
        descriptor = undefined;
      }
      if (descriptor && 'value' in descriptor && descriptor.value === REDACTED) entries.push([key, REDACTED]);
      else {
        entries.push([key, REDACTED]);
        countRedaction(stats, 'env-value');
      }
    }
    return Object.fromEntries(entries);
  }
  countRedaction(stats, 'env-value');
  return REDACTED;
}

function redactValueInternal(
  value: unknown,
  options: RedactionOptions,
  stats: RedactionStats,
  state: RedactionState,
  depth: number,
): unknown {
  state.nodes += 1;
  if (state.nodes > MAX_NODES || depth > MAX_DEPTH) return unsafeValue(stats);

  if (value === REDACTED) return value;
  if (typeof value === 'string') return redactTextInternal(value, options, stats);
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value !== 'object') return unsafeValue(stats);
  if (state.active.has(value)) return unsafeValue(stats);

  if (!Array.isArray(value) && !isPlainObject(value)) return unsafeValue(stats);
  state.active.add(value);
  try {
    if (Array.isArray(value)) {
      const output = new Array<unknown>(value.length);
      for (let index = 0; index < value.length; index += 1) {
        if (state.nodes > MAX_NODES) return unsafeValue(stats);
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor) continue;
        if (!('value' in descriptor)) {
          output[index] = unsafeValue(stats);
          continue;
        }
        output[index] = redactValueInternal(descriptor.value, options, stats, state, depth + 1);
      }
      return output;
    }

    const keys = Object.keys(value);
    const entries: Array<[string, unknown]> = [];
    for (const key of keys) {
      if (state.nodes > MAX_NODES) return unsafeValue(stats);
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor) continue;
      if (isSensitiveKey(key)) {
        entries.push([key, REDACTED]);
        if (!('value' in descriptor) || descriptor.value !== REDACTED) countRedaction(stats, 'sensitive-key');
      } else if (ENV_KEYS.has(normalizedKey(key))) {
        if (!('value' in descriptor)) {
          entries.push([key, REDACTED]);
          countRedaction(stats, 'env-value');
        } else {
          entries.push([key, redactEnvInternal(descriptor.value, stats)]);
        }
      } else if (!('value' in descriptor)) {
        entries.push([key, unsafeValue(stats)]);
      } else {
        entries.push([key, redactValueInternal(descriptor.value, options, stats, state, depth + 1)]);
      }
    }
    return Object.fromEntries(entries);
  } catch {
    return unsafeValue(stats);
  } finally {
    state.active.delete(value);
  }
}

/** Redact a log fragment or other free-form text, returning both text and counts. */
export function redactDiagnosticText(text: string, options: RedactionOptions = {}): RedactionResult<string> {
  const stats = createRedactionStats();
  if (typeof text !== 'string') return { value: unsafeValue(stats), stats };
  return { value: redactTextInternal(text, options, stats), stats };
}

/**
 * Recursively redact JSON-like objects and arrays without mutating the input.
 * Cyclic, accessor-based, excessively deep, and non-plain values fail closed to REDACTED.
 */
export function redactDiagnosticValue(value: unknown, options: RedactionOptions = {}): RedactionResult<unknown> {
  const stats = createRedactionStats();
  const state: RedactionState = { nodes: 0, active: new WeakSet<object>() };
  return { value: redactValueInternal(value, options, stats, state, 0), stats };
}

/** Alias emphasizing that the same recursive core is used for every diagnostics field. */
export const redactDiagnostics = redactDiagnosticValue;

type SafetyErrorCode = 'invalid' | 'size';

class DiagnosticSafetyError extends Error {
  constructor(readonly code: SafetyErrorCode) {
    super(code);
    this.name = 'DiagnosticSafetyError';
  }
}

interface MeasureState {
  nodes: number;
  active: WeakSet<object>;
  limit: number;
}

function addMeasured(total: number, addition: number, limit: number): number {
  const next = total + addition;
  if (!Number.isSafeInteger(next) || next > limit) throw new DiagnosticSafetyError('size');
  return next;
}

function textByteLength(text: string, limit: number, jsonString: boolean): number {
  let bytes = jsonString ? 2 : 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    let addition: number;
    if (jsonString && (code === 0x22 || code === 0x5c)) addition = 2;
    else if (jsonString && code >= 0 && code <= 0x1f) {
      addition = code === 0x08 || code === 0x09 || code === 0x0a || code === 0x0c || code === 0x0d ? 2 : 6;
    } else if (code <= 0x7f) addition = 1;
    else if (code <= 0x7ff) addition = 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) throw new DiagnosticSafetyError('invalid');
      addition = 4;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) throw new DiagnosticSafetyError('invalid');
    else addition = 3;
    bytes = addMeasured(bytes, addition, limit);
  }
  return bytes;
}

function measureJson(value: unknown, state: MeasureState, depth: number): number {
  state.nodes += 1;
  if (state.nodes > MAX_NODES || depth > MAX_DEPTH) throw new DiagnosticSafetyError('size');
  if (value === null) return 4;
  if (typeof value === 'string') return textByteLength(value, state.limit, true);
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value).length : 4;
  if (typeof value === 'boolean') return value ? 4 : 5;
  if (typeof value !== 'object') throw new DiagnosticSafetyError('invalid');
  if (state.active.has(value)) throw new DiagnosticSafetyError('invalid');
  if (!Array.isArray(value) && !isPlainObject(value)) throw new DiagnosticSafetyError('invalid');

  state.active.add(value);
  try {
    let bytes = 2;
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        if (index > 0) bytes = addMeasured(bytes, 1, state.limit);
        const descriptor = Object.getOwnPropertyDescriptor(value, String(index));
        if (!descriptor) bytes = addMeasured(bytes, 4, state.limit);
        else {
          if (!('value' in descriptor)) throw new DiagnosticSafetyError('invalid');
          bytes = addMeasured(bytes, measureJson(descriptor.value, state, depth + 1), state.limit);
        }
      }
      return bytes;
    }

    const keys = Object.keys(value);
    let included = 0;
    for (const key of keys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (!descriptor) continue;
      if (!('value' in descriptor)) throw new DiagnosticSafetyError('invalid');
      if (included > 0) bytes = addMeasured(bytes, 1, state.limit);
      bytes = addMeasured(bytes, textByteLength(key, state.limit, true), state.limit);
      bytes = addMeasured(bytes, 1, state.limit);
      bytes = addMeasured(bytes, measureJson(descriptor.value, state, depth + 1), state.limit);
      included += 1;
    }
    return bytes;
  } catch (error) {
    if (error instanceof DiagnosticSafetyError) throw error;
    throw new DiagnosticSafetyError('invalid');
  } finally {
    state.active.delete(value);
  }
}

function measureJsonInput(value: unknown, limit: number): number {
  try {
    return measureJson(value, { nodes: 0, active: new WeakSet<object>(), limit }, 0);
  } catch (error) {
    if (error instanceof DiagnosticSafetyError) throw error;
    throw new DiagnosticSafetyError('invalid');
  }
}

interface PreparedEntry {
  bytes: Uint8Array;
  inputBytes: number;
  stats: RedactionStats;
}

function prepareJsonEntry(input: unknown, options: RedactionOptions, limit: number): PreparedEntry {
  let value = input;
  let inputBytes: number;
  if (typeof input === 'string') {
    inputBytes = textByteLength(input, limit, false);
    try {
      value = JSON.parse(input);
    } catch {
      throw new DiagnosticSafetyError('invalid');
    }
  }
  inputBytes = measureJsonInput(value, limit);
  const redacted = redactDiagnosticValue(value, options);
  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(redacted.value);
  } catch {
    throw new DiagnosticSafetyError('invalid');
  }
  if (serialized === undefined) throw new DiagnosticSafetyError('invalid');
  const bytes = strToU8(serialized);
  if (bytes.byteLength > limit) throw new DiagnosticSafetyError('size');
  return { bytes, inputBytes, stats: redacted.stats };
}

function prepareLogEntry(input: string | Uint8Array, options: RedactionOptions, limit: number): PreparedEntry {
  let text: string;
  let inputBytes: number;
  if (input instanceof Uint8Array) {
    inputBytes = input.byteLength;
    if (inputBytes > limit) throw new DiagnosticSafetyError('size');
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(input);
    } catch {
      throw new DiagnosticSafetyError('invalid');
    }
  } else if (typeof input === 'string') {
    inputBytes = textByteLength(input, limit, false);
    text = input;
  } else {
    throw new DiagnosticSafetyError('invalid');
  }

  const redacted = redactDiagnosticText(text, options);
  const bytes = strToU8(redacted.value);
  if (bytes.byteLength > limit) throw new DiagnosticSafetyError('size');
  return { bytes, inputBytes, stats: redacted.stats };
}

function boundedLimit(requested: number | undefined, hardLimit: number): number {
  if (requested === undefined) return hardLimit;
  if (!Number.isSafeInteger(requested) || requested <= 0) return hardLimit;
  return Math.min(requested, hardLimit);
}

function safeLogName(name: string): boolean {
  return SAFE_LOG_NAME_RE.test(name) && !name.endsWith('.') && !WINDOWS_RESERVED_NAME_RE.test(name);
}

function warningFor(label: string, code: SafetyErrorCode): string {
  return `${label} skipped: ${code === 'size' ? 'size limit exceeded.' : 'invalid or unsupported input.'}`;
}

function archive(entries: Record<string, Uint8Array>): Uint8Array {
  return zipSync(entries, { level: 6, mtime: FIXED_ZIP_MTIME });
}

/**
 * Build a deterministic diagnostics ZIP in memory. It performs no I/O and never writes secrets to warnings.
 * Unsafe, malformed, non-JSON, non-UTF-8, or oversized items are omitted independently with a generic warning.
 */
export function createDiagnosticsZip(
  input: DiagnosticsZipInput,
  options: DiagnosticsZipOptions = {},
): DiagnosticsZipResult {
  const maxInputBytes = boundedLimit(options.maxInputBytes, DIAGNOSTIC_ZIP_LIMITS.maxInputBytes);
  const maxEntryBytes = boundedLimit(options.maxEntryBytes, DIAGNOSTIC_ZIP_LIMITS.maxEntryBytes);
  const maxLogFiles = boundedLimit(options.maxLogFiles, DIAGNOSTIC_ZIP_LIMITS.maxLogFiles);
  const files: Record<string, Uint8Array> = Object.create(null);
  const entries: string[] = [];
  const warnings: string[] = [];
  const stats = createRedactionStats();
  let usedInput = 0;
  let usedOutput = 0;

  const accept = (archiveName: string, label: string, prepare: () => PreparedEntry): void => {
    let prepared: PreparedEntry;
    try {
      prepared = prepare();
    } catch (error) {
      const code = error instanceof DiagnosticSafetyError ? error.code : 'invalid';
      warnings.push(warningFor(label, code));
      return;
    }
    if (prepared.inputBytes > maxInputBytes - usedInput || prepared.bytes.byteLength > maxInputBytes - usedOutput) {
      warnings.push(warningFor(label, 'size'));
      return;
    }
    files[archiveName] = prepared.bytes;
    entries.push(archiveName);
    usedInput += prepared.inputBytes;
    usedOutput += prepared.bytes.byteLength;
    mergeStats(stats, prepared.stats);
  };

  if (!input || typeof input !== 'object') {
    warnings.push(warningFor('manifest', 'invalid'), warningFor('report', 'invalid'));
  } else {
    accept('manifest.json', 'manifest', () => prepareJsonEntry(input.manifest, options, maxEntryBytes));
    accept('report.json', 'report', () => prepareJsonEntry(input.report, options, maxEntryBytes));
  }

  const usedNames = new Set<string>();
  const acceptLog = (name: string, content: string | Uint8Array, label: string): void => {
    if (!safeLogName(name)) {
      warnings.push(`${label} skipped: invalid archive name.`);
      return;
    }
    if (usedNames.has(name)) {
      warnings.push(`${label} skipped: duplicate archive name.`);
      return;
    }
    const before = warnings.length;
    accept(`logs/${name}`, label, () => prepareLogEntry(content, options, maxEntryBytes));
    if (warnings.length === before) usedNames.add(name);
  };

  const logs = input && typeof input === 'object' ? input.logs : undefined;
  if (typeof logs === 'string' || logs instanceof Uint8Array) {
    acceptLog('app.log', logs, 'logs entry 1');
  } else if (Array.isArray(logs)) {
    if (logs.length > maxLogFiles) warnings.push('logs skipped: entry count limit exceeded.');
    const count = Math.min(logs.length, maxLogFiles);
    for (let index = 0; index < count; index += 1) {
      const label = `logs entry ${index + 1}`;
      try {
        const item: unknown = logs[index];
        if (!isPlainObject(item)) throw new DiagnosticSafetyError('invalid');
        const name = Object.getOwnPropertyDescriptor(item, 'name');
        const content = Object.getOwnPropertyDescriptor(item, 'content');
        if (!name || !content || !('value' in name) || !('value' in content) || typeof name.value !== 'string') {
          throw new DiagnosticSafetyError('invalid');
        }
        acceptLog(name.value, content.value as string | Uint8Array, label);
      } catch {
        warnings.push(warningFor(label, 'invalid'));
      }
    }
  } else if (logs !== undefined && logs !== null) {
    try {
      if (!isPlainObject(logs)) throw new DiagnosticSafetyError('invalid');
      const names = Object.keys(logs).sort();
      if (names.length > maxLogFiles) warnings.push('logs skipped: entry count limit exceeded.');
      for (let index = 0; index < Math.min(names.length, maxLogFiles); index += 1) {
        const label = `logs entry ${index + 1}`;
        const descriptor = Object.getOwnPropertyDescriptor(logs, names[index]);
        if (!descriptor || !('value' in descriptor)) warnings.push(warningFor(label, 'invalid'));
        else acceptLog(names[index], descriptor.value, label);
      }
    } catch {
      warnings.push(warningFor('logs', 'invalid'));
    }
  } else if (logs === null) {
    warnings.push(warningFor('logs', 'invalid'));
  }

  const buildResult = (
    archiveFiles: Record<string, Uint8Array>,
    archiveEntries: string[],
    archiveStats: RedactionStats,
    archiveWarnings: string[],
  ): DiagnosticsZipResult => {
    const finalEntries = [...archiveEntries, 'redaction-report.json'];
    const redactionReport: DiagnosticRedactionReport = {
      version: 1,
      marker: REDACTED,
      entries: finalEntries,
      stats: archiveStats,
      warnings: [...archiveWarnings],
    };
    archiveFiles['redaction-report.json'] = strToU8(JSON.stringify(redactionReport));
    return {
      bytes: archive(archiveFiles),
      entries: finalEntries,
      stats: archiveStats,
      warnings: [...archiveWarnings],
      redactionReport,
    };
  };

  const result = buildResult(files, entries, stats, warnings);
  if (result.bytes.byteLength <= maxInputBytes + 1024 * 1024) return result;

  // Defensive output cap; normally guaranteed by the input/output accounting above.
  const fallbackWarnings = [...warnings, 'archive skipped: size limit exceeded.'];
  return buildResult(Object.create(null) as Record<string, Uint8Array>, [], createRedactionStats(), fallbackWarnings);
}
