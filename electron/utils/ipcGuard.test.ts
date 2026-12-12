// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { assertBoundedTextPayload } from './ipcGuard';

describe('assertBoundedTextPayload', () => {
  it('accepts valid bounded strings and rejects oversized or non-string payloads', () => {
    expect(assertBoundedTextPayload('hello', 1024, 'test')).toBe('hello');
    expect(() => assertBoundedTextPayload(123, 1024, 'test')).toThrow('字符串');
    expect(() => assertBoundedTextPayload('a'.repeat(200), 100, 'test')).toThrow('超出上限');
  });
});
