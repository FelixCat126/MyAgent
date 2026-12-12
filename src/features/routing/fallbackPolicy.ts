type UnknownRecord = Record<string, unknown>;

const FALLBACK_NETWORK_CODES = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED']);
const FALLBACK_HTTP_STATUSES = new Set([429, 502, 503, 504]);
const CANCEL_CODES = new Set(['ABORT_ERR', 'ERR_ABORTED', 'ERR_CANCELED', 'ERR_CANCELLED', 'ECANCELED', 'ECANCELLED']);
const TIMEOUT_OR_RESET_CODES = new Set([
  'ECONNABORTED',
  'ECONNRESET',
  'ETIMEDOUT',
  'ESOCKETTIMEDOUT',
  'ERR_TIMEOUT',
  'ERR_CONNECTION_RESET',
  'EPIPE',
]);
const EMPTY_RESPONSE_CODES = new Set(['EMPTY_RESPONSE', 'EMPTY_CONTENT', 'EMPTY_COMPLETION']);
const TRUNCATED_RESPONSE_CODES = new Set(['TRUNCATED', 'TRUNCATED_RESPONSE', 'MAX_TOKENS', 'LENGTH']);
const PARSE_FAILURE_CODES = new Set(['ERR_PARSE', 'PARSE_ERROR', 'JSON_PARSE_ERROR', 'INVALID_JSON', 'ERR_INVALID_JSON']);

export type FallbackReason =
  | 'network-unreachable'
  | 'rate-limited'
  | 'upstream-unavailable'
  | 'no-remaining-candidates'
  | 'content-already-emitted'
  | 'reasoning-already-emitted'
  | 'tool-output-already-emitted'
  | 'tool-already-executed'
  | 'tool-execution-unknown'
  | 'cancelled'
  | 'empty-response'
  | 'truncated-response'
  | 'parse-failed'
  | 'context-limit'
  | 'content-policy'
  | 'upload-outcome-unknown'
  | 'timeout-or-reset'
  | 'http-status-not-allowed'
  | 'error-not-allowed';

export interface FallbackDecision {
  allowed: boolean;
  reason: FallbackReason;
  code?: string;
  httpStatus?: number;
}

export interface FallbackPolicyInput {
  error: unknown;
  /** Must be explicitly true; configured fallback IDs alone are not inspected here. */
  hasRemainingCandidates: boolean;
  content?: string;
  reasoning?: string;
  /** Actual tool output, if available. Empty strings and empty arrays mean no output. */
  toolOutput?: unknown;
  hasToolOutput?: boolean;
  /** Required so an unknown tool-execution state cannot silently fall back. */
  toolExecuted: boolean;
  /** Only changes the reason for timeout/reset; those errors are never fallbackable. */
  requestUploaded?: boolean;
  cancelled?: boolean;
  emptyResponse?: boolean;
  truncated?: boolean;
  parseFailed?: boolean;
}

export interface SameModelRetryInput extends Omit<FallbackPolicyInput, 'hasRemainingCandidates'> {
  alreadyRetried?: boolean;
}

interface ErrorDetails {
  codes: string[];
  texts: string[];
  httpStatuses: number[];
  hasHttpStatus: boolean;
  hasInvalidHttpStatus: boolean;
}

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readHttpStatus(record: UnknownRecord, key: 'status' | 'statusCode', details: ErrorDetails): void {
  if (!(key in record)) return;
  const value = record[key];
  details.hasHttpStatus = true;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599) {
    details.httpStatuses.push(value);
  } else {
    details.hasInvalidHttpStatus = true;
  }
}

