import { describe, expect, it } from 'vitest';
import { canRetrySameModelOnce, evaluateFallbackPolicy, type FallbackPolicyInput, type SameModelRetryInput } from './fallbackPolicy';

function makeInput(overrides: Partial<FallbackPolicyInput> = {}): FallbackPolicyInput {
  return {
    error: { code: 'ENOTFOUND' },
    hasRemainingCandidates: true,
    toolExecuted: false,
    ...overrides,
  };
}

function makeRetryInput(overrides: Partial<SameModelRetryInput> = {}): SameModelRetryInput {
  return {
    error: { code: 'ETIMEDOUT' },
    toolExecuted: false,
    ...overrides,
  };
}

describe('canRetrySameModelOnce', () => {
  it.each(['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'EPIPE'])('allows one ordinary-chat retry for %s without output', (code) => {
    expect(canRetrySameModelOnce(makeRetryInput({ error: { code }, requestUploaded: true }))).toBe(true);
  });

  it('allows an empty response but never a second same-model retry', () => {
    expect(canRetrySameModelOnce(makeRetryInput({ error: { code: 'EMPTY_RESPONSE' }, emptyResponse: true }))).toBe(true);
    expect(canRetrySameModelOnce(makeRetryInput({ alreadyRetried: true }))).toBe(false);
  });

  it.each([
    [{ content: 'answer' }],
    [{ reasoning: 'thinking' }],
    [{ toolOutput: 'result' }],
    [{ toolExecuted: true }],
    [{ error: { code: 'ERR_CANCELED' } }],
    [{ cancelled: true }],
    [{ truncated: true }],
    [{ parseFailed: true }],
    [{ error: { code: 'ETIMEDOUT', response: { status: 503 } } }],
  ] as const)('blocks unsafe or terminal retry conditions: %j', (override) => {
    expect(canRetrySameModelOnce(makeRetryInput(override))).toBe(false);
  });
});

describe('evaluateFallbackPolicy allowed failures', () => {
  it.each(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED'])('allows %s only with an explicit candidate and clean output state', (code) => {
    expect(evaluateFallbackPolicy(makeInput({ error: { code } }))).toEqual({
      allowed: true,
      reason: 'network-unreachable',
      code,
    });
  });

  it('allows a structured network code nested in an error cause', () => {
    expect(evaluateFallbackPolicy(makeInput({ error: new Error('request failed', { cause: { code: 'EAI_AGAIN' } }) }))).toMatchObject({
      allowed: true,
      reason: 'network-unreachable',
      code: 'EAI_AGAIN',
    });
  });

  it.each([502, 503, 504])('allows explicit HTTP %i upstream failures', (status) => {
    expect(evaluateFallbackPolicy(makeInput({ error: { response: { status } } }))).toEqual({
      allowed: true,
      reason: 'upstream-unavailable',
      httpStatus: status,
    });
  });

  it('allows explicit HTTP 429, including after request upload', () => {
    expect(evaluateFallbackPolicy(makeInput({ error: { status: 429 }, requestUploaded: true }))).toEqual({
      allowed: true,
      reason: 'rate-limited',
      httpStatus: 429,
    });
  });

  it('treats whitespace and an empty tool-output array as no emitted output', () => {
    expect(evaluateFallbackPolicy(makeInput({ content: ' \n', reasoning: '\t', toolOutput: [] }))).toMatchObject({ allowed: true });
  });
});

