// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { reportToDocxBuffer } from './docx';
import { createReportBlock, createReportDraft } from './model';
import type { ReportEvidenceCitation } from './types';

function draftWithNativeDiff() {
  const draft = createReportDraft('contract-diff', { id: 'docx-draft', now: 1 });
  draft.title = '原生 Word 交付验证';
  draft.style = { bodyFont: 'Report Body Custom', headingFont: 'Report Heading Custom', header: '机密页眉 · 案件 A', footer: '复核页脚 · 第 1 版' };
  const citation: ReportEvidenceCitation = {
    id: 'citation-docx', claimId: 'claim-docx', claimText: '付款条件已经变更',
    sources: [{
      sourceId: 'source-docx', ref: 'E7', title: '合同扫描件', relation: 'support', capturedAt: 1,
      anchor: { path: '/tmp/evidence/contract.txt', line: 12, endLine: 14, excerpt: '原合同付款条文' },
    }],
  };
  const summary = { ...createReportBlock('summary', 1, 'summary-docx'), title: '复核摘要', text: '普通摘要段落', citations: [citation] };
  const diff = {
    ...createReportBlock('diff', 1, 'diff-docx'), title: '付款条款', before: '付款100元。', after: '付款120元。',
    author: 'Reviewer A', changedAt: '2026-10-27T08:30:00.000Z',
  };
  const table = { ...createReportBlock('table', 1, 'table-docx'), columns: ['条款', '旧值', '新值'], rows: [['付款', '100', '120']] };
  draft.blocks = [summary, diff, table];
  return draft;
}

describe('reportStudio real DOCX OOXML', () => {
  it('writes native tracked changes with unique ids, author/date, template fonts, headers/footers and sources', async () => {
    const bytes = await reportToDocxBuffer(draftWithNativeDiff());
    expect(bytes.byteLength).toBeGreaterThan(1_000);
    expect([...bytes.slice(0, 2)]).toEqual([0x50, 0x4b]);
    const entries = unzipSync(bytes);
    const decode = (name: string) => new TextDecoder().decode(entries[name]);
    expect(entries['[Content_Types].xml']).toBeDefined();
    const xml = decode('word/document.xml');
    const deletion = xml.match(/<w:del\b[^>]*>/)?.[0];
    const insertion = xml.match(/<w:ins\b[^>]*>/)?.[0];
    expect(deletion).toBeDefined();
    expect(insertion).toBeDefined();
    for (const revision of [deletion!, insertion!]) {
      expect(revision).toMatch(/w:id="\d+"/);
      expect(revision).toContain('w:author="Reviewer A"');
      expect(revision).toContain('w:date="2026-10-27T08:30:00.000Z"');
    }
    const deletionId = deletion!.match(/w:id="(\d+)"/)?.[1];
    const insertionId = insertion!.match(/w:id="(\d+)"/)?.[1];
    expect(deletionId).not.toBe(insertionId);
    expect(xml).toContain('<w:delText xml:space="preserve">付款100元。</w:delText>');
    expect(xml).toContain('付款120元。');
    expect(xml).toContain('普通摘要段落');
    expect(xml).toContain('claim-docx');
    expect(xml).toContain('付款条件已经变更');
    expect(xml).toContain('合同扫描件');
    expect(xml).toContain('/tmp/evidence/contract.txt#line 12–14');
    expect(xml).toContain('原合同付款条文');
    expect(xml).toContain('w:headerReference');
    expect(xml).toContain('w:footerReference');
    expect(xml).not.toContain('w:strike');

    const styles = decode('word/styles.xml');
    expect(styles).toContain('Report Body Custom');
    expect(styles).toContain('Report Heading Custom');
    const headerName = Object.keys(entries).find((name) => /^word\/header\d+\.xml$/.test(name));
    const footerName = Object.keys(entries).find((name) => /^word\/footer\d+\.xml$/.test(name));
    expect(headerName).toBeDefined();
    expect(footerName).toBeDefined();
    expect(decode(headerName!)).toContain('机密页眉 · 案件 A');
    expect(decode(headerName!)).toContain('Report Heading Custom');
    expect(decode(footerName!)).toContain('复核页脚 · 第 1 版');
    expect(decode(footerName!)).toContain('Report Body Custom');
    expect(decode('word/settings.xml')).toContain('w:trackRevisions');
  });

  it('allocates different revision ids for multiple diff blocks and preserves block order', async () => {
    const draft = createReportDraft('contract-diff', { id: 'multiple-diff', now: 1 });
    const first = { ...createReportBlock('diff', 1, 'first'), title: '第一处', before: '甲旧', after: '甲新', author: '甲', changedAt: '2026-01-01T00:00:00.000Z' };
    const second = { ...createReportBlock('diff', 1, 'second'), title: '第二处', before: '乙旧', after: '乙新', author: '乙', changedAt: '2026-01-02T00:00:00.000Z' };
    draft.blocks = [second, first];
    const entries = unzipSync(await reportToDocxBuffer(draft));
    const xml = new TextDecoder().decode(entries['word/document.xml']);
    const revisions = [...xml.matchAll(/<w:(?:ins|del)\b[^>]*w:id="(\d+)"[^>]*>/g)].map((match) => match[1]);
    expect(revisions).toHaveLength(4);
    expect(new Set(revisions).size).toBe(4);
    expect(xml.indexOf('第二处')).toBeLessThan(xml.indexOf('第一处'));
    expect(xml).toContain('w:author="甲"');
    expect(xml).toContain('w:author="乙"');
  });
});