function collectErrorDetails(
  value: unknown,
  details: ErrorDetails,
  seen: Set<object>,
  depth: number,
  trustHttpStatus = true
): void {
  if (typeof value === 'string') {
    details.texts.push(value);
    return;
  }
  if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return;
  if (seen.has(value) || depth > 6) return;
  seen.add(value);

  if (Array.isArray(value)) {
    for (const item of value.slice(0, 20)) {
      collectErrorDetails(item, details, seen, depth + 1, false);
    }
    return;
  }
  if (!isRecord(value)) return;

  const code = value.code;
  if (typeof code === 'string') details.codes.push(code);
  for (const key of ['message', 'name', 'type', 'code', 'finishReason', 'finish_reason', 'stopReason', 'stop_reason', 'blockReason', 'block_reason']) {
    const text = value[key];
    if (typeof text === 'string') details.texts.push(text);
  }

  if (trustHttpStatus) {
    readHttpStatus(value, 'status', details);
    readHttpStatus(value, 'statusCode', details);
  }

  for (const key of ['cause', 'error', 'response', 'data', 'promptFeedback', 'prompt_feedback', 'candidates', 'delta']) {
    if (!(key in value)) continue;
    const nestedTrust = key === 'cause' || key === 'response' || (key === 'error' && trustHttpStatus);
    collectErrorDetails(value[key], details, seen, depth + 1, nestedTrust);
  }
}

function getErrorDetails(error: unknown): ErrorDetails {
  const details: ErrorDetails = {
    codes: [],
    texts: [],
    httpStatuses: [],
    hasHttpStatus: false,
    hasInvalidHttpStatus: false,
  };
  collectErrorDetails(error, details, new Set<object>(), 0);
  return details;
}

function hasCode(details: ErrorDetails, codes: ReadonlySet<string>): boolean {
  return details.codes.some((code) => codes.has(code.trim().toUpperCase()));
}

function decision(allowed: boolean, reason: FallbackReason, details?: ErrorDetails): FallbackDecision {
  const code = details?.codes[0]?.trim();
  const httpStatus = details?.httpStatuses[0];
  return {
    allowed,
    reason,
    ...(code ? { code } : {}),
    ...(httpStatus !== undefined ? { httpStatus } : {}),
  };
}

function hasText(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  return value !== undefined && value !== null;
}

function hasToolOutput(value: unknown): boolean {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return true;
}

function isCancellation(input: SameModelRetryInput, details: ErrorDetails, text: string): boolean {
  return input.cancelled === true ||
    hasCode(details, CANCEL_CODES) ||
    /\baborterror\b|\bcancelled?error\b|\bcancelederror\b|\baborted\b|\bcancelled\b|\bcanceled\b|用户取消/u.test(text);
}

function isContextLimit(details: ErrorDetails, text: string): boolean {
  return details.codes.some((code) => code.trim().toUpperCase() === 'CONTEXT_LENGTH_EXCEEDED') ||
    /context[_\s-]*(?:length|window)|maximum[\s_-]*context|prompt[\s_-]*(?:is[\s_-]*)?too[\s_-]*long|too[\s_-]*many[\s_-]*(?:input[\s_-]*)?tokens|token[\s_-]*count[\s_-]*exceeds|reduce[\s_-]*the[\s_-]*length/u.test(text);
}

function isContentPolicy(text: string): boolean {
  return /content[_\s-]*(?:policy|filter|moderation)|policy[_\s-]*violat|prohibited[_\s-]*content|blocked[\s_-]*(?:by[\s_-]*)?(?:content[\s_-]*)?(?:policy|safety)|\bsafety\b|内容.{0,12}(?:违规|策略|过滤|审核)/u.test(text);
}

function isEmptyResponse(input: SameModelRetryInput, details: ErrorDetails, text: string): boolean {
  return input.emptyResponse === true ||
    hasCode(details, EMPTY_RESPONSE_CODES) ||
    /\b(?:empty|no)[\s_-]*(?:response|content|completion|output)(?:[\s_-]*returned)?\b/u.test(text);
}

function isTruncatedResponse(input: SameModelRetryInput, details: ErrorDetails, text: string): boolean {
  return input.truncated === true ||
    hasCode(details, TRUNCATED_RESPONSE_CODES) ||
    /\btruncated\b|\bmax[\s_-]*tokens\b|\bfinish[\s_-]*reason\s*[:=]?\s*length\b/u.test(text);
}

