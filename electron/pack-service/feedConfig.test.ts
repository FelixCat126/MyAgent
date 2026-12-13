// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({
  app: { getPath: () => '/tmp' },
}));

import { validatePackFeedUrl } from './feedConfig';

describe('pack feed URL validation', () => {
  it('accepts empty string to clear feed and normalizes valid HTTPS URLs', () => {
    expect(validatePackFeedUrl('')).toBe('');
    expect(validatePackFeedUrl('  https://packs.example.com/v2/  ')).toBe('https://packs.example.com/v2');
  });

  it('rejects non-HTTPS URLs and embedded credentials', () => {
    expect(() => validatePackFeedUrl('http://packs.example.com')).toThrow('HTTPS');
    expect(() => validatePackFeedUrl('https://user:pass@packs.example.com')).toThrow('凭证');
    expect(() => validatePackFeedUrl('not-a-url')).toThrow('有效的 HTTPS');
  });
});