describe('evaluateFallbackPolicy safety gates', () => {
  it('requires explicit remaining candidates', () => {
    expect(evaluateFallbackPolicy(makeInput({ hasRemainingCandidates: false }))).toEqual({
      allowed: false,
      reason: 'no-remaining-candidates',
    });
    expect(evaluateFallbackPolicy(makeInput({ hasRemainingCandidates: undefined } as unknown as FallbackPolicyInput))).toEqual({
      allowed: false,
      reason: 'no-remaining-candidates',
    });
  });

  it.each([
    [{ content: 'answer' }, 'content-already-emitted'],
    [{ reasoning: 'thinking' }, 'reasoning-already-emitted'],
    [{ toolOutput: 'result' }, 'tool-output-already-emitted'],
    [{ toolOutput: { result: 0 } }, 'tool-output-already-emitted'],
    [{ toolOutput: 0 }, 'tool-output-already-emitted'],
    [{ hasToolOutput: true }, 'tool-output-already-emitted'],
    [{ toolExecuted: true }, 'tool-already-executed'],
  ] as const)('blocks fallback after output or tool side effects: %s', (override, reason) => {
    expect(evaluateFallbackPolicy(makeInput(override))).toEqual({ allowed: false, reason });
  });

  it('does not silently treat an unknown tool-execution state as safe', () => {
    const input = makeInput();
    const withoutToolState = { ...input, toolExecuted: undefined } as unknown as FallbackPolicyInput;
    expect(evaluateFallbackPolicy(withoutToolState)).toEqual({
      allowed: false,
      reason: 'tool-execution-unknown',
    });
  });

  it.each([400, 401, 403, 404, 422, 500])('rejects non-fallbackable HTTP status %i', (status) => {
    expect(evaluateFallbackPolicy(makeInput({ error: { response: { status } } }))).toEqual({
      allowed: false,
      reason: 'http-status-not-allowed',
      httpStatus: status,
    });
  });

  it('does not infer an allowed code or HTTP status from message prose', () => {
    expect(evaluateFallbackPolicy(makeInput({ error: new Error('ENOTFOUND api.example.com') }))).toMatchObject({
      allowed: false,
      reason: 'error-not-allowed',
    });
    expect(evaluateFallbackPolicy(makeInput({ error: new Error('HTTP 503 from upstream') }))).toMatchObject({
      allowed: false,
      reason: 'error-not-allowed',
    });
    expect(evaluateFallbackPolicy(makeInput({ error: { code: 'ENOTFOUND', response: { status: 400 } } }))).toMatchObject({
      allowed: false,
      reason: 'http-status-not-allowed',
      httpStatus: 400,
    });
  });
});

describe('evaluateFallbackPolicy terminal and ambiguous outcomes', () => {
  it.each([
    [{ code: 'context_length_exceeded' }],
    [{ response: { status: 400, data: { error: { message: 'prompt is too long' } } } }],
    [{ message: 'maximum context window exceeded' }],
  ])('rejects context-limit errors', (error) => {
    expect(evaluateFallbackPolicy(makeInput({ error }))).toMatchObject({ allowed: false, reason: 'context-limit' });
  });

  it.each([
    [{ code: 'content_filter' }],
    [new Error('Blocked by content policy')],
    [{ response: { data: { candidates: [{ finishReason: 'SAFETY' }] } } }],
  ])('rejects content-policy errors', (error) => {
    expect(evaluateFallbackPolicy(makeInput({ error }))).toMatchObject({ allowed: false, reason: 'content-policy' });
  });

  it.each([
    [{ name: 'AbortError' }],
    [{ code: 'ERR_CANCELED' }],
    [{ message: 'request cancelled by user' }],
  ])('rejects cancellation errors', (error) => {
    expect(evaluateFallbackPolicy(makeInput({ error }))).toMatchObject({ allowed: false, reason: 'cancelled' });
  });

  it('honors an explicit cancellation state even for an otherwise allowed network error', () => {
    expect(evaluateFallbackPolicy(makeInput({ cancelled: true }))).toMatchObject({ allowed: false, reason: 'cancelled' });
  });

  it.each(['ECONNABORTED', 'ETIMEDOUT', 'ECONNRESET', 'EPIPE'])('rejects %s after upload because execution is unknown', (code) => {
    expect(evaluateFallbackPolicy(makeInput({ error: { code }, requestUploaded: true }))).toEqual({
      allowed: false,
      reason: 'upload-outcome-unknown',
      code,
    });
  });

  it('also rejects timeout/reset before upload', () => {
    expect(evaluateFallbackPolicy(makeInput({ error: { code: 'ETIMEDOUT' }, requestUploaded: false }))).toEqual({
      allowed: false,
      reason: 'timeout-or-reset',
      code: 'ETIMEDOUT',
    });
  });

  it.each([
    [{ emptyResponse: true, error: { code: 'ENOTFOUND' } }, 'empty-response'],
    [{ error: { code: 'EMPTY_RESPONSE' } }, 'empty-response'],
    [{ truncated: true, error: { response: { status: 503 } } }, 'truncated-response'],
    [{ error: { code: 'MAX_TOKENS' } }, 'truncated-response'],
    [{ parseFailed: true, error: { response: { status: 503 } } }, 'parse-failed'],
    [{ error: new SyntaxError('Unexpected end of JSON input') }, 'parse-failed'],
  ] as const)('rejects empty, truncated, and parse-failed outcomes', (override, reason) => {
    expect(evaluateFallbackPolicy(makeInput(override))).toMatchObject({ allowed: false, reason });
  });

  it('returns a structured rejection for unknown errors', () => {
    expect(evaluateFallbackPolicy(makeInput({ error: undefined }))).toEqual({
      allowed: false,
      reason: 'error-not-allowed',
    });
  });
});
