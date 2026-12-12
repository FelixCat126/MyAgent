// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { sanitizeExportFilename } from './safeFilename';

describe('sanitizeExportFilename', () => {
  it('strips path traversal, illegal chars, reserved Windows names, and bounds length', () => {
    expect(sanitizeExportFilename('../../etc/passwd')).toBe('passwd');
    expect(sanitizeExportFilename('专利:权利要求*草稿?.md')).toBe('专利_权利要求_草稿_.md');
    expect(sanitizeExportFilename('CON.txt')).toBe('myagent-export_CON.txt');
    const longName = `${'a'.repeat(150)}.docx`;
    const safe = sanitizeExportFilename(longName);
    expect(safe.length).toBeLessThanOrEqual(120);
    expect(safe.endsWith('.docx')).toBe(true);
  });
});