function isParseFailure(input: SameModelRetryInput, details: ErrorDetails, text: string): boolean {
  return input.parseFailed === true ||
    hasCode(details, PARSE_FAILURE_CODES) ||
    /\bsyntaxerror\b|(?:parse|parsing)[\s_-]*(?:error|failed|failure)|invalid[\s_-]*json|unexpected[\s_-]*end[\s_-]*of[\s_-]*json|unexpected[\s_-]*token.{0,80}json|unterminated[\s_-]*string/u.test(text);
}

/**
 * 普通对话冷启动恢复：同一候选只允许一次无输出重试，不改变跨模型降级策略。
 * 超时后的上游结果仍可能到达；调用方必须限定在普通文本对话且没有工具副作用。
 */
export function canRetrySameModelOnce(input: SameModelRetryInput): boolean {
  if (input.alreadyRetried === true) return false;
  const details = getErrorDetails(input.error);
  const text = details.texts.join('\n').toLowerCase();
  if (isCancellation(input, details, text)) return false;
  if (isContextLimit(details, text) || isContentPolicy(text)) return false;
  if (isTruncatedResponse(input, details, text) || isParseFailure(input, details, text)) return false;
  if (hasText(input.content) || hasText(input.reasoning)) return false;
  if (input.hasToolOutput === true || hasToolOutput(input.toolOutput) || input.toolExecuted !== false) return false;
  if (isEmptyResponse(input, details, text)) return true;
  if (details.hasHttpStatus) return false;
  return hasCode(details, TIMEOUT_OR_RESET_CODES);
}

/**
 * Decide whether a model attempt may fail over without hiding a terminal error,
 * duplicating tool side effects, or discarding output already shown to a user.
 * HTTP status is accepted only from structured status fields, never prose.
 */
export function evaluateFallbackPolicy(input: FallbackPolicyInput): FallbackDecision {
  const details = getErrorDetails(input.error);
  const text = details.texts.join('\n').toLowerCase();

  if (isCancellation(input, details, text)) return decision(false, 'cancelled', details);
  if (isContextLimit(details, text)) return decision(false, 'context-limit', details);
  if (isContentPolicy(text)) return decision(false, 'content-policy', details);
  if (isEmptyResponse(input, details, text)) return decision(false, 'empty-response', details);
  if (isTruncatedResponse(input, details, text)) return decision(false, 'truncated-response', details);
  if (isParseFailure(input, details, text)) return decision(false, 'parse-failed', details);

  if (hasText(input.content)) return decision(false, 'content-already-emitted');
  if (hasText(input.reasoning)) return decision(false, 'reasoning-already-emitted');
  if (input.hasToolOutput === true || hasToolOutput(input.toolOutput)) {
    return decision(false, 'tool-output-already-emitted');
  }
  if (input.toolExecuted === true) return decision(false, 'tool-already-executed');
  if (input.toolExecuted !== false) return decision(false, 'tool-execution-unknown');
  if (input.hasRemainingCandidates !== true) return decision(false, 'no-remaining-candidates');

  if (hasCode(details, TIMEOUT_OR_RESET_CODES) || /\b(?:timed?[\s_-]*out|timeout|econnreset|connection[\s_-]*reset)\b/u.test(text)) {
    return decision(false, input.requestUploaded === true ? 'upload-outcome-unknown' : 'timeout-or-reset', details);
  }

  if (details.hasHttpStatus) {
    if (
      details.hasInvalidHttpStatus ||
      details.httpStatuses.length === 0 ||
      details.httpStatuses.some((status) => !FALLBACK_HTTP_STATUSES.has(status))
    ) {
      return decision(false, 'http-status-not-allowed', details);
    }

    const status = details.httpStatuses[0];
    if (status === 429) return decision(true, 'rate-limited', details);
    return decision(true, 'upstream-unavailable', details);
  }

  if (hasCode(details, FALLBACK_NETWORK_CODES)) return decision(true, 'network-unreachable', details);
  return decision(false, 'error-not-allowed', details);
}
