// @vitest-environment node
import { describe, expect, it } from 'vitest';
import path from 'node:path';
import { unzipSync } from 'fflate';
import { legalIntakeDemoDocuments } from '../legalIntake/fixtures';
import { synthesizeMatter } from '../legalIntake/matterSynthesis';
import { fillElementPleading } from './fillPleading';
import { elementPleadingDocxBuffer, pleadingTemplateData } from './docxTemplateFiller';

function pleadingFixture() {
  const matter = synthesizeMatter(legalIntakeDemoDocuments(), '设备采购质量争议');
  matter.authorities = matter.authorities.map((authority) => ({ ...authority, status: 'official-verified' as const }));
  return fillElementPleading(matter);
}

describe('element pleading and official DOCX filling', () => {
  it('fills sourced fields while preserving missing court and discretionary decisions', () => {
    const pleading = pleadingFixture();
    expect(pleading.templateKind).toBe('official');
    expect(pleading.claimedAmount).toBe('5000.00');
    const fields = Object.fromEntries(pleading.fields.map((field) => [field.id, field]));
    expect(fields['claimant-name'].value).toBe('远山制造有限公司');
    expect(fields['respondent-name'].value).toBe('华辰设备有限公司');
    expect(fields['loss-claim'].value).toContain('5000.00');
    expect(fields['court'].status).toBe('missing');
    expect(fields['performance-remedy'].status).toBe('missing');
    expect(fields['performance-delivered'].status).toBe('missing');
    expect(fields['evidence-list'].value).not.toContain('/fixtures');
    expect(fields['mediation-preference'].status).toBe('missing');
    expect(pleading.issues.some((issue) => issue.code === 'amount-mismatch')).toBe(false);
    expect(pleadingTemplateData(pleading).claimantName).toBe('远山制造有限公司');
  });

  it('renders only the official complaint with all placeholders resolved', async () => {
    const pleading = pleadingFixture();
    const bytes = await elementPleadingDocxBuffer(pleading, path.join(process.cwd(), 'resources', 'legal-forms', 'sale-contract', 'complaint-template.docx'));
    const entries = unzipSync(bytes);
    const xml = new TextDecoder().decode(entries['word/document.xml']);
    expect(xml).toContain('民事起诉状');
    expect(xml).toContain('远山制造有限公司');
    expect(xml).toContain('华辰设备有限公司');
    expect(xml).toContain('5000.00');
    expect(xml).not.toContain('民事答辩状');
    expect(xml).not.toContain('实例');
    expect(xml).not.toContain('[[');
    expect(entries['word/styles.xml']).toBeDefined();
  });
});
