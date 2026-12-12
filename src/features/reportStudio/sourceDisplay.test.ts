import { describe, expect, it } from 'vitest';
import { formatReportSourceAnchor } from './sourceDisplay';

describe('compact report source display', () => {
  it('keeps web URL and line without dumping all artifact paths', () => {
    expect(formatReportSourceAnchor({ url: 'https://example.test/a', line: 3, domPath: '/tmp/a.html', screenshotPath: '/tmp/a.png', textPath: '/tmp/a.txt' })).toBe('https://example.test/a#line 3');
  });
  it('preserves local document page, sheet and cell locations', () => {
    expect(formatReportSourceAnchor({ path: '/tmp/a.docx', line: 4, page: 2, sheet: '金额', cell: 'B4' })).toBe('/tmp/a.docx#line 4 · 第2页 · 金额!B4');
  });
});
